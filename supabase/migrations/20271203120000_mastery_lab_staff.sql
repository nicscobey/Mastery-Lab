-- Many schools, step 3: STEMwise staff (docs/many-schools-design.md).
--
-- The people who run STEMwise itself: they add a school, invite its first admin,
-- keep its privacy agreement, and can turn it off. They see how many people a
-- school has and who its admins are, never a student, a class's work or a grade.
-- Every change is on a record. Being staff gives nothing inside any school.
--
-- The first staff member is the first admin STEMwise had. Another staff member can
-- be added on the staff page.

create table public.stemwise_staff (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now()
);
insert into public.stemwise_staff (user_id)
select r.user_id from public.user_roles r where r.role = 'admin' order by r.granted_at, r.user_id limit 1;

create table public.staff_record (
  id        bigint generated always as identity primary key,
  staff_id  uuid references public.profiles (id) on delete set null,
  school_id uuid references public.schools (id) on delete restrict,
  what      text not null check (char_length(what) <= 40),
  detail    jsonb not null default '{}'::jsonb,
  at        timestamptz not null default now()
);
create index staff_record_school_idx on public.staff_record (school_id, id desc);
create trigger staff_record_append_only before update or delete on public.staff_record for each row execute function private.tg_append_only();

alter table public.schools
  add column agreement_on date,
  add column off_by uuid references public.profiles (id) on delete set null,
  add column off_reason text not null default '' check (char_length(off_reason) <= 500);
create table public.school_papers (
  school_id uuid primary key references public.schools (id) on delete restrict,
  file_name text not null check (char_length(file_name) between 1 and 200),
  pdf       bytea not null check (octet_length(pdf) between 100 and 5242880),
  added_at  timestamptz not null default now()
);

create function private.is_staff(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select exists (select 1 from public.stemwise_staff s where s.user_id = p_user_id); $$;

create function private.require_staff()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not private.is_staff(v_uid) then
    raise exception 'mastery_lab: only STEMwise staff can do this' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create function private.note_staff(p_school_id uuid, p_what text, p_detail jsonb default '{}'::jsonb)
returns void
language sql
set search_path = ''
as $$ insert into public.staff_record (staff_id, school_id, what, detail) values ((select auth.uid()), p_school_id, p_what, p_detail); $$;

create function public.am_i_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(private.is_staff((select auth.uid())), false); $$;

-- The same answer for every page, with whether the person works for STEMwise.
create or replace function public.my_schools()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with here as (select private.my_school() as id),
  mine as (
    select s.id, coalesce(nullif(s.short_name, ''), s.name) as short, m.teacher, m.admin,
           exists (select 1 from public.office_staff o where o.school_id = s.id and o.email = private.proven_email(m.user_id)) as office
      from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
     where m.user_id = (select auth.uid()))
  select jsonb_build_object(
    'school', (select private.school_look(h.id) from here h),
    'teacher', coalesce((select m.teacher from mine m join here h on h.id = m.id), false),
    'admin', coalesce((select private.is_admin()), false),
    'teachers_make_classes', coalesce((select s.teachers_make_classes from public.schools s join here h on h.id = s.id), false),
    'observers_on', coalesce((select s.observers_on from public.schools s join here h on h.id = s.id), true),
    'staff', (select public.am_i_staff()),
    'schools', coalesce((select jsonb_agg(private.school_look(m.id) || jsonb_build_object('teacher', m.teacher, 'admin', m.admin, 'office', m.office) order by m.short, m.id)
                           from mine m where m.teacher or m.admin or m.office), '[]'::jsonb));
$$;

-- Bytes of files kept for a school: what its people put there.
create function private.school_bytes()
returns table (school_id uuid, bytes bigint)
language sql
stable
set search_path = ''
as $$
  select m.school_id, sum(f.bytes)::bigint
    from (select (storage.foldername(o.name))[1] as who, sum((o.metadata ->> 'size')::bigint) as bytes from storage.objects o group by 1) f
    join public.school_members m on m.user_id::text = f.who
   group by 1;
$$;

create function private.staff_school(s public.schools)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.school_look(s.id) || jsonb_build_object(
    'slug', s.slug, 'time_zone', s.time_zone, 'email_domains', s.email_domains, 'agreement_on', s.agreement_on,
    'agreement_file', (select p.file_name from public.school_papers p where p.school_id = s.id),
    'opened_at', s.opened_at, 'off_at', s.off_at, 'off_reason', s.off_reason, 'mine', private.at_school((select auth.uid()), s.id),
    'admins', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'email', u.email, 'me', p.id = (select auth.uid()), 'last_here', u.last_sign_in_at) order by p.display_name, p.id)
                          from public.school_members m join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
                         where m.school_id = s.id and m.admin and private.user_has_role(m.user_id, 'admin')), '[]'::jsonb),
    'invited', coalesce((select jsonb_agg(jsonb_build_object('id', ti.id, 'email', ti.email, 'at', ti.created_at, 'until', ti.expires_at) order by ti.created_at)
                           from public.teacher_invitations ti
                          where ti.school_id = s.id and ti.as_admin and ti.accepted_at is null and ti.revoked_at is null and ti.expires_at > now()), '[]'::jsonb),
    'teachers', (select count(*) from public.school_members m where m.school_id = s.id and m.teacher),
    'students', (select count(distinct e.student_id) from public.class_enrollments e join public.classes c on c.id = e.class_id join public.courses co on co.id = c.course_id
                  where co.school_id = s.id and e.status = 'active' and co.school_year = private.current_school_year() and not private.is_test_student(e.student_id)),
    'people', (select count(*) from public.school_members m where m.school_id = s.id),
    'classes', (select count(*) from public.courses co where co.school_id = s.id and co.archived_at is null and co.school_year = private.current_school_year()),
    'last_used', (select max(u.last_sign_in_at) from public.school_members m join auth.users u on u.id = m.user_id where m.school_id = s.id));
$$;

create function public.staff_schools()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return jsonb_build_object(
    'schools', (select coalesce(jsonb_agg(private.staff_school(s) || jsonb_build_object('bytes', coalesce(b.bytes, 0)) order by s.practice, s.name, s.id), '[]'::jsonb)
                  from public.schools s left join private.school_bytes() b on b.school_id = s.id),
    'bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o));
end;
$$;

create function private.staff_find(p_school_id uuid)
returns public.schools
language plpgsql
set search_path = ''
as $$
declare
  s public.schools;
begin
  perform private.require_staff();
  select * into s from public.schools x where x.id = p_school_id for update;
  if s.id is null then
    perform private.deny();
  end if;
  return s;
end;
$$;

create function private.clean_domains(p text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text[];
begin
  select coalesce(array_agg(distinct d), '{}') into v from (select lower(ltrim(btrim(x), '@')) as d from unnest(coalesce(p, '{}')) x) y where d <> '';
  if exists (select 1 from unnest(v) d where d !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' or char_length(d) > 120) then
    raise exception 'mastery_lab: a school email ends in something like oakridge.org' using errcode = '22023';
  end if;
  -- Anyone can have one of these, so it can't say which school they're at.
  if v && array['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com'] then
    raise exception 'mastery_lab: anyone can have an email there, so it can''t be a school''s' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function private.check_domains_free(p_school_id uuid, p text[])
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.schools s where s.id is distinct from p_school_id and s.email_domains && p) then
    raise exception 'mastery_lab: another school''s emails end the same way' using errcode = '23505';
  end if;
end;
$$;

-- An empty school. Nobody is invited or emailed.
-- "Lakeside Middle School" at /at/lakeside-middle-school; with a number when that's taken.
create function private.free_slug(p_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base text := btrim(left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-'), 36), '-');
  v_slug text;
begin
  if char_length(v_base) < 2 then
    v_base := 'school';
  end if;
  v_slug := v_base;
  for n in 2..999 loop
    exit when not exists (select 1 from public.schools s where s.slug = v_slug);
    v_slug := v_base || '-' || n;
  end loop;
  return v_slug;
end;
$$;

create function public.staff_add_school(p_name text, p_email_domains text[], p_time_zone text, p_choices_from uuid default null, p_practice boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_staff();
  v_domains text[] := private.clean_domains(p_email_domains);
  v_id      uuid;
begin
  if coalesce(btrim(p_name), '') = '' or char_length(btrim(p_name)) > 120 then
    raise exception 'mastery_lab: the school''s name needs 1 to 120 characters' using errcode = '22023';
  end if;
  if exists (select 1 from public.schools s where lower(s.name) = lower(btrim(p_name))) then
    raise exception 'mastery_lab: there''s already a school with that name' using errcode = '23505';
  end if;
  if not private.valid_time_zone(p_time_zone) then
    raise exception 'mastery_lab: unknown time zone' using errcode = '22023';
  end if;
  perform private.check_domains_free(null, v_domains);
  insert into public.schools (name, slug, email_domains, time_zone, practice, opened_at)
  values (btrim(p_name), private.free_slug(p_name), v_domains, p_time_zone, coalesce(p_practice, false), case when p_practice then now() end)
  returning id into v_id;
  -- Settings only: choices, and how grades are given. Never people, classes or questions.
  if p_choices_from is not null then
    perform private.set_school_choices(v_id, (select private.choices_of(s) from public.schools s where s.id = p_choices_from));
    update public.school_grading g set settings = f.settings, semesters = f.semesters from public.school_grading f where g.school_id = v_id and f.school_id = p_choices_from;
  end if;
  perform private.note_staff(v_id, 'added', jsonb_build_object('practice', coalesce(p_practice, false)));
  return v_id;
end;
$$;

create function public.staff_save_school(p_school_id uuid, p_name text, p_slug text, p_email_domains text[], p_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s         public.schools := private.staff_find(p_school_id);
  v_domains text[] := private.clean_domains(p_email_domains);
  v_slug    text := nullif(lower(btrim(coalesce(p_slug, ''))), '');
begin
  if coalesce(btrim(p_name), '') = '' or char_length(btrim(p_name)) > 120 then
    raise exception 'mastery_lab: the school''s name needs 1 to 120 characters' using errcode = '22023';
  end if;
  if v_slug is not null and v_slug !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])$' then
    raise exception 'mastery_lab: the sign-in page''s address can have letters, numbers and dashes' using errcode = '22023';
  end if;
  if exists (select 1 from public.schools x where x.slug = v_slug and x.id <> s.id) then
    raise exception 'mastery_lab: another school''s sign-in page has that address' using errcode = '23505';
  end if;
  if not private.valid_time_zone(p_time_zone) then
    raise exception 'mastery_lab: unknown time zone' using errcode = '22023';
  end if;
  perform private.check_domains_free(s.id, v_domains);
  update public.schools x set name = btrim(p_name), slug = v_slug, email_domains = v_domains, time_zone = p_time_zone, updated_at = now() where x.id = s.id;
  perform private.note_staff(s.id, 'changed');
end;
$$;

-- A school opens once its agreement is in and an admin has joined.
create function private.open_if_ready(p_school_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.schools s set opened_at = now()
   where s.id = p_school_id and s.opened_at is null and s.agreement_on is not null
     and exists (select 1 from public.school_members m where m.school_id = s.id and m.admin and private.user_has_role(m.user_id, 'admin'));
$$;

create function private.tg_school_ready()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.open_if_ready(new.school_id);
  return null;
end;
$$;
create trigger school_members_ready after insert or update of admin on public.school_members for each row when (new.admin) execute function private.tg_school_ready();

create function public.staff_set_agreement(p_school_id uuid, p_signed_on date, p_file_name text default null, p_pdf text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s     public.schools := private.staff_find(p_school_id);
  v_pdf bytea;
begin
  if p_signed_on is null or p_signed_on > (now() at time zone s.time_zone)::date then
    raise exception 'mastery_lab: pick the day it was signed' using errcode = '22023';
  end if;
  if p_pdf is not null then
    begin
      v_pdf := decode(p_pdf, 'base64');
    exception when others then
      v_pdf := null;
    end;
    if v_pdf is null or octet_length(v_pdf) not between 100 and 5242880 or substring(v_pdf from 1 for 5) <> '%PDF-'::bytea then
      raise exception 'mastery_lab: the signed copy has to be a PDF, up to 5 MB' using errcode = '22023';
    end if;
    insert into public.school_papers (school_id, file_name, pdf) values (s.id, left(coalesce(nullif(btrim(p_file_name), ''), 'agreement.pdf'), 200), v_pdf)
    on conflict (school_id) do update set file_name = excluded.file_name, pdf = excluded.pdf, added_at = now();
  elsif not exists (select 1 from public.school_papers p where p.school_id = s.id) then
    raise exception 'mastery_lab: add the signed copy' using errcode = '22023';
  end if;
  update public.schools x set agreement_on = p_signed_on, updated_at = now() where x.id = s.id;
  perform private.open_if_ready(s.id);
  perform private.note_staff(s.id, 'agreement', jsonb_build_object('signed_on', p_signed_on));
end;
$$;

create function public.staff_agreement(p_school_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return (select replace(encode(p.pdf, 'base64'), chr(10), '') from public.school_papers p where p.school_id = p_school_id);
end;
$$;

-- A link to give a school's admin. They become a teacher and an admin there, the
-- same as an admin who was a teacher first.
create function public.staff_invite_admin(p_school_id uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s       public.schools := private.staff_find(p_school_id);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_code  text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 200 then
    raise exception 'mastery_lab: that doesn''t look like an email address' using errcode = '22023';
  end if;
  if s.off_at is not null then
    raise exception 'mastery_lab: this school is turned off' using errcode = '55000';
  end if;
  if exists (select 1 from public.school_members m where m.school_id = s.id and m.admin and m.user_id = private.user_of_email(v_email)) then
    raise exception 'mastery_lab: they''re already an admin there' using errcode = '22023';
  end if;
  update public.teacher_invitations ti set revoked_at = now()
   where ti.school_id = s.id and ti.email = v_email and ti.accepted_at is null and ti.revoked_at is null;
  insert into public.teacher_invitations (school_id, email, code_hash, created_by, expires_at, as_admin)
  values (s.id, v_email, private.hash_code(v_code), (select auth.uid()), now() + interval '14 days', true);
  perform private.note_staff(s.id, 'invited_admin', jsonb_build_object('email', v_email));
  return v_code;
end;
$$;

create function public.staff_cancel_invite(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school uuid;
begin
  perform private.require_staff();
  update public.teacher_invitations ti set revoked_at = now()
   where ti.id = p_invitation_id and ti.as_admin and ti.accepted_at is null and ti.revoked_at is null returning ti.school_id into v_school;
  if v_school is null then
    perform private.deny();
  end if;
  perform private.note_staff(v_school, 'canceled_invite');
end;
$$;

create or replace function private.tg_teacher_invitations_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.school_id := coalesce(new.school_id, private.my_school(), private.only_school());
  if not private.admin_at(new.created_by, new.school_id) and not (new.as_admin and private.is_staff(new.created_by)) then
    raise exception 'mastery_lab: only admins create teacher invitations' using errcode = '42501';
  end if;
  return new;
end;
$$;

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

  -- The first admin of a school can be a teacher there already.
  if private.teaches_at(v_uid, v_inv.school_id) and not v_inv.as_admin then
    raise exception 'mastery_lab: already a teacher' using errcode = '22023';
  end if;

  update public.teacher_invitations ti
     set accepted_at = now(), accepted_by = v_uid
   where ti.id = v_inv.id;
  insert into public.user_roles (user_id, role, granted_by, invitation_id)
  values (v_uid, 'teacher', v_inv.created_by, v_inv.id)
  on conflict do nothing;                                            -- a teacher at another school already
  perform private.join_school(v_inv.school_id, v_uid, true);
  -- They came for this school, so it's the one that opens. Before the admin
  -- role: becoming an admin happens at the school in use (tg_role_school), and
  -- never at one they already taught at.
  perform private.use_school(v_uid, v_inv.school_id);
  if v_inv.as_admin then
    insert into public.user_roles (user_id, role, granted_by) values (v_uid, 'admin', v_inv.created_by) on conflict do nothing;
    perform private.join_school(v_inv.school_id, v_uid, true, true);
  end if;
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', true);
  return jsonb_build_object('status', 'redeemed');
end;
$$;

-- Nobody can sign in to a school that's off; nothing is deleted. Someone who is also
-- at another school keeps that one.
create function public.staff_turn_off(p_school_id uuid, p_name text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.schools := private.staff_find(p_school_id);
begin
  if s.off_at is not null then
    return;
  end if;
  if lower(btrim(coalesce(p_name, ''))) <> lower(s.name) or s.name = '' then
    raise exception 'mastery_lab: type the school''s name exactly as it is' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' or char_length(btrim(p_reason)) > 500 then
    raise exception 'mastery_lab: say why, in up to 500 characters' using errcode = '22023';
  end if;
  if private.at_school((select auth.uid()), s.id) and private.active_schools((select auth.uid())) <= 1 then
    raise exception 'mastery_lab: it''s the only school you''re at, so you couldn''t sign in to turn it back on' using errcode = '55000';
  end if;
  update public.schools x set off_at = now(), off_by = (select auth.uid()), off_reason = btrim(p_reason) where x.id = s.id;
  perform private.note_staff(s.id, 'turned_off', jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

create function public.staff_turn_on(p_school_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.schools := private.staff_find(p_school_id);
begin
  if s.off_at is null then
    return;
  end if;
  update public.schools x set off_at = null, off_by = null, off_reason = '' where x.id = s.id;
  perform private.note_staff(s.id, 'turned_on');
end;
$$;

create or replace function public.check_sign_in()
returns void
language plpgsql
stable
security definer
set search_path = ''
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
  -- Their school is off, and they teach, study or work at no other. Being on
  -- another's list with nothing to do there (everyone who signs up while there's
  -- one school is on its list) doesn't count.
  if exists (select 1 from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is not null
              where m.user_id = (v_claims ->> 'sub')::uuid)
     and private.active_schools((v_claims ->> 'sub')::uuid) = 0 and not private.is_staff((v_claims ->> 'sub')::uuid) then
    raise exception 'mastery_lab: your school''s STEMwise is turned off' using errcode = 'PT401';
  end if;
end;
$$;

-- Staff, and the record.
create function public.staff_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.user_id, 'name', p.display_name, 'email', u.email, 'me', s.user_id = (select auth.uid()), 'since', s.added_at) order by s.added_at, s.user_id)
                     from public.stemwise_staff s join public.profiles p on p.id = s.user_id join auth.users u on u.id = s.user_id), '[]'::jsonb);
end;
$$;

create function public.staff_add(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_staff();
  v_id  uuid := private.user_of_email(p_email);
begin
  if v_id is null or private.is_test_student(v_id) then
    raise exception 'mastery_lab: nobody has signed in to STEMwise with that email yet' using errcode = '22023';
  end if;
  insert into public.stemwise_staff (user_id, added_by) values (v_id, v_uid) on conflict do nothing;
  if found then
    perform private.note_staff(null, 'staff_added', jsonb_build_object('name', (select p.display_name from public.profiles p where p.id = v_id)));
  end if;
end;
$$;

create function public.staff_remove(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_staff();
begin
  -- One change to the list at a time, so two can't remove each other.
  perform 1 from public.stemwise_staff s order by s.user_id for update;
  if p_user_id = v_uid then
    raise exception 'mastery_lab: you can''t remove yourself; ask another staff member' using errcode = '55000';
  end if;
  delete from public.stemwise_staff s where s.user_id = p_user_id;
  if found then
    perform private.note_staff(null, 'staff_removed', jsonb_build_object('name', (select p.display_name from public.profiles p where p.id = p_user_id)));
  end if;
end;
$$;

create function public.staff_record_list(p_school_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return coalesce((select jsonb_agg(x.r order by x.id desc) from (
    select r.id, jsonb_build_object('id', r.id, 'who', p.display_name, 'school_id', r.school_id, 'school', s.name, 'what', r.what, 'detail', r.detail, 'at', r.at) as r
      from public.staff_record r left join public.profiles p on p.id = r.staff_id left join public.schools s on s.id = r.school_id
     where p_school_id is null or r.school_id = p_school_id order by r.id desc limit 200) x), '[]'::jsonb);
end;
$$;

-- What a school's admins passed on. Never who wrote it, nor their picture.
alter table public.help_notes add column passed_at timestamptz, add column passed_by uuid references public.profiles (id) on delete set null,
  add column staff_done_at timestamptz;
create index help_notes_passed_idx on public.help_notes (passed_at desc) where passed_at is not null;

create function public.pass_help_on(p_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  update public.help_notes n set passed_at = case when p_on then coalesce(n.passed_at, now()) end, passed_by = case when p_on then coalesce(n.passed_by, v_uid) end,
         staff_done_at = case when p_on then n.staff_done_at end
   where n.id = p_id and n.school_id = private.my_school() and n.same_as is null;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create function public.staff_help()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'school', s.name, 'role', n.sender_role, 'kind', n.kind, 'body', n.body, 'page', regexp_replace(regexp_replace(n.page_path, '[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}', '…', 'gi'), '\?.*$', ''),
                                                       'browser', n.browser, 'screen', n.screen, 'passed_at', n.passed_at, 'passed_by', p.display_name, 'done_at', n.staff_done_at)
                                    order by (n.staff_done_at is not null), n.passed_at desc, n.id)
                     from (select * from public.help_notes x where x.passed_at is not null order by x.passed_at desc limit 500) n
                     join public.schools s on s.id = n.school_id left join public.profiles p on p.id = n.passed_by), '[]'::jsonb);
end;
$$;

create function public.staff_help_done(p_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  update public.help_notes n set staff_done_at = case when p_done then now() end where n.id = p_id and n.passed_at is not null;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create or replace function public.help_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'from', p.display_name, 'role', n.sender_role, 'student_view', n.student_view, 'kind', n.kind, 'body', n.body,
             'page_path', n.page_path, 'page_title', n.page_title, 'browser', n.browser, 'screen', n.screen, 'picture_path', n.picture_path,
             'passed_at', n.passed_at, 'staff_done_at', n.staff_done_at, 'status', n.status, 'reply', n.reply, 'changed_at', n.changed_at, 'created_at', n.created_at,
             'same', coalesce((
               select jsonb_agg(jsonb_build_object('id', o.id, 'from', op.display_name, 'role', o.sender_role, 'body', o.body, 'picture_path', o.picture_path,
                                                   'created_at', o.created_at) order by o.created_at, o.id)
                 from public.help_notes o join public.profiles op on op.id = o.sender_id
                where o.same_as = n.id), '[]'::jsonb))
             order by n.created_at desc, n.id)
      from (select * from public.help_notes x where x.school_id = (select private.my_school()) and x.same_as is null order by x.created_at desc limit 1000) n
      join public.profiles p on p.id = n.sender_id), '[]'::jsonb);
end;
$$;

-- Who may call what ---------------------------------------------------------------------

revoke all on function
  private.is_staff(uuid),
  private.require_staff(),
  private.note_staff(uuid, text, jsonb),
  private.free_slug(text),
  public.am_i_staff(),
  private.school_bytes(),
  private.staff_school(public.schools),
  public.staff_schools(),
  private.staff_find(uuid),
  private.clean_domains(text[]),
  private.check_domains_free(uuid, text[]),
  public.staff_add_school(text, text[], text, uuid, boolean),
  public.staff_save_school(uuid, text, text, text[], text),
  private.open_if_ready(uuid),
  private.tg_school_ready(),
  public.staff_set_agreement(uuid, date, text, text),
  public.staff_agreement(uuid),
  public.staff_invite_admin(uuid, text),
  public.staff_cancel_invite(uuid),
  public.staff_turn_off(uuid, text, text),
  public.staff_turn_on(uuid),
  public.staff_list(),
  public.staff_add(text),
  public.staff_remove(uuid),
  public.staff_record_list(uuid),
  public.pass_help_on(uuid, boolean),
  public.staff_help(),
  public.staff_help_done(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.am_i_staff(),
  public.staff_schools(),
  public.staff_add_school(text, text[], text, uuid, boolean),
  public.staff_save_school(uuid, text, text, text[], text),
  public.staff_set_agreement(uuid, date, text, text),
  public.staff_agreement(uuid),
  public.staff_invite_admin(uuid, text),
  public.staff_cancel_invite(uuid),
  public.staff_turn_off(uuid, text, text),
  public.staff_turn_on(uuid),
  public.staff_list(),
  public.staff_add(text),
  public.staff_remove(uuid),
  public.staff_record_list(uuid),
  public.pass_help_on(uuid, boolean),
  public.staff_help(),
  public.staff_help_done(uuid, boolean)
  to authenticated;

-- Read through functions only.
alter table public.stemwise_staff enable row level security;
alter table public.staff_record enable row level security;
alter table public.school_papers enable row level security;
revoke all on public.stemwise_staff, public.staff_record, public.school_papers from public, anon, authenticated, service_role;
