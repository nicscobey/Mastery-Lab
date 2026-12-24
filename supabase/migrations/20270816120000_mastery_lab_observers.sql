-- =============================================================================
-- STEMwise: the school office invites observers (docs/observers-design.md).
--
-- An observer is a parent, guardian or tutor who follows a student. Until now
-- a student made a code for them; now only the school office does, for one or
-- several students at once. In the code the role is still "parent".
--
--   1. office_staff: who is the office (by email; admins always are)
--   2. school_office: the office's phone and email
--   3. observer_invitations, observer_invitation_students,
--      observer_sign_in_links, observer_join_tries, observer_events
--   4. The office's functions
--   5. Joining with an invitation, and one-time sign-in links (no session yet)
--   6. What students, teachers and observers see
--   7. Students no longer make codes; privileges
--
-- Kept safe:
-- * Nobody reads the new tables directly, only the functions below, and each
--   checks who is asking.
-- * Codes and links are stored hashed, work once and expire.
-- * The office never reads a grade, a class or any work: its functions return
--   names, emails and who follows whom.
-- * An account made with a code never proved its email address unless it's the
--   one the office typed. Such an address (email_checked = false) can't be
--   used to become a teacher or office staff, or to be matched to a student.
-- * A sign-in link is refused for anyone who is also a teacher, an admin,
--   office staff or in a class, so the office can't get into their accounts.
--
-- Goes after 20270815120000 (Admin › People): a turned-off sign-in stays off.
-- No existing row changes. The database can go live before the code: the old
-- pages keep working, except "Make an observer code", which says it can't.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The office
-- -----------------------------------------------------------------------------

create table public.office_staff (
  id          uuid primary key default gen_random_uuid(),
  -- Whoever has an account with this address; they may sign up later.
  email       text not null unique check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  added_by    uuid references public.profiles (id) on delete set null,
  added_at    timestamptz not null default now()
);
alter table public.office_staff enable row level security;
create policy office_staff_none on public.office_staff for select to authenticated using (false);

-- An account's address, only once it's known to be theirs; null otherwise.
create function private.proven_email(p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select lower(u.email::text) from auth.users u
   where u.id = p_user_id and u.email_confirmed_at is not null
     and coalesce(u.raw_app_meta_data ->> 'email_checked', 'true') <> 'false'
     and coalesce(u.raw_app_meta_data ->> 'test_student', 'false') <> 'true';
$$;

create function private.user_of_email(p_email text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select u.id from auth.users u
   where u.email = lower(btrim(p_email)) and private.proven_email(u.id) is not null
   limit 1;
$$;

create function private.is_office(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_role(p_user_id, 'admin')
      or exists (select 1 from public.office_staff o where o.email = private.proven_email(p_user_id));
$$;

create function private.require_office()
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not coalesce(private.is_office(v_uid), false) then
    raise exception 'mastery_lab: school office required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create function public.am_i_office()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_office((select auth.uid())), false);
$$;

create function public.office_staff_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'email', o.email, 'name', p.display_name) order by coalesce(p.display_name, o.email), o.id)
      from public.office_staff o
      left join public.profiles p on p.id = private.user_of_email(o.email)), '[]'::jsonb);
end;
$$;

create function public.add_office_staff(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 320 then
    raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
  end if;
  insert into public.office_staff (email, added_by) values (v_email, v_uid) on conflict (email) do nothing;
end;
$$;

create function public.remove_office_staff(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  delete from public.office_staff o where o.id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. How people reach it
-- -----------------------------------------------------------------------------

create table public.school_office (
  only_row     boolean primary key default true check (only_row),
  school_name  text not null default '' check (char_length(school_name) <= 120),
  phone        text not null default '' check (char_length(phone) <= 60),
  email        text not null default '' check (char_length(email) <= 320),
  updated_at   timestamptz not null default now()
);
insert into public.school_office default values;
alter table public.school_office enable row level security;
create policy school_office_none on public.school_office for select to authenticated using (false);

-- On the sign-in page and the letter, so anyone may read it.
create function public.school_office_contact()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('school_name', o.school_name, 'phone', o.phone, 'email', o.email) from public.school_office o;
$$;

create function public.save_school_office(p_school_name text, p_phone text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  update public.school_office o
     set school_name = btrim(coalesce(p_school_name, '')), phone = btrim(coalesce(p_phone, '')), email = btrim(coalesce(p_email, '')), updated_at = now()
   where o.only_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Invitations
-- -----------------------------------------------------------------------------

create table public.observer_invitations (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  email        text check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  code_hash    text not null unique,
  created_by   uuid references public.profiles (id) on delete set null,
  -- When its newest code was made.
  invited_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references public.profiles (id) on delete cascade,
  canceled_at  timestamptz,
  -- Joined with a different address, and the office said that's right.
  email_ok_at  timestamptz,
  constraint observer_invitations_expiry check (expires_at > invited_at),
  constraint observer_invitations_accepted check ((accepted_at is null) = (accepted_by is null)),
  constraint observer_invitations_not_both check (accepted_at is null or canceled_at is null)
);
create unique index observer_invitations_one_open on public.observer_invitations (email)
  where accepted_at is null and canceled_at is null;
create index observer_invitations_accepted_by_idx on public.observer_invitations (accepted_by);
create index observer_invitations_created_by_idx on public.observer_invitations (created_by);
alter table public.observer_invitations enable row level security;
create policy observer_invitations_none on public.observer_invitations for select to authenticated using (false);

-- Who an invitation is for. A student who hasn't signed in yet is their school
-- email: they're linked when they first join a class with it.
create table public.observer_invitation_students (
  id             uuid primary key default gen_random_uuid(),
  invitation_id  uuid not null references public.observer_invitations (id) on delete cascade,
  student_id     uuid references public.profiles (id) on delete cascade,
  student_email  text check (student_email = lower(btrim(student_email)) and char_length(student_email) between 3 and 320),
  -- Taken off by the office.
  removed_at     timestamptz,
  constraint observer_invitation_students_one check ((student_id is null) <> (student_email is null)),
  constraint observer_invitation_students_id unique (invitation_id, student_id),
  constraint observer_invitation_students_email unique (invitation_id, student_email)
);
create index observer_invitation_students_student_idx on public.observer_invitation_students (student_id);
create index observer_invitation_students_email_idx on public.observer_invitation_students (student_email);
alter table public.observer_invitation_students enable row level security;
create policy observer_invitation_students_none on public.observer_invitation_students for select to authenticated using (false);

create table public.observer_sign_in_links (
  id           uuid primary key default gen_random_uuid(),
  observer_id  uuid not null references public.profiles (id) on delete cascade,
  token_hash   text not null unique,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz
);
create index observer_sign_in_links_observer_idx on public.observer_sign_in_links (observer_id);
create index observer_sign_in_links_created_by_idx on public.observer_sign_in_links (created_by);
alter table public.observer_sign_in_links enable row level security;
create policy observer_sign_in_links_none on public.observer_sign_in_links for select to authenticated using (false);

-- Codes that didn't work, by a hash of the address they came from: the brake
-- on guessing for people who have no account yet. Kept for a day.
create table public.observer_join_tries (
  id          bigint generated always as identity primary key,
  from_hash   text not null,
  tried_at    timestamptz not null default clock_timestamp()
);
create index observer_join_tries_idx on public.observer_join_tries (tried_at, from_hash);
alter table public.observer_join_tries enable row level security;
create policy observer_join_tries_none on public.observer_join_tries for select to authenticated using (false);

-- Every time someone starts or stops following a student, and who did it.
create table public.observer_events (
  id           bigint generated always as identity primary key,
  observer_id  uuid not null references public.profiles (id) on delete cascade,
  student_id   uuid not null references public.profiles (id) on delete cascade,
  event        text not null check (event in ('added', 'removed')),
  actor_id     uuid references public.profiles (id) on delete set null,
  at           timestamptz not null default clock_timestamp()
);
create index observer_events_observer_idx on public.observer_events (observer_id);
create index observer_events_student_idx on public.observer_events (student_id);
create index observer_events_actor_idx on public.observer_events (actor_id);
alter table public.observer_events enable row level security;
create policy observer_events_none on public.observer_events for select to authenticated using (false);
create policy leave_out_test_student on public.observer_events as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy leave_out_test_student on public.observer_invitation_students as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

create function private.tg_log_observer_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    insert into public.observer_events (observer_id, student_id, event, actor_id) values (new.parent_id, new.student_id, 'added', auth.uid());
  elsif exists (select 1 from public.profiles p where p.id = old.parent_id) and exists (select 1 from public.profiles p where p.id = old.student_id) then
    insert into public.observer_events (observer_id, student_id, event, actor_id) values (old.parent_id, old.student_id, 'removed', auth.uid());
  end if;
  return null;
end;
$$;
create trigger parent_links_log
  after insert or delete on public.parent_links
  for each row execute function private.tg_log_observer_link();

-- "K7MP3XRT": 8 characters without look-alikes (no I, O, 0 or 1), about a
-- million million codes.
create function private.new_observer_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_code text;
begin
  loop
    v_code := substr(private.generate_family_code() || private.generate_family_code(), 1, 8);
    exit when not exists (select 1 from public.observer_invitations i where i.code_hash = private.hash_code(v_code));
  end loop;
  return v_code;
end;
$$;

create function private.first_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select split_part(btrim(coalesce(p_name, '')), ' ', 1);
$$;

-- -----------------------------------------------------------------------------
-- 4. What the office does
-- -----------------------------------------------------------------------------

-- Someone who can be followed: in a class at any time, or with an account and
-- no other role. Never a Test student.
create function private.is_followable(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user_id is not null
     and private.user_has_role(p_user_id, 'student')
     and not private.is_test_student(p_user_id)
     and (exists (select 1 from public.class_enrollments e where e.student_id = p_user_id)
          or not (exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role <> 'student')
                  or coalesce(private.is_office(p_user_id), false)));
$$;

-- Students by name or school email; every one when nothing is typed (the list check).
create function public.office_students(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
begin
  perform private.require_office();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.display_name, 'email', x.email) order by x.display_name, x.id)
      from (select p.id, p.display_name, private.proven_email(p.id) as email
              from public.profiles p
             where (v_q = '' or position(v_q in lower(p.display_name)) > 0
                    or position(v_q in coalesce(private.proven_email(p.id), '')) > 0)
               and private.is_followable(p.id)
             order by p.display_name, p.id
             limit case when v_q = '' then 20000 else 12 end) x), '[]'::jsonb);
end;
$$;

-- What the office is shown for an invitation: {"id", "name", "email", "code",
-- "expires_at", "students": ["Kim Park"], "waiting": ["leo@school.example"]}.
create function private.invitation_shown(p_id uuid, p_code text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'id', i.id, 'name', i.name, 'email', i.email, 'code', p_code, 'expires_at', i.expires_at,
           'students', coalesce((select jsonb_agg(p.display_name order by p.display_name)
                                   from public.observer_invitation_students x join public.profiles p on p.id = x.student_id
                                  where x.invitation_id = i.id and x.removed_at is null), '[]'::jsonb),
           'waiting', coalesce((select jsonb_agg(x.student_email order by x.student_email)
                                  from public.observer_invitation_students x
                                 where x.invitation_id = i.id and x.student_email is not null and x.removed_at is null), '[]'::jsonb))
    from public.observer_invitations i where i.id = p_id;
$$;

-- p_rows: [{"name", "email" or null, "students": [ids], "waiting": [emails of
-- students who haven't signed in yet]}]. All or nothing. For each, in order:
--   {"status": "added", "name", "students"}  they already follow someone here,
--                                            so the students were added
--   {"status": "invited", "replaced", ...}   as invitation_shown; "replaced":
--                                            it took over their older one
create function public.make_observer_invitations(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_office();
  v_row      jsonb;
  v_name     text;
  v_email    text;
  v_students uuid[];
  v_waiting  text[];
  v_who      uuid;
  v_old      uuid;
  v_id       uuid;
  v_code     text;
  v_out      jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'mastery_lab: 1 to 500 invitations at a time' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_name := left(regexp_replace(btrim(coalesce(v_row ->> 'name', '')), '\s+', ' ', 'g'), 80);
    v_email := nullif(lower(btrim(coalesce(v_row ->> 'email', ''))), '');
    if v_name = '' then
      raise exception 'mastery_lab: the observer''s name is required' using errcode = '22023';
    end if;
    if v_email is not null and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 320) then
      raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct x::uuid), '{}') into v_students
      from jsonb_array_elements_text(coalesce(v_row -> 'students', '[]'::jsonb)) x;
    select coalesce(array_agg(distinct lower(btrim(x))), '{}') into v_waiting
      from jsonb_array_elements_text(coalesce(v_row -> 'waiting', '[]'::jsonb)) x;
    if exists (select 1 from unnest(v_waiting) w where w !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(w) > 320) then
      raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
    end if;
    -- Someone who has signed in since the list was checked.
    select v_students || coalesce(array_agg(u.id), '{}') into v_students
      from (select private.user_of_email(w) as id from unnest(v_waiting) w) u
     where private.is_followable(u.id) and u.id <> all (v_students);
    select coalesce(array_agg(w), '{}') into v_waiting
      from unnest(v_waiting) w where not coalesce(private.user_of_email(w) = any (v_students), false);
    if cardinality(v_students) + cardinality(v_waiting) not between 1 and 20 then
      raise exception 'mastery_lab: choose 1 to 20 students' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_students) x where not private.is_followable(x)) then
      perform private.deny();
    end if;

    if v_email is not null then
      perform pg_advisory_xact_lock(hashtextextended('mastery_lab:observer:' || v_email, 0));
      if exists (select 1 from unnest(v_students) x where private.proven_email(x) = v_email) or v_email = any (v_waiting) then
        raise exception 'mastery_lab: that email is the student''s own' using errcode = '22023';
      end if;
    end if;
    v_who := case when v_email is null then null else private.user_of_email(v_email) end;

    -- Already an observer: no invitation needed.
    if v_who is not null and private.user_has_role(v_who, 'parent') then
      insert into public.parent_links (parent_id, student_id) select v_who, x from unnest(v_students) x on conflict do nothing;
      if cardinality(v_waiting) > 0 then
        insert into public.observer_invitations (name, email, code_hash, created_by, expires_at, accepted_at, accepted_by)
        values (v_name, v_email, private.hash_code(gen_random_uuid()::text), v_uid, now() + interval '30 days', now(), v_who)
        returning id into v_id;
        insert into public.observer_invitation_students (invitation_id, student_email) select v_id, w from unnest(v_waiting) w;
      end if;
      v_out := v_out || jsonb_build_object('status', 'added',
        'name', (select p.display_name from public.profiles p where p.id = v_who),
        'students', (select coalesce(jsonb_agg(p.display_name order by p.display_name), '[]'::jsonb) from public.profiles p where p.id = any (v_students)),
        'waiting', to_jsonb(v_waiting));
      continue;
    end if;

    -- One waiting invitation for each address: the new one covers the old one's students too.
    v_old := null;
    if v_email is not null then
      update public.observer_invitations i set canceled_at = now()
       where i.email = v_email and i.accepted_at is null and i.canceled_at is null
      returning i.id into v_old;
    end if;
    v_code := private.new_observer_code();
    insert into public.observer_invitations (name, email, code_hash, created_by, expires_at)
    values (v_name, v_email, private.hash_code(v_code), v_uid, now() + interval '30 days')
    returning id into v_id;
    insert into public.observer_invitation_students (invitation_id, student_id) select v_id, x from unnest(v_students) x;
    insert into public.observer_invitation_students (invitation_id, student_email) select v_id, w from unnest(v_waiting) w;
    insert into public.observer_invitation_students (invitation_id, student_id, student_email)
    select v_id, x.student_id, x.student_email
      from public.observer_invitation_students x where x.invitation_id = v_old and x.removed_at is null
    on conflict do nothing;
    v_out := v_out || (private.invitation_shown(v_id, v_code) || jsonb_build_object('status', 'invited', 'replaced', v_old is not null));
  end loop;
  return v_out;
end;
$$;

-- A new code for one that expired or was lost: the old one stops working.
create function public.remake_observer_invitation(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  perform private.require_office();
  v_code := private.new_observer_code();
  update public.observer_invitations i
     set code_hash = private.hash_code(v_code), invited_at = now(), expires_at = now() + interval '30 days'
   where i.id = p_id and i.accepted_at is null and i.canceled_at is null;
  if not found then
    raise exception 'mastery_lab: that invitation was used or taken off the list' using errcode = 'P0002';
  end if;
  return private.invitation_shown(p_id, v_code);
end;
$$;

create function public.cancel_observer_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitations i set canceled_at = now() where i.id = p_id and i.accepted_at is null and i.canceled_at is null;
end;
$$;

-- Adds or takes off a student: for someone who has joined.
create function public.set_observer_student(p_observer_id uuid, p_student_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  if p_on is null or p_observer_id is null or not private.user_has_role(p_observer_id, 'parent') then
    perform private.deny();
  end if;
  perform private.lock_user(p_observer_id);
  if not p_on then
    delete from public.parent_links l where l.parent_id = p_observer_id and l.student_id = p_student_id;
    return;
  end if;
  if p_observer_id = p_student_id or not private.is_followable(p_student_id) then
    perform private.deny();
  end if;
  insert into public.parent_links (parent_id, student_id) values (p_observer_id, p_student_id) on conflict do nothing;
end;
$$;

-- The same for a line of an invitation: one that's waiting, or a student who
-- hasn't signed in yet.
create function public.set_invited_student(p_line_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitation_students x set removed_at = case when p_on then null else now() end where x.id = p_line_id;
  if not found or p_on is null then
    perform private.deny();
  end if;
end;
$$;

create function public.add_invited_student(p_invitation_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  perform 1 from public.observer_invitations i where i.id = p_invitation_id and i.accepted_at is null and i.canceled_at is null for no key update;
  if not found then
    raise exception 'mastery_lab: that invitation was used or taken off the list' using errcode = 'P0002';
  end if;
  if not private.is_followable(p_student_id) then
    perform private.deny();
  end if;
  insert into public.observer_invitation_students (invitation_id, student_id) values (p_invitation_id, p_student_id)
  on conflict on constraint observer_invitation_students_id do update set removed_at = null;
end;
$$;

-- "Joined with a different email", and that's the right person.
create function public.confirm_observer_email(p_observer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitations i set email_ok_at = now() where i.accepted_by = p_observer_id and i.email_ok_at is null;
end;
$$;

-- Nothing but observing: the only accounts the office may open a way into.
create function private.only_observes(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_role(p_user_id, 'parent')
     and not exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role in ('teacher', 'admin'))
     and not coalesce(private.is_office(p_user_id), false)
     and not exists (select 1 from public.class_enrollments e where e.student_id = p_user_id);
$$;

-- Everyone who follows a student or was asked to. "joined" and "invited" rows:
-- {"kind", "id", "name", "email", "at", "expires_at", "different_email",
--  "can_link", "students": [{"id" or "line_id", "name"}]}.
create function public.office_observers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  return coalesce((
    select jsonb_agg(r order by lower(r ->> 'name'), r ->> 'id') from (
      select jsonb_build_object(
               'kind', 'joined', 'id', p.id, 'name', p.display_name, 'email', lower(u.email::text), 'at', r.granted_at,
               'different_email', exists (select 1 from public.observer_invitations i
                                           where i.accepted_by = p.id and i.email is not null and i.email_ok_at is null and i.email <> lower(u.email::text)
                                             -- An admin who changed the address (Admin › People) knows it's theirs.
                                             and not exists (select 1 from public.admin_changes a where a.person_id = p.id and a.kind = 'email')),
               'can_link', private.only_observes(p.id),
               'students', coalesce((select jsonb_agg(jsonb_build_object('id', l.student_id, 'name', sp.display_name) order by sp.display_name, l.student_id)
                                       from public.parent_links l join public.profiles sp on sp.id = l.student_id where l.parent_id = p.id), '[]'::jsonb)
                           || coalesce((select jsonb_agg(jsonb_build_object('line_id', x.id, 'name', x.student_email) order by x.student_email)
                                          from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id
                                         where i.accepted_by = p.id and x.student_email is not null and x.removed_at is null), '[]'::jsonb)) as r
        from public.user_roles r
        join public.profiles p on p.id = r.user_id
        join auth.users u on u.id = p.id
       where r.role = 'parent'
      union all
      select jsonb_build_object(
               'kind', 'invited', 'id', i.id, 'name', i.name, 'email', i.email, 'at', i.invited_at, 'expires_at', i.expires_at,
               'students', coalesce((select jsonb_agg(jsonb_build_object('line_id', x.id, 'name', coalesce(sp.display_name, x.student_email))
                                                      order by coalesce(sp.display_name, x.student_email), x.id)
                                       from public.observer_invitation_students x left join public.profiles sp on sp.id = x.student_id
                                      where x.invitation_id = i.id and x.removed_at is null), '[]'::jsonb))
        from public.observer_invitations i
       where i.accepted_at is null and i.canceled_at is null) y(r)), '[]'::jsonb);
end;
$$;

-- A way in for an observer who can't sign in: once, for 24 hours. A new one
-- stops the last.
create function public.make_observer_sign_in_link(p_observer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_office();
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_until timestamptz := now() + interval '24 hours';
begin
  if p_observer_id is null or not private.user_has_role(p_observer_id, 'parent') then
    perform private.deny();
  end if;
  if not private.only_observes(p_observer_id) then
    raise exception 'mastery_lab: they also have a school account here, so they sign in with that' using errcode = '23514';
  end if;
  if exists (select 1 from public.sign_in_state x where x.user_id = p_observer_id and x.off_at is not null) then
    raise exception 'mastery_lab: an admin turned off their sign-in, so ask an admin first' using errcode = '23514';
  end if;
  update public.observer_sign_in_links k set used_at = now() where k.observer_id = p_observer_id and k.used_at is null;
  insert into public.observer_sign_in_links (observer_id, token_hash, created_by, expires_at)
  values (p_observer_id, private.hash_code(v_token), v_uid, v_until);
  return jsonb_build_object('token', v_token, 'expires_at', v_until);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Getting in
-- -----------------------------------------------------------------------------

-- Where a call came from, hashed: Supabase's own header, which a caller can't set.
create function private.caller_hash()
returns text
language sql
stable
set search_path = ''
as $$
  select private.hash_code('observer-join:' || coalesce(
    nullif(h.v ->> 'cf-connecting-ip', ''), nullif(split_part(coalesce(h.v ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown'))
    from (select coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb) as v) h;
$$;

-- More than 60 wrong codes from one place, or 1,000 from everywhere, in 15 minutes.
create function private.too_many_join_tries()
returns boolean
language sql
volatile
set search_path = ''
as $$
  select count(*) filter (where t.from_hash = private.caller_hash()) >= 60 or count(*) >= 1000
    from public.observer_join_tries t where t.tried_at > clock_timestamp() - interval '15 minutes';
$$;

create function private.log_join_try()
returns void
language sql
volatile
set search_path = ''
as $$
  delete from public.observer_join_tries t where t.tried_at < clock_timestamp() - interval '1 day';
  insert into public.observer_join_tries (from_hash) values (private.caller_hash());
$$;

create function private.invitation_of_code(p_code text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select i.id from public.observer_invitations i
   where i.canceled_at is null
     and i.code_hash = private.hash_code(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')));
$$;

-- The code in someone's hand: {"status": "ok", "name", "email", "students":
-- ["Kim"], "waiting": 1, "expires_at"}, or "used", "expired", "invalid",
-- "rate_limited". First names only.
create function public.observer_invitation_info(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.observer_invitations;
begin
  if private.too_many_join_tries() then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  select i.* into v_inv from public.observer_invitations i where i.id = private.invitation_of_code(p_code);
  if v_inv.id is null then
    perform private.log_join_try();
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_inv.accepted_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  if v_inv.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'ok', 'name', v_inv.name, 'email', v_inv.email, 'expires_at', v_inv.expires_at,
    'students', coalesce((select jsonb_agg(private.first_name(p.display_name) order by p.display_name)
                            from public.observer_invitation_students x join public.profiles p on p.id = x.student_id
                           where x.invitation_id = v_inv.id and x.removed_at is null), '[]'::jsonb),
    'waiting', (select count(*) from public.observer_invitation_students x
                 where x.invitation_id = v_inv.id and x.student_email is not null and x.removed_at is null));
end;
$$;

-- Uses an invitation for an account. The caller has checked and locked it.
create function private.use_invitation(p_invitation_id uuid, p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.observer_invitations i set accepted_at = now(), accepted_by = p_user_id where i.id = p_invitation_id;
  insert into public.user_roles (user_id, role) values (p_user_id, 'parent') on conflict do nothing;
  -- Students who signed in since it was made.
  update public.observer_invitation_students x set student_id = private.user_of_email(x.student_email), student_email = null
   where x.invitation_id = p_invitation_id and x.removed_at is null and x.student_email is not null
     and private.is_followable(private.user_of_email(x.student_email))
     and not exists (select 1 from public.observer_invitation_students y
                      where y.invitation_id = p_invitation_id and y.student_id = private.user_of_email(x.student_email));
  insert into public.parent_links (parent_id, student_id)
  select p_user_id, x.student_id from public.observer_invitation_students x
   where x.invitation_id = p_invitation_id and x.removed_at is null and x.student_id is not null and x.student_id <> p_user_id
  on conflict do nothing;
end;
$$;

-- Makes the observer's account, with their own email and password, and links
-- their students. No email is sent: the code is what shows who they are.
create function public.join_as_observer(p_code text, p_name text, p_email text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_info  jsonb;
  v_inv   public.observer_invitations;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name  text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_id    uuid := gen_random_uuid();
begin
  if v_name = '' then
    return jsonb_build_object('status', 'no_name');
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 255 or v_email like '%.invalid' then
    return jsonb_build_object('status', 'bad_email');
  end if;
  if coalesce(char_length(p_password), 0) < 10 then
    return jsonb_build_object('status', 'short_password');
  end if;
  -- bcrypt reads 72 bytes and no more.
  if octet_length(p_password) > 72 then
    return jsonb_build_object('status', 'long_password');
  end if;
  v_info := public.observer_invitation_info(p_code);
  if v_info ->> 'status' <> 'ok' then
    return v_info;
  end if;
  select i.* into v_inv from public.observer_invitations i where i.id = private.invitation_of_code(p_code) for update;
  if v_inv.accepted_at is not null or v_inv.canceled_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  if exists (select 1 from auth.users u where u.email = v_email) then
    return jsonb_build_object('status', 'email_taken');
  end if;
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
            extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'email_checked', v_email is not distinct from v_inv.email),
            '{}'::jsonb, now(), now(), '', '', '', '');
  exception when unique_violation then
    return jsonb_build_object('status', 'email_taken');
  end;
  update public.profiles p set display_name = v_name, updated_at = now() where p.id = v_id;
  perform private.use_invitation(v_inv.id, v_id);
  return jsonb_build_object('status', 'joined', 'email', v_email);
end;
$$;

-- The same for someone signed in. "own_student": it's for this very person's
-- observers, so a student opened it on their own account.
create function public.accept_observer_invitation(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_user();
  v_info jsonb;
  v_inv  public.observer_invitations;
begin
  if private.is_test_student(v_uid) then
    perform private.deny();
  end if;
  perform private.lock_user(v_uid);
  if private.is_rate_limited(v_uid, 'parent_link') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  v_info := public.observer_invitation_info(p_code);
  if v_info ->> 'status' <> 'ok' then
    if v_info ->> 'status' = 'invalid' then
      insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'parent_link', false);
    end if;
    return v_info;
  end if;
  select i.* into v_inv from public.observer_invitations i where i.id = private.invitation_of_code(p_code) for update;
  if v_inv.accepted_at is not null or v_inv.canceled_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  if exists (select 1 from public.observer_invitation_students x
              where x.invitation_id = v_inv.id and x.removed_at is null
                and (x.student_id = v_uid or x.student_email = private.proven_email(v_uid))) then
    return jsonb_build_object('status', 'own_student');
  end if;
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'parent_link', true);
  -- Still the name made from their email address: the office's is better.
  update public.profiles p set display_name = v_inv.name, updated_at = now()
    from auth.users u
   where p.id = v_uid and u.id = v_uid and p.display_name = left(btrim(split_part(u.email::text, '@', 1)), 80);
  perform private.use_invitation(v_inv.id, v_uid);
  return v_info || jsonb_build_object('status', 'joined');
end;
$$;

create function private.live_sign_in_link(p_token text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select k.id from public.observer_sign_in_links k
   where k.token_hash = private.hash_code(coalesce(p_token, '')) and k.used_at is null and k.expires_at > now()
     and private.only_observes(k.observer_id)
     and not exists (select 1 from public.sign_in_state x where x.user_id = k.observer_id and x.off_at is not null);
$$;

-- Whose link it is, for the page that asks before using it (opening the
-- address alone, as an email program may, never uses it up). Null: not a live one.
create function public.observer_sign_in_link_name(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name from public.observer_sign_in_links k join public.profiles p on p.id = k.observer_id
   where k.id = private.live_sign_in_link(p_token);
$$;

-- Uses it: a new random password, for the server to sign in with once. The
-- old password stops working, and the person then picks a new one.
create function public.use_observer_sign_in_link(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link     public.observer_sign_in_links;
  v_password text := encode(extensions.gen_random_bytes(32), 'hex');
  v_email    text;
begin
  select k.* into v_link from public.observer_sign_in_links k where k.id = private.live_sign_in_link(p_token) for update;
  if v_link.id is null or v_link.used_at is not null then
    return null;
  end if;
  update public.observer_sign_in_links k set used_at = now() where k.id = v_link.id;
  update auth.users u set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)), updated_at = now()
   where u.id = v_link.observer_id returning u.email into v_email;
  return jsonb_build_object('email', v_email, 'password', v_password);
end;
$$;

-- After signing in with Google or Microsoft. An account made with a code, for
-- an address the office hadn't typed, may have been made by someone else: now
-- that the address is proven, only its owner keeps a way in. True when that
-- just happened (the server then signs every other device out).
create function public.prove_my_email()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update auth.users u
     set encrypted_password = '', raw_app_meta_data = u.raw_app_meta_data || '{"email_checked": true}'::jsonb, updated_at = now()
   where u.id = v_uid and u.raw_app_meta_data ->> 'email_checked' = 'false'
     and exists (select 1 from auth.identities d
                  where d.user_id = v_uid and d.provider in ('google', 'azure')
                    and lower(d.identity_data ->> 'email') = lower(u.email::text)
                    and d.identity_data ->> 'email_verified' = 'true');
  return found;
end;
$$;

-- Becoming a teacher needs an address that's known to be theirs. Otherwise as before.
create or replace function public.redeem_teacher_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_user();
  v_inv   record;
  v_email text;
begin
  if private.user_has_role(v_uid, 'teacher') then
    raise exception 'mastery_lab: already a teacher' using errcode = '22023';
  end if;

  perform private.lock_user(v_uid);                                  -- L0
  if private.is_rate_limited(v_uid, 'teacher_invite') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  -- Lock the invitation row before checking it; a concurrent redemption of
  -- the same code waits here and then sees accepted_at set.
  select ti.* into v_inv
  from public.teacher_invitations ti
  where ti.code_hash = private.hash_code(btrim(coalesce(p_code, '')))
  for no key update;                                                 -- L8

  v_email := private.proven_email(v_uid);

  if v_inv.id is null
     or v_inv.accepted_at is not null
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or v_email is null
     or v_email is distinct from v_inv.email then
    insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', false);
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.teacher_invitations ti
     set accepted_at = now(), accepted_by = v_uid
   where ti.id = v_inv.id;
  insert into public.user_roles (user_id, role, granted_by, invitation_id)
  values (v_uid, 'teacher', v_inv.created_by, v_inv.id);
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', true);
  return jsonb_build_object('status', 'redeemed');
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. What everyone else sees
-- -----------------------------------------------------------------------------

-- A student's first class: whoever was invited for their school email, and has
-- joined, follows them from now on.
create function private.tg_link_waiting_observers()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_email text := private.proven_email(new.student_id);
begin
  if v_email is null or not exists (select 1 from public.observer_invitation_students x where x.student_email = v_email) then
    return null;
  end if;
  insert into public.parent_links (parent_id, student_id)
  select distinct i.accepted_by, new.student_id
    from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id
   where x.student_email = v_email and x.removed_at is null and i.accepted_by is not null and i.accepted_by <> new.student_id
  on conflict do nothing;
  -- One line each: it may be on the invitation by name too.
  delete from public.observer_invitation_students x
   where x.student_email = v_email
     and exists (select 1 from public.observer_invitation_students y where y.invitation_id = x.invitation_id and y.student_id = new.student_id);
  update public.observer_invitation_students x set student_id = new.student_id, student_email = null where x.student_email = v_email;
  return null;
end;
$$;
create trigger class_enrollments_link_waiting_observers
  after insert on public.class_enrollments
  for each row execute function private.tg_link_waiting_observers();

-- Invited for this student, still to join, with a code that works.
create function private.invited_observers(p_student_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'invited_at', i.invited_at) order by i.invited_at, i.id), '[]'::jsonb)
    from public.observer_invitation_students x
    join public.observer_invitations i on i.id = x.invitation_id
   where x.student_id = p_student_id and x.removed_at is null
     and i.accepted_at is null and i.canceled_at is null and i.expires_at > now();
$$;

-- As before, with who was invited and hasn't joined yet.
create or replace function public.my_family()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return jsonb_build_object(
    'parents', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.display_name, 'linked_at', l.created_at) order by l.created_at)
        from public.parent_links l
        join public.profiles p on p.id = l.parent_id
       where l.student_id = v_uid), '[]'::jsonb),
    'invited', private.invited_observers(v_uid),
    'code_expires_at', null);
end;
$$;

-- As student_parents, for the student's page: with emails, so the teacher can
-- write to them, and who was invited. Null for a student in none of the
-- teacher's classes.
create function public.student_observers(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_student_id is null or not exists (
    select 1 from public.class_enrollments e
      join public.classes c on c.id = e.class_id
     where e.student_id = p_student_id and c.teacher_id = v_uid) then
    return null;
  end if;
  return jsonb_build_object(
    'joined', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.display_name, 'email', lower(u.email::text), 'linked_at', l.created_at) order by l.created_at)
        from public.parent_links l
        join public.profiles p on p.id = l.parent_id
        join auth.users u on u.id = p.id
       where l.student_id = p_student_id), '[]'::jsonb),
    'invited', private.invited_observers(p_student_id));
end;
$$;

-- A linked student's work in every open class: what's missing and what's next,
-- as their own pages say it. Null for anyone not linked to them.
create function public.observer_work(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from public.parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('course_id', w.course_id, 'kind', w.kind, 'id', w.id, 'title', w.title, 'lab_id', w.lab_id, 'due_at', w.due_at,
                                        'state', w.state, 'started', w.started, 'excused', w.excused, 'upcoming', w.upcoming)
                     order by w.due_at, w.title, w.id)
      from private.student_work(p_student_id, array(
             select ce.class_id from public.class_enrollments ce
               join public.classes c on c.id = ce.class_id and c.archived_at is null
              where ce.student_id = p_student_id and ce.status = 'active')) w), '[]'::jsonb);
end;
$$;

-- A linked student's new scores, as their own Home lists them: which are new,
-- and whether the teacher left a note. The scores come from observer_class_grades.
create function public.observer_new_scores(p_student_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_user();
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub    text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_out    jsonb;
begin
  if p_student_id is null or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from public.parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_student_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', p_student_id::text, true);
  select coalesce(jsonb_agg(jsonb_build_object('assignment_id', m.assignment_id, 'course_id', m.course_id, 'teacher', m.teacher, 'has_note', m.has_note)), '[]'::jsonb)
    into v_out from public.my_scores() m;
  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);
  return v_out;
end;
$$;

-- An observer dismisses a line of "Needs a look" from their own Home.
alter table public.home_dismissals drop constraint home_dismissals_kind_check;
alter table public.home_dismissals add constraint home_dismissals_kind_check
  check (kind in ('help', 'check', 'grading', 'score', 'practice', 'observed'));

create or replace function public.dismiss_from_home(p_kind text, p_item_key text, p_shown jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_id  uuid;
begin
  if p_kind is null or p_kind not in ('grading', 'score', 'practice', 'observed') or coalesce(char_length(p_item_key), 0) not between 1 and 200 then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  perform private.require_role(case p_kind when 'grading' then 'teacher' when 'observed' then 'parent' else 'student' end::public.app_role);
  insert into public.home_dismissals (user_id, kind, item_key, shown) values (v_uid, p_kind, p_item_key, coalesce(p_shown, '{}'::jsonb))
  on conflict on constraint home_dismissals_one do update
    set shown = excluded.shown, started_at = clock_timestamp(), dismissed_at = clock_timestamp()
  returning id into v_id;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Privileges
-- -----------------------------------------------------------------------------

-- Only the office adds observers now. Links already made stay; a code a
-- student had waiting stops working.
revoke execute on function public.make_family_code(), public.link_family_code(text) from authenticated;

revoke all on public.office_staff, public.school_office, public.observer_invitations, public.observer_invitation_students,
  public.observer_sign_in_links, public.observer_join_tries, public.observer_events
  from public, anon, authenticated, service_role;

revoke all on function
  private.proven_email(uuid),
  private.user_of_email(text),
  private.is_office(uuid),
  private.require_office(),
  private.tg_log_observer_link(),
  private.new_observer_code(),
  private.first_name(text),
  private.is_followable(uuid),
  private.invitation_shown(uuid, text),
  private.only_observes(uuid),
  private.caller_hash(),
  private.too_many_join_tries(),
  private.log_join_try(),
  private.invitation_of_code(text),
  private.use_invitation(uuid, uuid),
  private.live_sign_in_link(text),
  private.tg_link_waiting_observers(),
  private.invited_observers(uuid),
  public.am_i_office(),
  public.office_staff_list(),
  public.add_office_staff(text),
  public.remove_office_staff(uuid),
  public.school_office_contact(),
  public.save_school_office(text, text, text),
  public.office_students(text),
  public.make_observer_invitations(jsonb),
  public.remake_observer_invitation(uuid),
  public.cancel_observer_invitation(uuid),
  public.set_observer_student(uuid, uuid, boolean),
  public.set_invited_student(uuid, boolean),
  public.add_invited_student(uuid, uuid),
  public.confirm_observer_email(uuid),
  public.office_observers(),
  public.make_observer_sign_in_link(uuid),
  public.observer_invitation_info(text),
  public.join_as_observer(text, text, text, text),
  public.accept_observer_invitation(text),
  public.observer_sign_in_link_name(text),
  public.use_observer_sign_in_link(text),
  public.prove_my_email(),
  public.student_observers(uuid),
  public.observer_new_scores(uuid),
  public.observer_work(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.am_i_office(),
  public.office_staff_list(),
  public.add_office_staff(text),
  public.remove_office_staff(uuid),
  public.school_office_contact(),
  public.save_school_office(text, text, text),
  public.office_students(text),
  public.make_observer_invitations(jsonb),
  public.remake_observer_invitation(uuid),
  public.cancel_observer_invitation(uuid),
  public.set_observer_student(uuid, uuid, boolean),
  public.set_invited_student(uuid, boolean),
  public.add_invited_student(uuid, uuid),
  public.confirm_observer_email(uuid),
  public.office_observers(),
  public.make_observer_sign_in_link(uuid),
  public.observer_invitation_info(text),
  public.accept_observer_invitation(text),
  public.observer_sign_in_link_name(text),
  public.use_observer_sign_in_link(text),
  public.prove_my_email(),
  public.student_observers(uuid),
  public.observer_new_scores(uuid),
  public.observer_work(uuid)
to authenticated;

-- No session yet: the code or the link is what they have.
grant execute on function
  public.school_office_contact(),
  public.observer_invitation_info(text),
  public.join_as_observer(text, text, text, text),
  public.observer_sign_in_link_name(text),
  public.use_observer_sign_in_link(text)
to anon;
