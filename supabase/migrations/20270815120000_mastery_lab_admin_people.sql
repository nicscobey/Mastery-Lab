-- Admin › People (docs/admin-pages-design.md; Nic, 2026-12-24).
--
--   1. public.sign_in_state: whose sign-in is off, and who was signed out
--      everywhere. Checked before every request (public.check_sign_in).
--   2. public.admin_changes: what admins changed, for admins to read.
--   3. Finding people, and one person's page.
--   4. Turning sign-in off and on, signing out everywhere, changing a name or
--      an email, and who is an admin.
--
-- Admins see who is in which class, never work, scores or grades. New tables
-- and functions, one trigger function replaced (tg_append_only: an admin role
-- can be taken away again), and a setting for the API. The database can go
-- first. Undo: `alter role authenticator reset pgrst.db_pre_request; notify
-- pgrst, 'reload config';`, put tg_append_only back (20261204120000 and
-- later), turn sign-ins back on, then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. Sign-in
-- ---------------------------------------------------------------------------

create table public.sign_in_state (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  off_at         timestamptz,
  off_by         uuid references public.profiles (id) on delete set null,
  -- Sign-ins from before this no longer work.
  signed_out_at  timestamptz,
  constraint sign_in_state_off_pair check (off_at is not null or off_by is null)
);
create index sign_in_state_off_by_idx on public.sign_in_state (off_by) where off_by is not null;
alter table public.sign_in_state enable row level security;
revoke all on public.sign_in_state from public, anon, authenticated, service_role;
grant select on public.sign_in_state to authenticated;
create policy sign_in_state_select on public.sign_in_state for select to authenticated
  using ((select private.is_admin()));

-- Supabase refuses a new sign-in (banned_until) and a renewed one (its session
-- is gone), but a sign-in already made keeps working until it runs out, up to
-- an hour. This stops it at once. PostgREST calls it before every request, as
-- the caller; the app signs the person out when it sees PT401 (HTTP 401).
create function public.check_sign_in() returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if v_claims ->> 'sub' is null then return; end if;
  if exists (
    select 1 from public.sign_in_state s
     where s.user_id = (v_claims ->> 'sub')::uuid
       and (s.off_at is not null
            or to_timestamp(coalesce((v_claims ->> 'iat')::double precision, 0)) <= s.signed_out_at)
  ) then
    raise exception 'mastery_lab: authentication required' using errcode = 'PT401';
  end if;
end;
$$;
revoke all on function public.check_sign_in() from public, anon, authenticated, service_role;
grant execute on function public.check_sign_in() to anon, authenticated, service_role;

-- The API's role isn't there in the embedded test database.
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.check_sign_in';
    notify pgrst, 'reload config';
  end if;
end;
$$;

-- Ends every sign-in a person has, and their Test students' (student view).
create function private.end_sign_ins(p_user_id uuid) returns void
language plpgsql set search_path = ''
as $$
declare
  v_ids uuid[] := array(select p_user_id union select ts.student_id from public.test_students ts where ts.teacher_id = p_user_id);
begin
  insert into public.sign_in_state (user_id, signed_out_at)
  select x, now() from unnest(v_ids) x
  on conflict (user_id) do update set signed_out_at = excluded.signed_out_at;
  delete from auth.sessions s where s.user_id = any (v_ids);
end;
$$;
revoke all on function private.end_sign_ins(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. What admins changed
-- ---------------------------------------------------------------------------

create table public.admin_changes (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references public.profiles (id) on delete set null,
  person_id  uuid references public.profiles (id) on delete cascade,
  course_id  uuid references public.courses (id) on delete cascade,
  kind       text not null check (kind in ('sign_in_off', 'sign_in_on', 'signed_out', 'name', 'email', 'admin_on', 'admin_off', 'observer_removed')),
  -- What it was and what it became: {"from", "to"} or {"name"}.
  detail     jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  constraint admin_changes_about check (person_id is not null or course_id is not null)
);
create index admin_changes_person_idx on public.admin_changes (person_id, id desc);
create index admin_changes_course_idx on public.admin_changes (course_id, id desc) where course_id is not null;
create index admin_changes_actor_idx on public.admin_changes (actor_id);
alter table public.admin_changes enable row level security;
revoke all on public.admin_changes from public, anon, authenticated, service_role;
grant select on public.admin_changes to authenticated;
create policy admin_changes_select on public.admin_changes for select to authenticated
  using ((select private.is_admin()));

create function private.note_admin_change(p_person_id uuid, p_kind text, p_detail jsonb default '{}'::jsonb) returns void
language sql set search_path = ''
as $$
  insert into public.admin_changes (actor_id, person_id, kind, detail) values ((select auth.uid()), p_person_id, p_kind, p_detail);
$$;
revoke all on function private.note_admin_change(uuid, text, jsonb) from public, anon, authenticated, service_role;

-- An observer an admin takes off a student, on both of their pages.
create function private.tg_note_observer_removed() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and (select auth.uid()) not in (old.parent_id, old.student_id) and private.is_admin() then
    perform private.note_admin_change(old.student_id, 'observer_removed',
      jsonb_build_object('name', (select p.display_name from public.profiles p where p.id = old.parent_id)));
  end if;
  return null;
end;
$$;
revoke all on function private.tg_note_observer_removed() from public, anon, authenticated, service_role;
create trigger parent_links_note_removed after delete on public.parent_links
  for each row execute function private.tg_note_observer_removed();

-- ---------------------------------------------------------------------------
-- 3. Finding people
-- ---------------------------------------------------------------------------

create function private.last_here(p_user_id uuid) returns timestamptz
language sql stable set search_path = ''
as $$
  -- A session is renewed about once an hour while someone is in STEMwise.
  select greatest(
    (select u.last_sign_in_at from auth.users u where u.id = p_user_id),
    (select max(greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc')) from auth.sessions s where s.user_id = p_user_id));
$$;
revoke all on function private.last_here(uuid) from public, anon, authenticated, service_role;

-- Everyone in the school, by last name, a page at a time. Every word typed has
-- to be in the name, email, a class, or (observers) a student they follow.
create function public.admin_people(p_search text, p_kind text, p_limit int, p_offset int) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_words text[] := regexp_split_to_array(nullif(lower(btrim(left(coalesce(p_search, ''), 200))), ''), '\s+');
begin
  if p_kind is not null and p_kind not in ('student', 'teacher', 'observer') then
    raise exception 'mastery_lab: unknown kind of person' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0 then
    raise exception 'mastery_lab: ask for 1 to 200 rows' using errcode = '22023';
  end if;
  return (
    with people as materialized (
      select p.id, p.display_name as name, lower(u.email)::text as email, r.admin,
             case when r.teacher then 'teacher' when r.parent and not exists (select 1 from public.class_enrollments e where e.student_id = p.id) then 'observer'
                  when r.admin then 'teacher' else 'student' end as kind
        from public.profiles p
        join auth.users u on u.id = p.id
        cross join lateral (
          select coalesce(bool_or(ur.role = 'teacher'), false) as teacher, coalesce(bool_or(ur.role = 'parent'), false) as parent,
                 coalesce(bool_or(ur.role = 'admin'), false) as admin
            from public.user_roles ur where ur.user_id = p.id) r
       where not private.is_test_student(p.id)),
    in_classes as materialized (
      select e.student_id as id, jsonb_agg(distinct co.name) as names
        from public.class_enrollments e
        join public.classes c on c.id = e.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id and co.archived_at is null
       where e.status = 'active' group by 1),
    teaches as materialized (
      select co.teacher_id as id, jsonb_agg(distinct co.name) as names, count(distinct co.id)::int as classes,
             count(distinct e.student_id) filter (where not private.is_test_student(e.student_id))::int as students
        from public.courses co
        left join public.classes c on c.course_id = co.id and c.archived_at is null
        left join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
       where co.archived_at is null group by 1),
    follows as materialized (
      select l.parent_id as id, jsonb_agg(p.display_name order by p.display_name) as names
        from public.parent_links l join public.profiles p on p.id = l.student_id group by 1),
    found as materialized (
      select x.*, t.classes, t.students,
             case x.kind when 'teacher' then t.names when 'observer' then f.names else i.names end as names
        from people x
        left join in_classes i on i.id = x.id
        left join teaches t on t.id = x.id
        left join follows f on f.id = x.id
       where v_words is null or not exists (
         select 1 from unnest(v_words) w
          where strpos(lower(concat_ws(' ', x.name, x.email,
                  case x.kind when 'teacher' then t.names::text when 'observer' then f.names::text else i.names::text end)), w) = 0)),
    page as (
      select f.* from found f where p_kind is null or f.kind = p_kind
       order by lower(regexp_replace(f.name, '^.*\s', '')), lower(f.name), f.id
       limit p_limit offset p_offset)
    select jsonb_build_object(
      'counts', (select jsonb_build_object('all', count(*), 'student', count(*) filter (where kind = 'student'),
                   'teacher', count(*) filter (where kind = 'teacher'), 'observer', count(*) filter (where kind = 'observer')) from found),
      'people', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', g.id, 'name', g.name, 'email', g.email, 'kind', g.kind, 'admin', g.admin, 'names', coalesce(g.names, '[]'::jsonb),
                   'classes', coalesce(g.classes, 0), 'students', coalesce(g.students, 0),
                   'last_here', private.last_here(g.id),
                   'off', exists (select 1 from public.sign_in_state s where s.user_id = g.id and s.off_at is not null))
                   order by lower(regexp_replace(g.name, '^.*\s', '')), lower(g.name), g.id), '[]'::jsonb) from page g)));
end;
$$;
revoke all on function public.admin_people(text, text, int, int) from public, anon, authenticated, service_role;
grant execute on function public.admin_people(text, text, int, int) to authenticated;

-- One person: how they sign in, their classes, their observers, and what
-- admins changed. Null if there's no such person (a Test student included).
create function public.admin_person(p_person_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return (
    select jsonb_build_object(
      'id', p.id, 'name', p.display_name, 'email', lower(u.email), 'confirmed', u.email_confirmed_at is not null, 'since', p.created_at,
      'me', p.id = v_uid,
      'roles', (select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id),
      'last_here', private.last_here(p.id),
      'off', (select jsonb_build_object('at', s.off_at, 'by', b.display_name)
                from public.sign_in_state s left join public.profiles b on b.id = s.off_by
               where s.user_id = p.id and s.off_at is not null),
      'in_classes', (select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'class', co.name, 'period', coalesce(nullif(btrim(c.section), ''), c.name),
                              'teacher', t.display_name) order by co.name, c.section, c.id), '[]'::jsonb)
                       from public.class_enrollments e
                       join public.classes c on c.id = e.class_id and c.archived_at is null
                       join public.courses co on co.id = c.course_id and co.archived_at is null
                       join public.profiles t on t.id = co.teacher_id
                      where e.student_id = p.id and e.status = 'active'),
      'teaches', (select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'class', co.name,
                           'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                                         from public.classes c where c.course_id = co.id and c.archived_at is null),
                           'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                                         where c.course_id = co.id and c.archived_at is null and not private.is_test_student(e.student_id)))
                           order by co.name, co.id), '[]'::jsonb)
                    from public.courses co where co.teacher_id = p.id and co.archived_at is null),
      'observers', (select coalesce(jsonb_agg(jsonb_build_object('id', l.parent_id, 'name', o.display_name, 'since', l.created_at) order by o.display_name, o.id), '[]'::jsonb)
                      from public.parent_links l join public.profiles o on o.id = l.parent_id where l.student_id = p.id),
      'follows', (select coalesce(jsonb_agg(jsonb_build_object('id', l.student_id, 'name', o.display_name, 'since', l.created_at) order by o.display_name, o.id), '[]'::jsonb)
                    from public.parent_links l join public.profiles o on o.id = l.student_id where l.parent_id = p.id),
      'changes', (select coalesce(jsonb_agg(x.v order by x.at desc), '[]'::jsonb) from (
                    select a.at, jsonb_build_object('at', a.at, 'by', b.display_name, 'kind', a.kind, 'detail', a.detail) as v
                      from public.admin_changes a left join public.profiles b on b.id = a.actor_id where a.person_id = p.id
                    union all
                    select ti.created_at, jsonb_build_object('at', ti.created_at, 'by', b.display_name, 'kind', 'invited', 'detail', '{}'::jsonb)
                      from public.teacher_invitations ti left join public.profiles b on b.id = ti.created_by where ti.accepted_by = p.id
                    order by 1 desc limit 50) x))
      from public.profiles p join auth.users u on u.id = p.id
     where p.id = p_person_id and not private.is_test_student(p.id));
end;
$$;
revoke all on function public.admin_person(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_person(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Changing an account
-- ---------------------------------------------------------------------------

-- The caller is an admin and the person is a real account; locks it.
create function private.admin_for_person(p_person_id uuid) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if not exists (select 1 from public.profiles p where p.id = p_person_id) or private.is_test_student(p_person_id) then
    raise exception 'mastery_lab: that person isn''t in STEMwise anymore' using errcode = 'P0002';
  end if;
  perform private.lock_user(p_person_id);
  return v_uid;
end;
$$;
revoke all on function private.admin_for_person(uuid) from public, anon, authenticated, service_role;

-- Nothing is deleted: the account, its classes and its work stay as they are.
create function public.admin_set_sign_in(p_person_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_person(p_person_id);
begin
  if p_on is null then
    raise exception 'mastery_lab: on or off must be true or false' using errcode = '22023';
  end if;
  if p_person_id = v_uid then
    raise exception 'mastery_lab: you can''t turn off your own sign-in' using errcode = '22023';
  end if;
  if p_on then
    update public.sign_in_state s set off_at = null, off_by = null where s.user_id = p_person_id and s.off_at is not null;
    if not found then return; end if;
    update auth.users u set banned_until = null, updated_at = now() where u.id = p_person_id;
    perform private.note_admin_change(p_person_id, 'sign_in_on');
  else
    insert into public.sign_in_state (user_id, off_at, off_by) values (p_person_id, now(), v_uid)
    on conflict (user_id) do update set off_at = excluded.off_at, off_by = excluded.off_by where sign_in_state.off_at is null;
    if not found then return; end if;
    -- Supabase itself refuses to sign them in until this date.
    update auth.users u set banned_until = timestamptz '2999-01-01 00:00:00+00', updated_at = now() where u.id = p_person_id;
    perform private.end_sign_ins(p_person_id);
    perform private.note_admin_change(p_person_id, 'sign_in_off');
  end if;
end;
$$;
revoke all on function public.admin_set_sign_in(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_sign_in(uuid, boolean) to authenticated;

create function public.admin_sign_out_everywhere(p_person_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_person(p_person_id);
begin
  if p_person_id = v_uid then
    raise exception 'mastery_lab: to sign yourself out, use Sign out in the menu' using errcode = '22023';
  end if;
  perform private.end_sign_ins(p_person_id);
  perform private.note_admin_change(p_person_id, 'signed_out');
end;
$$;
revoke all on function public.admin_sign_out_everywhere(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_sign_out_everywhere(uuid) to authenticated;

create function public.admin_rename_person(p_person_id uuid, p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := private.admin_for_person(p_person_id);
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_was  text := (select p.display_name from public.profiles p where p.id = p_person_id);
begin
  if v_name = '' or char_length(v_name) > 80 then
    raise exception 'mastery_lab: enter a name of 1 to 80 characters' using errcode = '22023';
  end if;
  if v_name = v_was then return; end if;
  update public.profiles p set display_name = v_name, updated_at = now() where p.id = p_person_id;
  perform private.note_admin_change(p_person_id, 'name', jsonb_build_object('from', v_was, 'to', v_name));
end;
$$;
revoke all on function public.admin_rename_person(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_rename_person(uuid, text) to authenticated;

-- The email they sign in with, from now on. The password stays the same, and
-- so do classes and work. The admin vouches for the address, so it isn't
-- confirmed again.
create function public.admin_change_email(p_person_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := private.admin_for_person(p_person_id);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_was   text := (select lower(u.email) from auth.users u where u.id = p_person_id);
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 255 or v_email like '%@test-student.invalid' then
    raise exception 'mastery_lab: enter an email address, like name@school.org' using errcode = '22023';
  end if;
  if v_email = v_was then return; end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'mastery_lab: another account already uses that email' using errcode = '22023';
  end if;
  update auth.users u
     set email = v_email, email_confirmed_at = coalesce(u.email_confirmed_at, now()), updated_at = now(),
         -- A change they'd started themselves is dropped.
         email_change = '', email_change_token_new = ''
   where u.id = p_person_id;
  update auth.identities i
     set identity_data = i.identity_data || jsonb_build_object('email', v_email), updated_at = now()
   where i.user_id = p_person_id and i.provider = 'email';
  perform private.note_admin_change(p_person_id, 'email', jsonb_build_object('from', v_was, 'to', v_email));
end;
$$;
revoke all on function public.admin_change_email(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_change_email(uuid, text) to authenticated;

-- Any admin can make a teacher an admin, or take it back; nobody takes it
-- from themselves, so the school always has one.
create or replace function private.tg_append_only() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if TG_OP = 'DELETE' and TG_TABLE_NAME in ('attention_dismissals', 'watch_dismissals')
     and current_setting('mastery_lab.put_back', true) = 'on' then
    return old;
  end if;
  if TG_OP = 'DELETE' and TG_TABLE_NAME = 'user_roles' and to_jsonb(old) ->> 'role' = 'admin'
     and current_setting('mastery_lab.admin_role', true) = 'on' then
    return old;
  end if;
  raise exception 'mastery_lab: %.% is append-only (% rejected)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    using errcode = '55000';
end;
$$;

create function public.admin_set_admin(p_person_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_person(p_person_id);
  v_n   int;
begin
  if p_on is null then
    raise exception 'mastery_lab: on or off must be true or false' using errcode = '22023';
  end if;
  if p_person_id = v_uid then
    raise exception 'mastery_lab: another admin has to change this for you' using errcode = '22023';
  end if;
  if p_on then
    if not private.user_has_role(p_person_id, 'teacher') then
      raise exception 'mastery_lab: only a teacher can be an admin' using errcode = '22023';
    end if;
    insert into public.user_roles (user_id, role, granted_by) values (p_person_id, 'admin', v_uid) on conflict do nothing;
    get diagnostics v_n = row_count;
  else
    perform set_config('mastery_lab.admin_role', 'on', true);
    delete from public.user_roles ur where ur.user_id = p_person_id and ur.role = 'admin';
    get diagnostics v_n = row_count;
    perform set_config('mastery_lab.admin_role', 'off', true);
  end if;
  if v_n > 0 then
    perform private.note_admin_change(p_person_id, case when p_on then 'admin_on' else 'admin_off' end);
  end if;
end;
$$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;
