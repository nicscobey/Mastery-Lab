-- Many schools, step 1: every class, person and setting belongs to a school
-- (docs/many-schools-design.md).
--
-- Until now the database held one school, and "the school's" meant "the only
-- one". Now there is a schools table, and everyone who was here is put in one
-- school, so nothing looks different until a second is added.
--
--   schools          one row for each school
--   school_members   who belongs to which, and whether they teach or are an
--                    admin there. user_roles still says what someone is; this
--                    says where. Being an admin needs both.
--   courses.school_id  a class is in one school, and never moves to another
--
-- private.my_school() is the school the signed-in person is using: the one they
-- chose, or the only one they have. Every admin and office function works on
-- that school, and refuses a class, a person or a row from any other.
--
-- 1. Schools and who is in them   2. Where every row belongs   3. The school I'm using
-- 4. Admins see their own school   5. Classes and years   6. Grading and dates
-- 7. Teachers   8. The office and observers   9. Help   10. Being at two schools

-- 1. Schools and who is in them ---------------------------------------------------

create table public.schools (
  id            uuid primary key default gen_random_uuid(),
  name          text not null default '' check (char_length(name) <= 120 and name = btrim(name)),
  short_name    text not null default '' check (char_length(short_name) <= 40 and short_name = btrim(short_name)),
  -- The end of its sign-in page's address: /at/oakridge.
  slug          text unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])$'),
  time_zone     text not null default 'America/Los_Angeles' check (char_length(time_zone) <= 60),
  -- What the school's own email addresses end in, without the @.
  email_domains text[] not null default '{}' check (cardinality(email_domains) <= 10),
  -- Made-up people, for trying things.
  practice      boolean not null default false,
  -- No student can be added before it opens.
  opened_at     timestamptz,
  off_at        timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.school_members (
  school_id  uuid not null references public.schools (id) on delete restrict,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  teacher    boolean not null default false,
  admin      boolean not null default false,
  -- The school they chose, when they have more than one.
  chosen     boolean not null default false,
  joined_at  timestamptz not null default now(),
  primary key (school_id, user_id)
);
create index school_members_user_idx on public.school_members (user_id);
create unique index school_members_one_chosen on public.school_members (user_id) where chosen;

-- Everyone who is here already is at one school.
insert into public.schools (name, time_zone, opened_at)
select btrim(coalesce((select o.school_name from public.school_office o), '')),
       coalesce((select c.time_zone from public.school_calendars c where private.valid_time_zone(c.time_zone)
                  group by c.time_zone order by count(*) desc, c.time_zone limit 1), 'America/Los_Angeles'),
       now();

insert into public.school_members (school_id, user_id, teacher, admin, joined_at)
select s.id, p.id,
       exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'teacher'),
       exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin'),
       p.created_at
  from public.schools s cross join public.profiles p
 where not private.is_test_student(p.id);

-- The only open school, or null when there are more. What a row gets when
-- nothing else says which school it's for.
create function private.only_school()
returns uuid
language sql
stable
set search_path = ''
as $$
  select case when count(*) = 1 then (array_agg(s.id))[1] end from public.schools s where not s.practice and s.off_at is null and s.opened_at is not null;
$$;

create function private.at_school(p_user_id uuid, p_school_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.school_members m where m.user_id = p_user_id and m.school_id = p_school_id);
$$;

create function private.teaches_at(p_user_id uuid, p_school_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_role(p_user_id, 'teacher')
     and exists (select 1 from public.school_members m where m.user_id = p_user_id and m.school_id = p_school_id and m.teacher);
$$;

create function private.admin_at(p_user_id uuid, p_school_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_role(p_user_id, 'admin')
     and exists (select 1 from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
                  where m.user_id = p_user_id and m.school_id = p_school_id and m.admin);
$$;

-- 2. Where every row belongs ------------------------------------------------------

-- The school the signed-in person is using: the one they chose, or else the one
-- where they're an admin, teach, or came to last.
create function private.school_in_use(p_user_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select m.school_id
    from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
   where m.user_id = p_user_id
   order by m.chosen desc, m.admin desc, m.teacher desc, m.joined_at desc, m.school_id
   limit 1;
$$;

create function private.my_school()
returns uuid
language sql
stable
security definer cost 5000
set search_path = ''
as $$ select private.school_in_use((select auth.uid())); $$;

create function private.require_my_school()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_school uuid := private.my_school();
begin
  if v_school is null then
    raise exception 'mastery_lab: you aren''t at a school in STEMwise yet' using errcode = '42501';
  end if;
  return v_school;
end;
$$;

-- A row that doesn't say which school it's for is for the school of whoever made it.
create function private.tg_fill_school()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.school_id := coalesce(new.school_id, private.my_school(), private.only_school());
  return new;
end;
$$;

-- A class: its teacher's school. When they teach at two, the one being used.
create function private.tg_course_school()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.school_id is null then
    new.school_id := (select m.school_id from public.school_members m
                       where m.user_id = new.teacher_id and m.teacher
                       order by (m.school_id = private.my_school()) desc nulls last, m.chosen desc, m.joined_at desc, m.school_id limit 1);
  end if;
  if not private.teaches_at(new.teacher_id, new.school_id) then
    raise exception 'mastery_lab: that teacher isn''t at this school' using errcode = '22023';
  end if;
  return new;
end;
$$;

alter table public.courses add column school_id uuid references public.schools (id) on delete restrict;
alter table public.courses disable trigger user;
update public.courses set school_id = (select s.id from public.schools s);
alter table public.courses enable trigger user;
alter table public.courses alter column school_id set not null;
create index courses_school_idx on public.courses (school_id, school_year);
create trigger courses_school before insert on public.courses for each row execute function private.tg_course_school();
create trigger courses_school_fixed before update of school_id on public.courses for each row execute function private.tg_immutable_columns('school_id');

create function private.course_school(p_course_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$ select co.school_id from public.courses co where co.id = p_course_id; $$;

alter table public.school_grading add column school_id uuid references public.schools (id) on delete restrict;
alter table public.school_grading disable trigger user;
update public.school_grading set school_id = (select s.id from public.schools s);
alter table public.school_grading enable trigger user;
alter table public.school_grading alter column school_id set not null;
create trigger a_fill_school before insert on public.school_grading for each row execute function private.tg_fill_school();
alter table public.school_grading drop constraint school_grading_pkey, drop constraint school_grading_only_row_check, drop column only_row, add primary key (school_id);
alter table public.school_office add column school_id uuid references public.schools (id) on delete restrict;
alter table public.school_office disable trigger user;
update public.school_office set school_id = (select s.id from public.schools s);
alter table public.school_office enable trigger user;
alter table public.school_office alter column school_id set not null;
create trigger a_fill_school before insert on public.school_office for each row execute function private.tg_fill_school();
-- Its name is the school's now.
alter table public.school_office drop constraint school_office_pkey, drop constraint school_office_only_row_check, drop column only_row, drop column school_name, add primary key (school_id);
alter table public.school_years add column school_id uuid references public.schools (id) on delete restrict;
alter table public.school_years disable trigger user;
update public.school_years set school_id = (select s.id from public.schools s);
alter table public.school_years enable trigger user;
alter table public.school_years alter column school_id set not null;
create trigger a_fill_school before insert on public.school_years for each row execute function private.tg_fill_school();
alter table public.school_years drop constraint school_years_pkey, add primary key (school_id, school_year);
alter table public.planned_classes add column school_id uuid references public.schools (id) on delete restrict;
alter table public.planned_classes disable trigger user;
update public.planned_classes set school_id = (select s.id from public.schools s);
alter table public.planned_classes enable trigger user;
alter table public.planned_classes alter column school_id set not null;
create trigger a_fill_school before insert on public.planned_classes for each row execute function private.tg_fill_school();
create index planned_classes_school_idx on public.planned_classes (school_id, school_year, checking);
alter table public.office_staff add column school_id uuid references public.schools (id) on delete restrict;
alter table public.office_staff disable trigger user;
update public.office_staff set school_id = (select s.id from public.schools s);
alter table public.office_staff enable trigger user;
alter table public.office_staff alter column school_id set not null;
create trigger a_fill_school before insert on public.office_staff for each row execute function private.tg_fill_school();
alter table public.office_staff drop constraint office_staff_email_key, add constraint office_staff_email_key unique (email, school_id);
alter table public.help_notes add column school_id uuid references public.schools (id) on delete restrict;
alter table public.help_notes disable trigger user;
update public.help_notes set school_id = (select s.id from public.schools s);
alter table public.help_notes enable trigger user;
alter table public.help_notes alter column school_id set not null;
create trigger a_fill_school before insert on public.help_notes for each row execute function private.tg_fill_school();
create index help_notes_school_idx on public.help_notes (school_id, created_at desc);
alter table public.teacher_invitations add column school_id uuid references public.schools (id) on delete restrict;
alter table public.teacher_invitations disable trigger user;
update public.teacher_invitations set school_id = (select s.id from public.schools s);
alter table public.teacher_invitations enable trigger user;
alter table public.teacher_invitations alter column school_id set not null;
create trigger a_fill_school before insert on public.teacher_invitations for each row execute function private.tg_fill_school();
-- The first admin of a new school is invited as one.
alter table public.teacher_invitations add column as_admin boolean not null default false;
drop index public.teacher_invitations_one_open_per_email;
create unique index teacher_invitations_one_open_per_email on public.teacher_invitations (school_id, email) where accepted_at is null and revoked_at is null;
alter table public.observer_invitations add column school_id uuid references public.schools (id) on delete restrict;
alter table public.observer_invitations disable trigger user;
update public.observer_invitations set school_id = (select s.id from public.schools s);
alter table public.observer_invitations enable trigger user;
alter table public.observer_invitations alter column school_id set not null;
create trigger a_fill_school before insert on public.observer_invitations for each row execute function private.tg_fill_school();
drop index public.observer_invitations_one_open;
create unique index observer_invitations_one_open on public.observer_invitations (school_id, email) where accepted_at is null and canceled_at is null;
alter table public.admin_changes add column school_id uuid references public.schools (id) on delete restrict;
alter table public.admin_changes disable trigger user;
update public.admin_changes set school_id = (select s.id from public.schools s);
alter table public.admin_changes enable trigger user;
alter table public.admin_changes alter column school_id set not null;
create trigger a_fill_school before insert on public.admin_changes for each row execute function private.tg_fill_school();
create index admin_changes_school_idx on public.admin_changes (school_id, id desc);
-- A teacher at two schools has a calendar at each.
alter table public.school_calendars add column school_id uuid references public.schools (id) on delete restrict;
update public.school_calendars set school_id = (select s.id from public.schools s);
alter table public.school_calendars alter column school_id set not null,
  drop constraint school_calendars_one_per_year, add constraint school_calendars_one_per_year unique (teacher_id, school_id, school_year);
create trigger a_fill_school before insert on public.school_calendars for each row execute function private.tg_fill_school();

-- The school's own dates have a school; a class's own dates have a class.
alter table public.term_dates add column school_id uuid references public.schools (id) on delete restrict;
alter table public.term_dates disable trigger user;
update public.term_dates set school_id = (select s.id from public.schools s) where course_id is null;
alter table public.term_dates enable trigger user;
drop index public.term_dates_one_per_year;
create unique index term_dates_one_per_year on public.term_dates (school_id, school_year) where course_id is null;
create trigger a_fill_school before insert on public.term_dates for each row when (new.course_id is null) execute function private.tg_fill_school();
alter table public.term_dates add constraint term_dates_whose check ((course_id is null) = (school_id is not null));

-- "Everyone at my school" is the school they shared it at.
alter table public.rubrics add column shared_school_id uuid references public.schools (id) on delete restrict;
update public.rubrics set shared_school_id = (select s.id from public.schools s) where shared = 'school';

-- A school's grading and office rows are there from the start.
create function private.tg_school_made()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.school_grading (school_id, settings) values (new.id, private.default_grading());
  insert into public.school_office (school_id) values (new.id);
  return null;
end;
$$;
create trigger schools_made after insert on public.schools for each row execute function private.tg_school_made();

-- Who joins which school ------------------------------------------------------------

create function private.join_school(p_school_id uuid, p_user_id uuid, p_teacher boolean default false, p_admin boolean default false)
returns void
language sql
set search_path = ''
as $$
  insert into public.school_members as m (school_id, user_id, teacher, admin)
  select p_school_id, p_user_id, p_teacher, p_admin where p_school_id is not null and p_user_id is not null
  on conflict (school_id, user_id) do update set teacher = m.teacher or excluded.teacher, admin = m.admin or excluded.admin
    where (excluded.teacher and not m.teacher) or (excluded.admin and not m.admin);
$$;

-- Becoming a teacher or an admin happens at a school: the invitation's, or the
-- school of whoever did it.
create function private.tg_role_school()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_inv public.teacher_invitations;
begin
  if new.role = 'teacher' then
    select * into v_inv from public.teacher_invitations ti where ti.id = new.invitation_id;
    perform private.join_school(v_inv.school_id, new.user_id, true);
  elsif new.role = 'admin' then
    perform private.join_school(coalesce(
      private.my_school(),
      (select m.school_id from public.school_members m where m.user_id = new.user_id order by m.teacher desc, m.joined_at desc limit 1),
      private.only_school()), new.user_id, false, true);
  end if;
  return null;
end;
$$;
create trigger user_roles_school after insert on public.user_roles for each row execute function private.tg_role_school();

-- A student is at the school of every class they join, and so are their observers.
create function private.tg_enrollment_school()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_school uuid := (select co.school_id from public.classes c join public.courses co on co.id = c.course_id where c.id = new.class_id);
begin
  if private.is_test_student(new.student_id) or private.at_school(new.student_id, v_school) then
    return null;
  end if;
  if not exists (select 1 from public.schools s where s.id = v_school and s.opened_at is not null and s.off_at is null) then
    raise exception 'mastery_lab: this school isn''t open yet, so no student can be added' using errcode = '55000';
  end if;
  perform private.join_school(v_school, new.student_id);
  perform private.join_school(v_school, l.parent_id) from public.parent_links l where l.student_id = new.student_id;
  return null;
end;
$$;
-- Named to run before the observers' trigger, which looks at the school.
create trigger class_enrollments_a_school after insert on public.class_enrollments for each row execute function private.tg_enrollment_school();

create function private.tg_observer_school()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.join_school(m.school_id, new.parent_id) from public.school_members m where m.user_id = new.student_id;
  return null;
end;
$$;
create trigger parent_links_school after insert on public.parent_links for each row execute function private.tg_observer_school();
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''), 'Student'), 80)
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  -- Their school: whose emails end like theirs, or that invited them, or the
  -- only one there is. Otherwise the first class says.
  if coalesce(new.raw_app_meta_data ->> 'test_student', 'false') <> 'true' then
    insert into public.school_members (school_id, user_id)
    select s.id, new.id from public.schools s
     where s.off_at is null
       and (lower(split_part(coalesce(new.email, ''), '@', 2)) = any (s.email_domains)
            or exists (select 1 from public.office_staff o where o.school_id = s.id and o.email = lower(new.email))
            or exists (select 1 from public.teacher_invitations i where i.school_id = s.id and i.email = lower(new.email) and i.accepted_at is null and i.revoked_at is null)
            or exists (select 1 from public.observer_invitations i where i.school_id = s.id and i.email = lower(new.email) and i.accepted_at is null and i.canceled_at is null))
    on conflict do nothing;
    if not found then
      perform private.join_school(private.only_school(), new.id);
    end if;
  end if;
  return new;
end;
$$;

-- 3. The school I'm using -----------------------------------------------------------

-- An admin, here: of the school being used.
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer COST 5000
set search_path = ''
as $$
  select coalesce(private.admin_at((select auth.uid()), private.my_school()), false);
$$;

create or replace function private.require_role(p_role app_role)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not (case when p_role = 'admin' then private.is_admin() else private.user_has_role(v_uid, p_role) end) then
    raise exception 'mastery_lab: % role required', p_role using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function private.require_class_maker()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not private.is_admin() then
    raise exception 'mastery_lab: your school''s admin makes the classes' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- In the office of the school being used (private.is_office says "of any school").
create function private.is_office_here()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.is_admin()
      or exists (select 1 from public.office_staff o where o.school_id = private.my_school() and o.email = private.proven_email((select auth.uid())));
$$;

create or replace function private.require_office()
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not coalesce(private.is_office_here(), false) then
    raise exception 'mastery_lab: school office required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public.am_i_office()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_office_here(), false);
$$;

-- Refuses a class from another school, without saying it exists.
create function private.check_my_course(p_course_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_course_id is not null and private.course_school(p_course_id) is distinct from private.my_school() then
    perform private.deny();
  end if;
end;
$$;

-- 4. Admins see their own school ----------------------------------------------------

create function private.my_school_people()
returns uuid[]
language sql
stable
security definer cost 5000
set search_path = ''
as $$ select case when private.is_admin() then (select coalesce(array_agg(m.user_id), '{}') from public.school_members m where m.school_id = private.my_school()) else '{}'::uuid[] end; $$;

create function private.my_school_courses()
returns uuid[]
language sql
stable
security definer cost 5000
set search_path = ''
as $$ select case when private.is_admin() then (select coalesce(array_agg(co.id), '{}') from public.courses co where co.school_id = private.my_school()) else '{}'::uuid[] end; $$;

alter policy profiles_select on public.profiles using (
  id = (select auth.uid())
  or id = any ((select private.my_school_people())::uuid[])
  or exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
              where e.student_id = profiles.id and c.teacher_id = (select auth.uid()))
  or exists (select 1 from public.classes c where c.teacher_id = profiles.id and private.has_enrollment(c.id)));
alter policy user_roles_select on public.user_roles using (user_id = (select auth.uid()) or user_id = any ((select private.my_school_people())::uuid[]));
alter policy parent_links_select on public.parent_links using (parent_id = (select auth.uid()) or student_id = (select auth.uid()) or (parent_id = any ((select private.my_school_people())::uuid[]) and student_id = any ((select private.my_school_people())::uuid[])));
alter policy sign_in_state_select on public.sign_in_state using (user_id = any ((select private.my_school_people())::uuid[]));
alter policy course_grading_select_admin on public.course_grading using (course_id = any ((select private.my_school_courses())::uuid[]));
alter policy class_moves_select on public.class_moves using (course_id = any ((select private.my_school_courses())::uuid[]));
alter policy classes_given_away_select on public.classes_given_away using (course_id = any ((select private.my_school_courses())::uuid[]));
alter policy term_dates_select_admin on public.term_dates using (case when course_id is null then (select private.is_admin()) and school_id = (select private.my_school()) else course_id = any ((select private.my_school_courses())::uuid[]) end);
alter policy teacher_invitations_select on public.teacher_invitations using ((select private.is_admin()) and school_id = (select private.my_school()));
alter policy school_grading_select_admin on public.school_grading using ((select private.is_admin()) and school_id = (select private.my_school()));
alter policy admin_changes_select on public.admin_changes using ((select private.is_admin()) and school_id = (select private.my_school()));
alter policy school_years_select_admin on public.school_years using ((select private.is_admin()) and school_id = (select private.my_school()));
alter policy planned_classes_select_admin on public.planned_classes using ((select private.is_admin()) and school_id = (select private.my_school()));

create or replace function private.admin_for_person(p_person_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if not private.at_school(p_person_id, private.my_school()) or private.is_test_student(p_person_id) then
    raise exception 'mastery_lab: that person isn''t in STEMwise anymore' using errcode = 'P0002';
  end if;
  perform private.lock_user(p_person_id);
  return v_uid;
end;
$$;

-- What changes an account everywhere needs it to be this school's alone.
create function private.admin_for_account(p_person_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_person(p_person_id);
begin
  if private.active_schools(p_person_id) > 1 then
    raise exception 'mastery_lab: they''re also at another school, so one school can''t change this. Ask STEMwise staff' using errcode = '55000';
  end if;
  return v_uid;
end;
$$;

-- How many schools someone is really at: teaching, an admin, in a class, in
-- the office, or following a student there.
create function private.active_schools(p_person_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
   where m.user_id = p_person_id
     and (m.teacher or m.admin
          or exists (select 1 from public.office_staff o where o.school_id = m.school_id and o.email = private.proven_email(p_person_id))
          or exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id join public.courses co on co.id = c.course_id
                      where e.status = 'active' and co.school_id = m.school_id
                        and (e.student_id = p_person_id or e.student_id in (select l.student_id from public.parent_links l where l.parent_id = p_person_id))));
$$;

create or replace function public.admin_change_email(p_person_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.admin_for_account(p_person_id);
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
  -- An address the office list was waiting for.
  perform private.join_school(o.school_id, p_person_id) from public.office_staff o where o.email = v_email;
  perform private.note_admin_change(p_person_id, 'email', jsonb_build_object('from', v_was, 'to', v_email));
end;
$$;

create or replace function public.admin_rename_person(p_person_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.admin_for_account(p_person_id);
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

create or replace function public.admin_set_sign_in(p_person_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_account(p_person_id);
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

create or replace function public.admin_set_admin(p_person_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.admin_for_person(p_person_id);
  v_school uuid := private.my_school();
  v_n   int;
begin
  if p_on is null then
    raise exception 'mastery_lab: on or off must be true or false' using errcode = '22023';
  end if;
  if p_person_id = v_uid then
    raise exception 'mastery_lab: another admin has to change this for you' using errcode = '22023';
  end if;
  if p_on then
    if not private.teaches_at(p_person_id, v_school) then
      raise exception 'mastery_lab: only a teacher can be an admin' using errcode = '22023';
    end if;
    v_n := case when private.admin_at(p_person_id, v_school) then 0 else 1 end;
    insert into public.user_roles (user_id, role, granted_by) values (p_person_id, 'admin', v_uid) on conflict do nothing;
    perform private.join_school(v_school, p_person_id, false, true);
  else
    update public.school_members m set admin = false where m.user_id = p_person_id and m.school_id = v_school and m.admin;
    get diagnostics v_n = row_count;
    -- Still an admin somewhere else?
    if not exists (select 1 from public.school_members m where m.user_id = p_person_id and m.admin) then
      perform set_config('mastery_lab.admin_role', 'on', true);
      delete from public.user_roles ur where ur.user_id = p_person_id and ur.role = 'admin';
      perform set_config('mastery_lab.admin_role', 'off', true);
    end if;
  end if;
  if v_n > 0 then
    perform private.note_admin_change(p_person_id, case when p_on then 'admin_on' else 'admin_off' end);
  end if;
end;
$$;

create or replace function public.admin_people(p_search text, p_kind text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_school uuid := private.my_school();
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
        join public.school_members sm on sm.user_id = p.id and sm.school_id = v_school
        join auth.users u on u.id = p.id
        -- What they are here: a teacher at another school can be a student at this one.
        cross join lateral (
          select sm.teacher and coalesce(bool_or(ur.role = 'teacher'), false) as teacher, coalesce(bool_or(ur.role = 'parent'), false) as parent,
                 sm.admin and coalesce(bool_or(ur.role = 'admin'), false) as admin
            from public.user_roles ur where ur.user_id = p.id) r
       where not private.is_test_student(p.id)),
    in_classes as materialized (
      select e.student_id as id, jsonb_agg(distinct co.name) as names
        from public.class_enrollments e
        join public.classes c on c.id = e.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_id = v_school
       where e.status = 'active' group by 1),
    teaches as materialized (
      select w.teacher_id as id, jsonb_agg(distinct co.name) as names, count(distinct co.id)::int as classes,
             count(distinct e.student_id) filter (where not private.is_test_student(e.student_id))::int as students
        from private.who_teaches w
        join public.courses co on co.id = w.course_id
        left join public.classes c on c.id = w.class_id and c.archived_at is null
        left join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
       where co.archived_at is null and co.school_id = v_school group by 1),
    follows as materialized (
      select l.parent_id as id, jsonb_agg(p.display_name order by p.display_name) as names
        from public.parent_links l join public.profiles p on p.id = l.student_id
       where private.at_school(l.student_id, v_school) group by 1),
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

create or replace function public.admin_person(p_person_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return (
    select jsonb_build_object(
      'id', p.id, 'name', p.display_name, 'email', lower(u.email), 'confirmed', u.email_confirmed_at is not null, 'since', p.created_at,
      'me', p.id = v_uid,
      'roles', (select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id
                  and case ur.role when 'teacher' then private.teaches_at(p.id, v_school) when 'admin' then private.admin_at(p.id, v_school) else true end),
      -- Changes to the account itself aren't this school's to make.
      'elsewhere', private.active_schools(p.id) > 1,
      'last_here', private.last_here(p.id),
      'off', (select jsonb_build_object('at', s.off_at, 'by', b.display_name)
                from public.sign_in_state s left join public.profiles b on b.id = s.off_by
               where s.user_id = p.id and s.off_at is not null),
      'in_classes', (select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'class', co.name, 'period', coalesce(nullif(btrim(c.section), ''), c.name),
                              'teacher', t.display_name) order by co.name, c.section, c.id), '[]'::jsonb)
                       from public.class_enrollments e
                       join public.classes c on c.id = e.class_id and c.archived_at is null
                       join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_id = v_school
                       join public.profiles t on t.id = private.main_teacher(co.id)
                      where e.student_id = p.id and e.status = 'active'),
      'teaches', (select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'class', co.name,
                           'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                                         from public.classes c where c.course_id = co.id and c.archived_at is null and c.id in (select w.class_id from private.who_teaches w where w.teacher_id = p.id)),
                           'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                                         where c.course_id = co.id and c.archived_at is null and c.id in (select w.class_id from private.who_teaches w where w.teacher_id = p.id) and not private.is_test_student(e.student_id)))
                           order by co.name, co.id), '[]'::jsonb)
                    from public.courses co where co.id in (select w.course_id from private.who_teaches w where w.teacher_id = p.id) and co.archived_at is null and co.school_id = v_school),
      'observers', (select coalesce(jsonb_agg(jsonb_build_object('id', l.parent_id, 'name', o.display_name, 'since', l.created_at) order by o.display_name, o.id), '[]'::jsonb)
                      from public.parent_links l join public.profiles o on o.id = l.parent_id where l.student_id = p.id),
      'follows', (select coalesce(jsonb_agg(jsonb_build_object('id', l.student_id, 'name', o.display_name, 'since', l.created_at) order by o.display_name, o.id), '[]'::jsonb)
                    from public.parent_links l join public.profiles o on o.id = l.student_id where l.parent_id = p.id and private.at_school(l.student_id, v_school)),
      'changes', (select coalesce(jsonb_agg(x.v order by x.at desc), '[]'::jsonb) from (
                    select a.at, jsonb_build_object('at', a.at, 'by', b.display_name, 'kind', a.kind, 'detail', a.detail) as v
                      from public.admin_changes a left join public.profiles b on b.id = a.actor_id where a.person_id = p.id and a.school_id = v_school
                    union all
                    select ti.created_at, jsonb_build_object('at', ti.created_at, 'by', b.display_name, 'kind', 'invited', 'detail', '{}'::jsonb)
                      from public.teacher_invitations ti left join public.profiles b on b.id = ti.created_by where ti.accepted_by = p.id and ti.school_id = v_school
                    order by 1 desc limit 50) x))
      from public.profiles p join auth.users u on u.id = p.id
     where p.id = p_person_id and private.at_school(p.id, v_school) and not private.is_test_student(p.id));
end;
$$;

create or replace function public.admin_teachers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'classes', coalesce(x.classes, 0), 'students', coalesce(x.students, 0))
                              order by lower(regexp_replace(p.display_name, '^.*\s', '')), lower(p.display_name), p.id), '[]'::jsonb)
      from public.profiles p
      join public.school_members r on r.user_id = p.id and r.school_id = v_school and r.teacher
      left join (select private.main_teacher(co.id) as id, count(distinct co.id) as classes,
                        count(distinct e.student_id) filter (where not private.is_test_student(e.student_id)) as students
                   from public.courses co
                   left join public.classes c on c.course_id = co.id and c.archived_at is null
                   left join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                  where co.archived_at is null and co.school_id = v_school and co.school_year = private.current_school_year() group by 1) x on x.id = p.id
     where not exists (select 1 from public.sign_in_state s where s.user_id = p.id and s.off_at is not null));
end;
$$;

create or replace function public.remove_parent_link(p_parent_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if not private.at_school(p_student_id, private.my_school()) then
    perform private.deny();
  end if;
  perform private.lock_user(p_parent_id);
  delete from public.parent_links l where l.parent_id = p_parent_id and l.student_id = p_student_id;
  if not found then
    raise exception 'mastery_lab: that family link is already gone' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function private.tg_teacher_invitations_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.school_id := coalesce(new.school_id, private.my_school(), private.only_school());
  if not private.admin_at(new.created_by, new.school_id) then
    raise exception 'mastery_lab: only admins create teacher invitations' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.create_teacher_invite(p_email text, p_expires_in interval DEFAULT '14 days'::interval)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_email text := lower(btrim(p_email));
  v_code  text;
begin
  if v_email is null or v_email = '' then
    raise exception 'mastery_lab: email is required' using errcode = '22023';
  end if;
  if p_expires_in is null or p_expires_in <= interval '0' then
    raise exception 'mastery_lab: expires_in must be positive' using errcode = '22023';
  end if;

  -- L8: lock and revoke any open invitation for this email.
  perform 1 from public.teacher_invitations ti
   where ti.school_id = v_school and ti.email = v_email and ti.accepted_at is null and ti.revoked_at is null
   order by ti.id
   for no key update;
  update public.teacher_invitations ti
     set revoked_at = now()
   where ti.school_id = v_school and ti.email = v_email and ti.accepted_at is null and ti.revoked_at is null;

  v_code := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.teacher_invitations (school_id, email, code_hash, created_by, expires_at)
  values (v_school, v_email, private.hash_code(v_code), v_uid, now() + p_expires_in);
  return v_code;
end;
$$;

create or replace function public.revoke_teacher_invite(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform 1 from public.teacher_invitations ti where ti.id = p_invitation_id and ti.school_id = private.my_school() for no key update;
  update public.teacher_invitations ti
     set revoked_at = now()
   where ti.id = p_invitation_id and ti.school_id = private.my_school() and ti.accepted_at is null and ti.revoked_at is null;
  if not found then
    raise exception 'mastery_lab: invitation not found or no longer open' using errcode = 'P0002';
  end if;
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

  if private.teaches_at(v_uid, v_inv.school_id) then
    raise exception 'mastery_lab: already a teacher' using errcode = '22023';
  end if;

  update public.teacher_invitations ti
     set accepted_at = now(), accepted_by = v_uid
   where ti.id = v_inv.id;
  insert into public.user_roles (user_id, role, granted_by, invitation_id)
  values (v_uid, 'teacher', v_inv.created_by, v_inv.id)
  on conflict do nothing;                                            -- a teacher at another school already
  perform private.join_school(v_inv.school_id, v_uid, true);
  if v_inv.as_admin then
    insert into public.user_roles (user_id, role, granted_by) values (v_uid, 'admin', v_inv.created_by) on conflict do nothing;
    perform private.join_school(v_inv.school_id, v_uid, true, true);
  end if;
  -- They came for this school, so it's the one that opens.
  perform private.use_school(v_uid, v_inv.school_id);
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', true);
  return jsonb_build_object('status', 'redeemed');
end;
$$;

create function private.use_school(p_user_id uuid, p_school_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.school_members m set chosen = false where m.user_id = p_user_id and m.chosen and m.school_id <> p_school_id;
  update public.school_members m set chosen = true where m.user_id = p_user_id and m.school_id = p_school_id and not m.chosen;
end;
$$;

-- 5. Classes and years --------------------------------------------------------------

create or replace function public.admin_classes(p_school_year text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_teacher_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year  text := private.require_school_year(coalesce(p_school_year, private.current_school_year()));
  v_words text[] := regexp_split_to_array(nullif(lower(btrim(left(coalesce(p_search, ''), 200))), ''), '\s+');
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'mastery_lab: ask for 1 to 500 rows' using errcode = '22023';
  end if;
  return (
    with mine as materialized (
      select co.id, co.name, co.runs, co.quarters, co.closed_at, p.id as teacher_id, p.display_name as teacher,
             exists (select 1 from public.sign_in_state s where s.user_id = p.id and s.off_at is not null) as teacher_off
        from public.courses co join public.profiles p on p.id = private.main_teacher(co.id)
       where co.school_id = v_school and co.school_year = v_year and co.archived_at is null),
    found as materialized (
      select m.* from mine m
       where (p_teacher_id is null or m.teacher_id = p_teacher_id)
         and (v_words is null or not exists (select 1 from unnest(v_words) w where strpos(lower(m.name || ' ' || m.teacher), w) = 0))),
    page as materialized (select f.id from found f order by lower(f.name), lower(f.teacher), f.id limit p_limit),
    -- The page, and every class whose teacher can't sign in (for its banner).
    shown as materialized (
      select g.*, exists (select 1 from page p where p.id = g.id) as listed, jsonb_build_object(
          'id', g.id, 'name', g.name, 'runs', g.runs, 'quarters', to_jsonb(g.quarters), 'closed', g.closed_at is not null, 'teacher_id', g.teacher_id, 'teacher', g.teacher, 'teacher_off', g.teacher_off,
          'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                        from public.classes c where c.course_id = g.id and c.archived_at is null),
          'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                        where c.course_id = g.id and c.archived_at is null and not private.is_test_student(e.student_id)),
          'last_used', (select greatest(
                          (select max(a.started_at) from public.practice_attempts a where a.class_id in (select c.id from public.classes c where c.course_id = g.id)),
                          (select max(a.started_at) from public.assessment_attempts a where a.class_id in (select c.id from public.classes c where c.course_id = g.id)),
                          (select max(v.handed_in_at) from public.hand_in_versions v where v.class_id in (select c.id from public.classes c where c.course_id = g.id)))),
          'test', private.test_going_on(g.id)) as row
        from mine g where g.teacher_off or g.id in (select p.id from page p))
    select jsonb_build_object(
      'year', v_year,
      'total', (select count(*) from found),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.teacher_id, 'name', x.teacher)
                                             order by lower(regexp_replace(x.teacher, '^.*\s', '')), lower(x.teacher), x.teacher_id), '[]'::jsonb)
                     from (select distinct m.teacher_id, m.teacher from mine m) x),
      'need_teacher', (select coalesce(jsonb_agg(w.row order by lower(w.name), lower(w.teacher), w.id), '[]'::jsonb) from shown w where w.teacher_off),
      'classes', (select coalesce(jsonb_agg(w.row order by lower(w.name), lower(w.teacher), w.id), '[]'::jsonb) from shown w where w.listed)));
end;
$$;

create or replace function public.admin_class_meets(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_terms public.term_dates := private.terms_of(p_course_id);
begin
  if p_course_id is null then
    perform private.deny();
  end if;
  perform private.check_my_course(p_course_id);
  return jsonb_build_object(
    'dates', private.terms_json(v_terms, null),
    'uses_quarters', private.semester_rules_of(p_course_id) ->> 'terms' = 'quarters',
    'due', case when v_terms.id is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(distinct jsonb_build_object('item', d.activity_id, 'term', d.term, 'part', private.part_on(d.at, d.term, v_terms))), '[]'::jsonb)
        from (select i.activity_id, coalesce(x.due, x.opens) as at, private.term_on(coalesce(x.due, x.opens), v_terms) as term
                from private.item_terms(p_course_id, v_terms) i
                join lateral (
                  select s.due_at as due, s.opens_at as opens from public.assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.lab_assignments s where s.id = i.item_id
                  union all select s.closes_at, s.opens_at from public.assessment_assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.video_assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.hand_in_assignments s where s.id = i.item_id) x on true) d) end);
end;
$$;

create or replace function public.admin_set_meets(p_course_id uuid, p_runs text, p_quarters integer[] DEFAULT NULL::integer[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v       public.courses;
  v_meets record;
begin
  select * into v from public.courses co where co.id = p_course_id and co.school_id = private.my_school() for no key update;
  if v.id is null then
    perform private.deny();
  end if;
  select * into v_meets from private.meets_of(p_runs, p_quarters);
  if (v.runs, v.quarters) is not distinct from (v_meets.runs, v_meets.quarters) then
    return;
  end if;
  perform private.dates_can_change(array[p_course_id]);
  update public.courses co set runs = v_meets.runs, quarters = v_meets.quarters where co.id = p_course_id;
end;
$$;

create or replace function public.admin_planned_classes(p_school_year text DEFAULT NULL::text, p_checking boolean DEFAULT false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', pc.id, 'name', pc.name, 'subject', pc.subject, 'school_year', pc.school_year, 'periods', to_jsonb(pc.periods),
                   'runs', pc.runs, 'quarters', to_jsonb(pc.quarters), 'teacher_id', pc.teacher_id) order by pc.position, pc.name, pc.id), '[]'::jsonb)
            from public.planned_classes pc where pc.school_id = private.my_school() and pc.school_year = v_year and pc.checking = p_checking);
end;
$$;

create or replace function public.admin_drop_planned_class(p_planned_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  delete from public.planned_classes pc where pc.id = p_planned_class_id and pc.school_id = private.my_school();
end;
$$;

create or replace function public.admin_give_planned_class(p_planned_class_id uuid, p_teacher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v     public.planned_classes;
begin
  delete from public.planned_classes pc where pc.id = p_planned_class_id and pc.school_id = private.my_school() and not pc.checking returning * into v;
  if v.id is null then
    raise exception 'mastery_lab: that class already has a teacher; reload the page' using errcode = '55000';
  end if;
  perform private.year_is_open(v.school_year);
  return private.make_class(p_teacher_id, v.name, v.subject, v.school_year, v.periods, v.runs, v.quarters);
end;
$$;

create or replace function public.admin_make_classes(p_school_year text, p_classes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('admin');
  v_school  uuid := private.my_school();
  v_year    text := private.require_school_year(p_school_year);
  v_row     jsonb;
  v_n       integer := 0;
  v_made    uuid[] := '{}';
  v_waiting integer := 0;
  v_meets   record;
  v_labels  text[];
begin
  perform private.year_is_open(v_year);
  if v_year < private.current_school_year() then
    raise exception 'mastery_lab: that school year is over' using errcode = '55000';
  end if;
  if jsonb_typeof(p_classes) is distinct from 'array' or jsonb_array_length(p_classes) not between 1 and 500 then
    raise exception 'mastery_lab: add 1 to 500 classes' using errcode = '22023';
  end if;
  for v_row in select c.v from jsonb_array_elements(p_classes) with ordinality c(v, i) order by c.i loop
    v_n := v_n + 1;
    if char_length(btrim(coalesce(v_row ->> 'name', ''))) not between 1 and 120 then
      raise exception 'mastery_lab: line %: give the class a name', v_n using errcode = '22023';
    end if;
    begin
      select * into v_meets from private.meets_of(coalesce(v_row ->> 'runs', 'year'),
        array(select q::integer from jsonb_array_elements_text(nullif(v_row -> 'quarters', 'null'::jsonb)) q));
      v_labels := private.clean_periods(array(select l from jsonb_array_elements_text(nullif(v_row -> 'periods', 'null'::jsonb)) l));
      if v_row ->> 'teacher_id' is null then
        insert into public.planned_classes (school_id, school_year, name, subject, periods, runs, quarters, position)
        values (v_school, v_year, btrim(v_row ->> 'name'), coalesce(nullif(v_row ->> 'subject', ''), 'other'), v_labels, v_meets.runs, v_meets.quarters, v_n);
        v_waiting := v_waiting + 1;
      else
        v_made := v_made || private.make_class((v_row ->> 'teacher_id')::uuid, v_row ->> 'name', coalesce(nullif(v_row ->> 'subject', ''), 'other'), v_year,
                                               v_labels, v_meets.runs, v_meets.quarters);
      end if;
    exception when sqlstate '22023' then
      raise exception '%', replace(sqlerrm, 'mastery_lab: ', format('mastery_lab: line %s: ', v_n)) using errcode = '22023';
    end;
  end loop;
  -- The list that was being checked is now real.
  delete from public.planned_classes pc where pc.school_id = v_school and pc.school_year = v_year and pc.checking;
  return jsonb_build_object('made', (select count(distinct m) from unnest(v_made) m), 'waiting', v_waiting);
end;
$$;

create or replace function public.admin_start_list(p_school_year text, p_from_year text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_n    integer;
begin
  perform private.year_is_open(v_year);
  if p_from_year is null or p_from_year >= v_year then
    raise exception 'mastery_lab: choose an earlier school year to start from' using errcode = '22023';
  end if;
  delete from public.planned_classes pc where pc.school_id = v_school and pc.school_year = v_year and pc.checking;
  insert into public.planned_classes (school_id, school_year, name, subject, periods, runs, quarters, teacher_id, checking, position)
  select v_school, v_year, co.name, co.subject, c.labels, co.runs, co.quarters, p.id, true,
         row_number() over (order by p.display_name, co.name, co.created_at, co.id)
    from public.courses co
    join public.profiles p on p.id = private.main_teacher(co.id)
    cross join lateral (select (array_agg(coalesce(nullif(btrim(k.section), ''), k.name) order by k.section, k.id))[1:20] as labels
                          from public.classes k where k.course_id = co.id and k.archived_at is null) c
   where co.school_id = v_school and co.school_year = p_from_year and co.archived_at is null and c.labels is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function private.make_class(p_teacher_id uuid, p_name text, p_subject text, p_school_year text, p_labels text[], p_runs text DEFAULT 'year'::text, p_quarters smallint[] DEFAULT NULL::smallint[])
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_labels text[] := private.clean_periods(p_labels);
  v_course public.courses;
  v_label  text;
  v_class  uuid;
  v_school uuid := private.require_my_school();
begin
  if not private.teaches_at(p_teacher_id, v_school) then
    raise exception 'mastery_lab: choose a teacher' using errcode = '22023';
  end if;
  select * into v_course from public.courses co
   where co.school_id = v_school and co.teacher_id = p_teacher_id and not exists (select 1 from public.classes_given_away g where g.course_id = co.id) and co.school_year = p_school_year and co.archived_at is null and co.closed_at is null
     and private.course_name_key(co.name) = private.course_name_key(p_name)
   order by co.created_at, co.id limit 1 for no key update;
  if v_course.id is null then
    insert into public.courses (school_id, teacher_id, name, subject, school_year, runs, quarters)
    values (v_school, p_teacher_id, btrim(p_name), coalesce(nullif(btrim(p_subject), ''), 'chemistry'), p_school_year, p_runs, p_quarters)
    returning * into v_course;
  end if;
  foreach v_label in array v_labels loop
    if exists (select 1 from public.classes c where c.course_id = v_course.id and lower(btrim(coalesce(c.section, ''))) = lower(v_label)) then
      raise exception 'mastery_lab: % already has a period called "%"', v_course.name, v_label using errcode = '22023';
    end if;
    insert into public.classes (teacher_id, name, section, school_year, course_id)
    values (p_teacher_id, v_course.name, v_label, p_school_year, v_course.id)
    returning id into v_class;
    insert into public.class_join_codes (class_id, code) values (v_class, private.generate_join_code());
  end loop;
  return v_course.id;
end;
$$;

create or replace function public.create_class(p_name text, p_section text, p_school_year text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_class_maker();
  v_year   text := coalesce(private.normalize_school_year(p_school_year), private.current_school_year());
  v_course uuid;
  v_name   text;
  v_id     uuid;
begin
  select co.id, co.name into v_course, v_name
    from public.courses co
   where co.teacher_id = v_uid and co.school_id = private.my_school()
     and private.course_name_key(co.name) = private.course_name_key(p_name)
     and co.school_year = v_year
   order by co.created_at, co.id
   limit 1
   for no key update;
  if v_course is null then
    insert into public.courses (school_id, teacher_id, name, school_year)
    values (private.my_school(), v_uid, btrim(p_name), v_year)
    returning id, name into v_course, v_name;
  end if;
  insert into public.classes (teacher_id, name, section, school_year, course_id)
  values (v_uid, v_name, nullif(btrim(p_section), ''), v_year, v_course)
  returning id into v_id;
  insert into public.class_join_codes (class_id, code) values (v_id, private.generate_join_code());
  return v_id;
end;
$$;

create or replace function public.create_course(p_name text, p_subject text, p_school_year text, p_period_labels text[], p_late_policy jsonb DEFAULT NULL::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_class_maker();
  v_year   text := private.require_school_year(p_school_year);
  v_labels text[];
  v_label  text;
  v_course uuid;
  v_class  uuid;
  v_policy jsonb := case when p_late_policy is not null then private.clean_late_policy(p_late_policy) end;
begin
  select coalesce(array_agg(l order by o), '{}') into v_labels
    from (select btrim(x) as l, o from unnest(p_period_labels) with ordinality u(x, o)) s
   where l <> '';
  if cardinality(v_labels) not between 1 and 20 then
    raise exception 'mastery_lab: a class needs 1 to 20 periods' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_labels) l where char_length(l) > 60) then
    raise exception 'mastery_lab: a period name can be up to 60 characters' using errcode = '22023';
  end if;
  if (select count(distinct lower(l)) from unnest(v_labels) l) <> cardinality(v_labels) then
    raise exception 'mastery_lab: each period needs a different name' using errcode = '22023';
  end if;

  insert into public.courses (school_id, teacher_id, name, subject, school_year)
  values (private.my_school(), v_uid, btrim(p_name), coalesce(nullif(btrim(p_subject), ''), 'chemistry'), v_year)
  returning id into v_course;

  foreach v_label in array v_labels loop
    insert into public.classes (teacher_id, name, section, school_year, course_id)
    values (v_uid, btrim(p_name), v_label, v_year, v_course)
    returning id into v_class;
    insert into public.class_join_codes (class_id, code) values (v_class, private.generate_join_code());
  end loop;

  -- A new class has no grades to change, so its policy starts applied.
  if private.late_policy_effective(v_policy) is not null then
    insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent,
                                           late_interval, lowest_percent, applied_at, applied_by)
    values (v_course, v_uid, (v_policy ->> 'missing_on')::boolean, (v_policy ->> 'missing_percent')::numeric,
            (v_policy ->> 'late_on')::boolean, (v_policy ->> 'late_percent')::numeric,
            v_policy ->> 'late_interval', (v_policy ->> 'lowest_percent')::numeric, now(), v_uid);
    insert into public.course_late_policy_applies (course_id, teacher_id, before, after, grades_changed)
    values (v_course, v_uid, null, v_policy, 0);
  end if;
  return v_course;
end;
$$;

create or replace function private.keep_copy(p_course_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id   uuid;
  v_copy uuid;
begin
  if not exists (select 1 from public.units u where u.course_id = p_course_id) and not exists (select 1 from public.activities a where a.course_id = p_course_id)
     and not exists (select 1 from public.learning_objectives lo where lo.course_id = p_course_id) then
    return null;
  end if;
  insert into public.courses (school_id, teacher_id, name, subject, school_year, runs, quarters)
  select co.school_id, co.teacher_id, left(co.name, 113) || ' (copy)', co.subject, co.school_year, co.runs, co.quarters from public.courses co where co.id = p_course_id
  returning id into v_id;
  v_copy := (private.copy_course(p_course_id, v_id, null, false) ->> 'copy_id')::uuid;
  update public.courses co set archived_at = now() where co.id = v_id;
  return v_copy;
end;
$$;

create or replace function public.update_course(p_course_id uuid, p_name text, p_subject text, p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('all', jsonb_build_array(p_course_id));
  v_year text := private.require_school_year(p_school_year);
begin
  perform 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid for no key update;
  if not found then
    perform private.deny();
  end if;
  if not coalesce(private.admin_at((select auth.uid()), private.course_school(p_course_id)), false)
     and exists (select 1 from public.courses co where co.id = p_course_id and co.school_year <> v_year) then
    raise exception 'mastery_lab: your school''s admin chooses a class''s school year' using errcode = '42501';
  end if;
  update public.courses co
     set name = btrim(p_name),
         subject = coalesce(nullif(btrim(p_subject), ''), co.subject),
         school_year = v_year
   where co.id = p_course_id;
  update public.classes c
     set name = btrim(p_name),
         school_year = v_year
   where c.course_id = p_course_id;
end;
$$;

create or replace function public.admin_move_classes(p_course_ids uuid[], p_teacher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_batch  uuid := gen_random_uuid();
  v_course record;
  v_from   uuid;
begin
  -- A closed class can change hands: whoever has it can still show it to people.
  perform private.allow_closing();
  if p_course_ids is null or cardinality(p_course_ids) not between 1 and 200 then
    raise exception 'mastery_lab: choose at least one class' using errcode = '22023';
  end if;
  if p_teacher_id is null or not private.teaches_at(p_teacher_id, v_school) then
    raise exception 'mastery_lab: choose a teacher at your school' using errcode = '22023';
  end if;
  if exists (select 1 from public.sign_in_state s where s.user_id = p_teacher_id and s.off_at is not null) then
    raise exception 'mastery_lab: that teacher''s sign-in is off, so turn it back on first' using errcode = '22023';
  end if;
  if (select count(distinct co.id) from public.courses co where co.id = any (p_course_ids) and co.school_id = v_school) <> (select count(distinct x) from unnest(p_course_ids) x) then
    perform private.deny();
  end if;
  for v_course in select co.id, co.name from public.courses co where co.id = any (p_course_ids) order by co.id for no key update loop
    v_from := private.main_teacher(v_course.id);
    if v_from = p_teacher_id then
      raise exception 'mastery_lab: that teacher already has %', v_course.name using errcode = '22023';
    end if;
    if private.test_going_on(v_course.id) is not null then
      raise exception 'mastery_lab: a period of % is taking a test right now, so try again after it ends', v_course.name using errcode = '55000';
    end if;
    perform private.set_main_teacher(v_course.id, p_teacher_id, v_uid);
    insert into public.class_moves (batch_id, course_id, from_id, to_id, moved_by) values (v_batch, v_course.id, v_from, p_teacher_id, v_uid);
  end loop;
  return v_batch;
end;
$$;

create or replace function public.admin_undo_move(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_move record;
  v_copy uuid;
begin
  perform private.allow_closing();
  perform 1 from public.courses co where co.id in (select m.course_id from public.class_moves m where m.batch_id = p_batch_id) order by co.id for no key update;
  if exists (select 1 from public.class_moves m where m.batch_id = p_batch_id and private.course_school(m.course_id) is distinct from private.my_school()) then
    perform private.deny();
  end if;
  if not exists (select 1 from public.class_moves m where m.batch_id = p_batch_id and m.undone_at is null) then
    raise exception 'mastery_lab: that move was already undone' using errcode = '22023';
  end if;
  for v_move in select m.* from public.class_moves m where m.batch_id = p_batch_id and m.undone_at is null order by m.course_id loop
    if v_move.from_id is null or not private.teaches_at(v_move.from_id, private.course_school(v_move.course_id)) or private.main_teacher(v_move.course_id) is distinct from v_move.to_id
       or exists (select 1 from public.class_moves m where m.course_id = v_move.course_id and m.id > v_move.id) then
      raise exception 'mastery_lab: that class has a different teacher since then, so move it again instead' using errcode = '22023';
    end if;
    if private.test_going_on(v_move.course_id) is not null then
      raise exception 'mastery_lab: a period is taking a test right now, so try again after it ends' using errcode = '55000';
    end if;
    v_copy := (select g.copy_id from public.classes_given_away g where g.course_id = v_move.course_id);
    perform private.set_main_teacher(v_move.course_id, v_move.from_id, v_uid);
    if v_copy is not null and v_move.from_id = (select co.teacher_id from public.courses co where co.id = v_move.course_id) then
      perform private.drop_kept_copy(v_copy);
    end if;
    update public.class_moves m set undone_at = now() where m.id = v_move.id;
  end loop;
end;
$$;

create or replace function public.admin_year_classes(p_school_year text DEFAULT NULL::text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', co.id, 'name', co.name, 'teacher_id', p.id, 'teacher', p.display_name, 'runs', co.runs, 'quarters', to_jsonb(co.quarters),
                   'closed', co.closed_at is not null,
                   'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.section, c.id), '[]'::jsonb)
                                 from public.classes c where c.course_id = co.id and c.archived_at is null),
                   'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                                 where c.course_id = co.id and c.archived_at is null and not private.is_test_student(e.student_id)))
                   order by co.name, p.display_name, co.id), '[]'::jsonb)
            from public.courses co join public.profiles p on p.id = private.main_teacher(co.id)
           where co.school_id = private.my_school() and co.school_year = v_year and co.archived_at is null);
end;
$$;

create or replace function public.admin_years()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return jsonb_build_object('current', private.current_school_year(), 'years', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'school_year', n.y,
             'classes', (select count(*) from public.courses co where co.school_id = v_school and co.school_year = n.y and co.archived_at is null),
             'teachers', (select count(distinct private.main_teacher(co.id)) from public.courses co where co.school_id = v_school and co.school_year = n.y and co.archived_at is null),
             'students', (select count(distinct e.student_id) from public.courses co join public.classes c on c.course_id = co.id
                            join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                           where co.school_id = v_school and co.school_year = n.y and co.archived_at is null and not private.is_test_student(e.student_id)),
             'closed_at', y.closed_at,
             'closed_by', (select p.display_name from public.profiles p where p.id = y.closed_by),
             'reopened', y.closed_at is not null and exists (select 1 from public.courses co where co.school_id = v_school and co.school_year = n.y and co.archived_at is null and co.closed_at is null),
             'terms', coalesce(y.terms, (select private.default_semester_rules() || sg.semesters from public.school_grading sg where sg.school_id = v_school) ->> 'terms'),
             'dates', (select private.terms_json(t, null) from public.term_dates t where t.course_id is null and t.school_id = v_school and t.school_year = n.y),
             'left', case when y.closed_at is null then private.year_left(n.y) end)
             order by n.y desc), '[]'::jsonb)
      from (select co.school_year as y from public.courses co where co.school_id = v_school
            union select t.school_year from public.term_dates t where t.course_id is null and t.school_id = v_school
            union select s.school_year from public.school_years s where s.school_id = v_school
            union select private.current_school_year()) n
      left join public.school_years y on y.school_id = v_school and y.school_year = n.y));
end;
$$;

create or replace function private.year_left(p_school_year text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'name', co.name, 'teacher', p.display_name, 'term', n.t,
                                               'ended', private.term_ended(d.t, n.t), 'ready', k.ready_at is not null)
                            order by n.t, co.name, co.id), '[]'::jsonb)
    from public.courses co
    join public.profiles p on p.id = private.main_teacher(co.id)
    cross join lateral (select private.terms_of(co.id) as t) d
    cross join lateral private.class_terms(co.id, d.t) n(t)
    left join public.semester_closings k on k.course_id = co.id and k.term = n.t
   where co.school_id = (select private.my_school()) and co.school_year = p_school_year and co.archived_at is null and co.closed_at is null and k.closed_at is null;
$$;

create or replace function private.year_is_open(p_school_year text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.school_years y where y.school_id = private.my_school() and y.school_year = p_school_year and y.closed_at is not null) then
    raise exception 'mastery_lab: that school year is closed' using errcode = '55000';
  end if;
end;
$$;

create or replace function private.courses_on_dates(p_course_id uuid, p_school_year text)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select case when p_course_id is not null then array[p_course_id] else
    (select coalesce(array_agg(co.id), '{}') from public.courses co
      where co.school_id = (select private.my_school()) and co.school_year = p_school_year
        and not exists (select 1 from public.term_dates t where t.course_id = co.id)) end;
$$;

create or replace function public.close_school_year(p_school_year text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year   text := private.require_school_year(p_school_year);
  v_course uuid;
  v_n      integer := 0;
begin
  if v_year > private.current_school_year() then
    raise exception 'mastery_lab: that school year hasn''t started' using errcode = '55000';
  end if;
  insert into public.school_years (school_id, school_year) values (v_school, v_year) on conflict (school_id, school_year) do nothing;
  perform 1 from public.school_years y where y.school_id = v_school and y.school_year = v_year for update;
  if private.year_left(v_year) <> '[]'::jsonb then
    raise exception 'mastery_lab: close every semester first' using errcode = '55000';
  end if;
  perform private.allow_closing();
  for v_course in select co.id from public.courses co where co.school_id = v_school and co.school_year = v_year and co.archived_at is null and co.closed_at is null order by co.id loop
    perform private.close_course(v_course);
    v_n := v_n + 1;
  end loop;
  update public.school_years y set closed_at = coalesce(y.closed_at, now()), closed_by = v_uid where y.school_id = v_school and y.school_year = v_year;
  return v_n;
end;
$$;

create or replace function public.reopen_school_year(p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_course uuid;
begin
  update public.school_years y set closed_at = null, closed_by = null where y.school_id = v_school and y.school_year = p_school_year and y.closed_at is not null;
  if not found then
    raise exception 'mastery_lab: that school year is already open' using errcode = '55000';
  end if;
  perform private.allow_closing();
  for v_course in select co.id from public.courses co where co.school_id = v_school and co.school_year = p_school_year and co.closed_at is not null order by co.id loop
    perform private.reopen_course(v_course);
  end loop;
end;
$$;

create or replace function public.reopen_closed_class(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform 1 from public.courses co where co.id = p_course_id and co.school_id = private.my_school() and co.closed_at is not null for update;
  if not found then
    raise exception 'mastery_lab: that class is already open' using errcode = '55000';
  end if;
  perform private.allow_closing();
  perform private.reopen_course(p_course_id);
end;
$$;

create or replace function public.admin_closing(p_school_year text DEFAULT NULL::text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
begin
  return jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(x.v order by x.term, x.name, x.id), '[]'::jsonb) from (
                  select n.t as term, co.name, co.id, jsonb_build_object(
                           'course_id', co.id, 'name', co.name, 'teacher', p.display_name, 'term', n.t,
                           'ready_at', k.ready_at, 'closed_at', k.closed_at)
                         || case when k.ready_at is null then private.term_left(co.id, d.t, n.t) else '{}'::jsonb end as v
                    from public.courses co
                    join public.profiles p on p.id = private.main_teacher(co.id)
                    cross join lateral (select private.terms_of(co.id) as t) d
                    cross join lateral private.class_terms(co.id, d.t) n(t)
                    left join public.semester_closings k on k.course_id = co.id and k.term = n.t
                   where co.school_id = v_school and co.school_year = v_year and co.archived_at is null and (d.t).id is not null
                     and private.term_ended(d.t, n.t)) x),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', r.id, 'class', co.name, 'teacher', t.display_name, 'student', p.display_name, 'term', r.term,
                          'percent', r.percent, 'letter', r.letter, 'old_percent', g.percent, 'old_letter', g.letter, 'reason', r.detail ->> 'reason') order by r.created_at), '[]'::jsonb)
                   from public.semester_grade_requests r
                   join public.courses co on co.id = r.course_id
                   join public.profiles t on t.id = private.main_teacher(co.id)
                   join public.profiles p on p.id = r.student_id
                   left join public.semester_grades g on g.course_id = r.course_id and g.term = r.term and g.student_id = r.student_id and g.replaced_at is null
                  where r.decided_at is null and co.school_id = v_school and co.school_year = v_year and private.is_closed(r.course_id, r.term)));
end;
$$;

create or replace function public.admin_remind_teachers(p_term integer, p_school_year text DEFAULT NULL::text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_n    integer;
begin
  insert into public.semester_closings as k (course_id, term, reminded_at)
  select co.id, p_term, now()
    from public.courses co
    cross join lateral (select private.terms_of(co.id) as t) d
   where co.school_id = private.my_school() and co.school_year = v_year and co.archived_at is null and co.closed_at is null
     and (d.t).id is not null and private.term_ended(d.t, p_term)
     and p_term in (select n.t from private.class_terms(co.id, d.t) n(t))
     and not exists (select 1 from public.semester_closings r where r.course_id = co.id and r.term = p_term and r.ready_at is not null)
  on conflict (course_id, term) do update set reminded_at = now();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.close_semester(p_course_id uuid, p_term integer, p_school_year text DEFAULT NULL::text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year   text := coalesce((select co.school_year from public.courses co where co.id = p_course_id), private.require_school_year(p_school_year));
  v_course uuid;
  v_n      integer := 0;
begin
  perform private.check_my_course(p_course_id);
  for v_course in
    select k.course_id from public.semester_closings k join public.courses co on co.id = k.course_id
     where k.term = p_term and k.ready_at is not null and k.closed_at is null
       and co.school_id = v_school and co.school_year = v_year and co.closed_at is null and (p_course_id is null or k.course_id = p_course_id)
     order by k.course_id for update of k
  loop
    insert into public.semester_items (course_id, item_id, term, part)
    select v_course, it.item_id, p_term, it.part from private.item_terms(v_course, private.terms_of(v_course)) it where p_term in (it.term, it.part)
    on conflict (course_id, item_id, term) do nothing;
    update public.semester_closings k set closed_at = now(), closed_by = v_uid where k.course_id = v_course and k.term = p_term;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'mastery_lab: the teacher has not said their grades are ready' using errcode = '55000';
  end if;
  return v_n;
end;
$$;

create or replace function public.reopen_semester(p_course_id uuid, p_term integer, p_school_year text DEFAULT NULL::text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('admin');
  v_school  uuid := private.my_school();
  v_year    text := coalesce((select co.school_year from public.courses co where co.id = p_course_id), private.require_school_year(p_school_year));
  v_courses uuid[];
begin
  perform private.check_my_course(p_course_id);
  if exists (select 1 from public.courses co where co.school_id = v_school and co.school_year = v_year and co.closed_at is not null and (p_course_id is null or co.id = p_course_id)) then
    raise exception 'mastery_lab: reopen the school year first, then its semesters' using errcode = '55000';
  end if;
  select coalesce(array_agg(k.course_id), '{}') into v_courses
    from public.semester_closings k join public.courses co on co.id = k.course_id
   where k.term = p_term and k.closed_at is not null
     and co.school_id = v_school and co.school_year = v_year and (p_course_id is null or k.course_id = p_course_id);
  delete from public.semester_items i where i.course_id = any (v_courses) and i.term = p_term;
  delete from public.semester_grade_requests r where r.course_id = any (v_courses) and r.term = p_term and r.decided_at is null;
  -- closed_by stays, so the grades it had are kept when new ones are saved.
  update public.semester_closings k set closed_at = null, ready_at = null where k.course_id = any (v_courses) and k.term = p_term;
  return cardinality(v_courses);
end;
$$;

create or replace function public.decide_semester_update(p_request_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_req public.semester_grade_requests;
begin
  if p_approve is null then
    perform private.deny();
  end if;
  update public.semester_grade_requests r set decided_at = now(), approved = p_approve
   where r.id = p_request_id and private.course_school(r.course_id) = private.my_school() and r.decided_at is null and private.is_closed(r.course_id, r.term)
  returning * into v_req;
  if v_req.id is null then
    raise exception 'mastery_lab: the request has changed; reload the page' using errcode = '55000';
  end if;
  if p_approve then
    update public.semester_grades g set replaced_at = now()
     where g.course_id = v_req.course_id and g.term = v_req.term and g.student_id = v_req.student_id and g.replaced_at is null;
    insert into public.semester_grades (course_id, term, student_id, percent, letter, detail, hidden)
    values (v_req.course_id, v_req.term, v_req.student_id, v_req.percent, v_req.letter, v_req.detail, v_req.hidden);
  end if;
end;
$$;

-- 6. Grading and dates ----------------------------------------------------------------

create or replace function private.grading_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((select sg.settings from public.school_grading sg where sg.school_id = private.course_school(p_course_id)), private.default_grading())
         || coalesce((select cg.settings from public.course_grading cg where cg.course_id = p_course_id), '{}'::jsonb);
$$;

create or replace function private.semester_rules_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.default_semester_rules()
         || coalesce((select sg.semesters from public.school_grading sg where sg.school_id = private.course_school(p_course_id)), '{}'::jsonb)
         || coalesce((select jsonb_build_object('terms', y.terms) from public.courses co join public.school_years y on y.school_id = co.school_id and y.school_year = co.school_year
                       where co.id = p_course_id and y.terms is not null), '{}'::jsonb)
         || coalesce((select cg.semesters from public.course_grading cg where cg.course_id = p_course_id), '{}'::jsonb);
$$;

create or replace function private.terms_of(p_course_id uuid)
returns term_dates
language sql
stable
set search_path = ''
as $$
  select t.* from public.courses co join public.term_dates t
      on t.course_id = co.id or (t.course_id is null and t.school_id = co.school_id and t.school_year = co.school_year)
   where co.id = p_course_id and private.semester_rules_of(co.id) ->> 'terms' <> 'year'
   order by t.course_id nulls last limit 1;
$$;

create or replace function private.class_starts_on(p_course_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case co.runs when 's2' then t.s2_starts_on else t.starts_on end from public.term_dates t
      where t.course_id = co.id or (t.course_id is null and t.school_id = co.school_id and t.school_year = co.school_year)
      order by t.course_id nulls last limit 1),
    make_date(left(co.school_year, 4)::integer + case co.runs when 's2' then 1 else 0 end, case co.runs when 's2' then 1 else 8 end, 15))
    from public.courses co where co.id = p_course_id;
$$;

create or replace function public.admin_grading()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return (
    with classes as (
      select co.id, co.name, co.show_letters,
             (select p.display_name from public.profiles p where p.id = private.main_teacher(co.id)) as teacher,
             (select count(distinct e.student_id) from public.class_enrollments e join public.classes c on c.id = e.class_id
               where c.course_id = co.id and c.archived_at is null and e.status = 'active'
                 and not private.is_test_student(e.student_id)) as students,
             cg.course_id is not null as own, cg.settings, cg.draft
        from public.courses co
        left join public.course_grading cg on cg.course_id = co.id
       where co.school_id = v_school and co.archived_at is null and co.school_year = private.current_school_year())
    select jsonb_build_object(
      'default', private.default_grading(),
      'settings', sg.settings,
      'draft', sg.draft,
      'classes', (select coalesce(jsonb_agg(jsonb_build_object(
                           'id', k.id, 'name', k.name, 'teacher', k.teacher, 'students', k.students, 'letters', k.show_letters,
                           'own', k.own, 'settings', coalesce(k.settings, '{}'::jsonb), 'draft', k.draft)
                           order by k.name, k.teacher, k.id), '[]'::jsonb) from classes k))
      from public.school_grading sg where sg.school_id = v_school);
end;
$$;

create or replace function public.admin_semester_rules(p_school_year text DEFAULT NULL::text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_own  jsonb := coalesce((select jsonb_build_object('terms', y.terms) from public.school_years y where y.school_id = private.my_school() and y.school_year = v_year and y.terms is not null), '{}'::jsonb);
begin
  return (select jsonb_build_object(
    'settings', private.default_semester_rules() || sg.semesters || v_own,
    'draft', private.default_semester_rules() || sg.semesters_draft,
    'classes', (select coalesce(jsonb_object_agg(cg.course_id, jsonb_build_object('settings', cg.semesters, 'draft', cg.semesters_draft)), '{}'::jsonb)
                  from public.course_grading cg join public.courses co on co.id = cg.course_id
                 where co.school_id = v_school and co.archived_at is null and co.school_year = v_year))
    from public.school_grading sg where sg.school_id = v_school);
end;
$$;

create or replace function public.apply_grading(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_my_course(p_course_id);
  if p_course_id is null then
    update public.school_grading sg set settings = sg.draft, draft = null, updated_at = now() where sg.school_id = private.my_school() and sg.draft is not null;
  else
    update public.course_grading cg set settings = cg.draft, draft = null, updated_at = now()
     where cg.course_id = p_course_id and cg.draft is not null;
  end if;
end;
$$;

create or replace function public.apply_semester_rules(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_before jsonb;
begin
  perform private.check_my_course(p_course_id);
  select coalesce(jsonb_object_agg(co.id, private.semester_rules_of(co.id) ->> 'terms'), '{}'::jsonb) into v_before
    from public.courses co where co.school_id = v_school and co.school_year = private.current_school_year() and (p_course_id is null or co.id = p_course_id);
  if p_course_id is null then
    update public.school_grading sg set semesters = sg.semesters_draft, semesters_draft = null, updated_at = now() where sg.school_id = v_school and sg.semesters_draft is not null;
    if found then
      -- The rules' own choice of terms is for this year from now on.
      update public.school_years y set terms = null where y.school_id = v_school and y.school_year = private.current_school_year() and y.closed_at is null;
    end if;
  else
    update public.course_grading cg set semesters = cg.semesters_draft, semesters_draft = null, updated_at = now()
     where cg.course_id = p_course_id and cg.semesters_draft is not null;
  end if;
  perform private.dates_can_change(array(select b.key::uuid from jsonb_each_text(v_before) b
                                          where private.semester_rules_of(b.key::uuid) ->> 'terms' <> b.value));
end;
$$;

create or replace function public.clear_course_grading(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_terms text := private.semester_rules_of(p_course_id) ->> 'terms';
begin
  perform private.check_my_course(p_course_id);
  delete from public.course_grading cg where cg.course_id = p_course_id;
  if private.semester_rules_of(p_course_id) ->> 'terms' <> v_terms then
    perform private.dates_can_change(array[p_course_id]);
  end if;
end;
$$;

create or replace function public.save_grading_draft(p_course_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_my_course(p_course_id);
  perform private.check_grading_settings(p_settings, p_course_id is null);
  if p_course_id is null then
    update public.school_grading sg
       set draft = nullif(p_settings, sg.settings), updated_at = now() where sg.school_id = private.my_school();
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id) then
    perform private.deny();
  end if;
  insert into public.course_grading as cg (course_id, draft) values (p_course_id, nullif(p_settings, '{}'::jsonb))
  on conflict (course_id) do update set draft = nullif(p_settings, cg.settings), updated_at = now();
end;
$$;

create or replace function public.undo_grading_draft(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_my_course(p_course_id);
  if p_course_id is null then
    update public.school_grading sg set draft = null, updated_at = now() where sg.school_id = private.my_school();
  else
    update public.course_grading cg set draft = null, updated_at = now() where cg.course_id = p_course_id;
    -- Never applied, so there's nothing different left.
    delete from public.course_grading cg where cg.course_id = p_course_id and cg.settings = '{}'::jsonb
       and cg.semesters = '{}'::jsonb and cg.semesters_draft is null;
  end if;
end;
$$;

create or replace function public.undo_semester_rules(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_my_course(p_course_id);
  if p_course_id is null then
    update public.school_grading sg set semesters_draft = null where sg.school_id = private.my_school();
  else
    update public.course_grading cg set semesters_draft = null where cg.course_id = p_course_id;
  end if;
end;
$$;

create or replace function public.save_semester_rules(p_course_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_my_course(p_course_id);
  perform private.check_semester_rules(p_settings);
  if p_course_id is null then
    update public.school_grading sg
       set semesters_draft = case when private.default_semester_rules() || p_settings <> private.default_semester_rules() || sg.semesters then p_settings end
     where sg.school_id = private.my_school();
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id) then
    perform private.deny();
  end if;
  insert into public.course_grading as cg (course_id, semesters_draft) values (p_course_id, nullif(p_settings, '{}'::jsonb))
  on conflict (course_id) do update set semesters_draft = nullif(p_settings, cg.semesters);
end;
$$;

create or replace function public.save_quarter_dates(p_course_id uuid, p_q1_ends_on date, p_q3_ends_on date, p_school_year text DEFAULT NULL::text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_row  public.term_dates;
begin
  perform private.check_my_course(p_course_id);
  perform private.year_is_open(v_year);
  select * into v_row from public.term_dates t
   where t.school_year = v_year and t.course_id is not distinct from p_course_id
     and (t.course_id is not null or t.school_id = private.my_school()) for update;
  if v_row.id is null then
    raise exception 'mastery_lab: save the semester dates first' using errcode = '55000';
  end if;
  if p_q1_ends_on is null or p_q3_ends_on is null
     or not (p_q1_ends_on >= v_row.starts_on and p_q1_ends_on < v_row.s1_ends_on
             and p_q3_ends_on >= v_row.s2_starts_on and p_q3_ends_on < v_row.ends_on) then
    raise exception 'mastery_lab: Quarter 1 has to end inside Semester 1, and Quarter 3 inside Semester 2' using errcode = '22023';
  end if;
  if (v_row.q1_ends_on, v_row.q3_ends_on) is not distinct from (p_q1_ends_on, p_q3_ends_on) then
    return;
  end if;
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  update public.term_dates t set q1_ends_on = p_q1_ends_on, q3_ends_on = p_q3_ends_on, updated_at = now() where t.id = v_row.id;
end;
$$;

create or replace function public.save_school_year(p_school_year text, p_terms text, p_dates jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_was  jsonb;
begin
  perform private.year_is_open(v_year);
  if p_terms is null or p_terms not in ('year', 'semesters', 'quarters') then
    raise exception 'mastery_lab: choose once a year, every semester or every quarter' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(co.id, private.semester_rules_of(co.id) ->> 'terms'), '{}'::jsonb) into v_was
    from public.courses co where co.school_id = v_school and co.school_year = v_year;
  insert into public.school_years (school_id, school_year, terms) values (v_school, v_year, p_terms)
  on conflict (school_id, school_year) do update set terms = excluded.terms;
  perform public.save_term_dates(null, (p_dates ->> 'starts_on')::date, (p_dates ->> 's1_ends_on')::date,
                                 (p_dates ->> 's2_starts_on')::date, (p_dates ->> 'ends_on')::date, v_year);
  if p_terms = 'quarters' then
    perform public.save_quarter_dates(null, (p_dates ->> 'q1_ends_on')::date, (p_dates ->> 'q3_ends_on')::date, v_year);
  end if;
  perform private.dates_can_change(array(select w.key::uuid from jsonb_each_text(v_was) w
                                          where private.semester_rules_of(w.key::uuid) ->> 'terms' <> w.value));
end;
$$;

create or replace function public.save_term_dates(p_course_id uuid, p_starts_on date, p_s1_ends_on date, p_s2_starts_on date, p_ends_on date, p_school_year text DEFAULT NULL::text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_zone text;
begin
  perform private.check_my_course(p_course_id);
  if p_starts_on is null or p_s1_ends_on is null or p_s2_starts_on is null or p_ends_on is null then
    raise exception 'mastery_lab: fill in all four dates' using errcode = '22023';
  end if;
  if not (p_starts_on <= p_s1_ends_on and p_s1_ends_on < p_s2_starts_on and p_s2_starts_on <= p_ends_on) then
    raise exception 'mastery_lab: the dates have to go in order: Semester 1 starts, ends, then Semester 2 starts and ends' using errcode = '22023';
  end if;
  if private.school_year_for(p_starts_on) <> v_year or private.school_year_for(p_ends_on) <> v_year then
    raise exception 'mastery_lab: the dates have to be in this school year, July to June' using errcode = '22023';
  end if;
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  perform private.year_is_open(v_year);
  v_zone := private.school_time_zone(v_school, v_year);
  if p_course_id is null then
    insert into public.term_dates (school_id, school_year, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
    values (v_school, v_year, p_starts_on, p_s1_ends_on, p_s2_starts_on, p_ends_on, v_zone)
    on conflict (school_id, school_year) where course_id is null do update
      set starts_on = excluded.starts_on, s1_ends_on = excluded.s1_ends_on, s2_starts_on = excluded.s2_starts_on,
          ends_on = excluded.ends_on, time_zone = excluded.time_zone, updated_at = now();
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.school_year = v_year) then
    perform private.deny();
  end if;
  insert into public.term_dates (school_year, course_id, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
  values (v_year, p_course_id, p_starts_on, p_s1_ends_on, p_s2_starts_on, p_ends_on, v_zone)
  on conflict (course_id) do update
    set starts_on = excluded.starts_on, s1_ends_on = excluded.s1_ends_on, s2_starts_on = excluded.s2_starts_on,
        ends_on = excluded.ends_on, time_zone = excluded.time_zone, updated_at = now();
end;
$$;

-- A school's time zone: what its teachers' calendars say this year, or its own.
create function private.school_time_zone(p_school_id uuid, p_school_year text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select c.time_zone from public.school_calendars c
      where c.school_year = p_school_year and private.at_school(c.teacher_id, p_school_id) and private.valid_time_zone(c.time_zone)
      group by c.time_zone order by count(*) desc, c.time_zone limit 1),
    (select s.time_zone from public.schools s where s.id = p_school_id), 'America/Los_Angeles');
$$;

create or replace function public.clear_term_dates(p_course_id uuid, p_school_year text DEFAULT NULL::text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  perform private.check_my_course(p_course_id);
  perform private.year_is_open(coalesce((select co.school_year from public.courses co where co.id = p_course_id), v_year));
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  if p_course_id is null then
    delete from public.term_dates t where t.course_id is null and t.school_id = private.my_school() and t.school_year = v_year;
  else
    delete from public.term_dates t where t.course_id = p_course_id;
  end if;
end;
$$;

create or replace function public.admin_terms(p_school_year text DEFAULT NULL::text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_cal  uuid;
begin
  select c.id into v_cal
    from public.school_calendars c
    left join public.school_days d on d.school_calendar_id = c.id and d.day_type_id is not null
   where c.school_year = v_year and private.teaches_at(c.teacher_id, v_school)
   group by c.id having count(distinct d.date) > 0
   order by count(distinct d.date) desc, c.created_at, c.id limit 1;
  return jsonb_build_object(
    'school_year', v_year,
    'dates', (select private.terms_json(t, null) from public.term_dates t where t.course_id is null and t.school_id = v_school and t.school_year = v_year),
    'own', (select coalesce(jsonb_object_agg(t.course_id, private.terms_json(t, null)), '{}'::jsonb)
              from public.term_dates t join public.courses co on co.id = t.course_id
             where co.school_id = v_school and co.school_year = v_year and co.archived_at is null),
    'one_semester', (select coalesce(jsonb_agg(co.id), '[]'::jsonb) from public.courses co
                      where co.school_id = v_school and co.school_year = v_year and co.archived_at is null and co.runs <> 'year'),
    'events', (select coalesce(jsonb_agg(distinct e.v), '[]'::jsonb)
                 from public.school_calendars c cross join lateral jsonb_array_elements(c.term_events) e(v)
                where c.school_year = v_year and private.teaches_at(c.teacher_id, v_school)),
    -- A teacher's mark for a date wins over the calendar's.
    'days', (select coalesce(jsonb_agg(x.date order by x.date), '[]'::jsonb)
               from (select distinct on (d.date) d.date, d.day_type_id from public.school_days d
                      where d.school_calendar_id = v_cal order by d.date, (d.source = 'teacher') desc) x
              where x.day_type_id is not null),
    'time_zone', coalesce((select c.time_zone from public.school_calendars c where c.id = v_cal), (select s.time_zone from public.schools s where s.id = v_school)));
end;
$$;

-- 7. Teachers -------------------------------------------------------------------------

create or replace function public.my_class_years()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_school uuid := private.my_school();
begin
  return jsonb_build_object(
    'current', private.current_school_year(),
    'today', (now() at time zone coalesce((select t.time_zone from public.term_dates t where t.school_id = v_school and t.school_year = private.current_school_year() and t.course_id is null),
                                          (select s.time_zone from public.schools s where s.id = v_school), 'America/Los_Angeles'))::date,
    'admins', (select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb)
                 from (select distinct p.display_name as name from public.school_members r join public.profiles p on p.id = r.user_id
                        where r.school_id = v_school and private.admin_at(r.user_id, v_school) and r.user_id <> v_uid order by 1 limit 3) x),
    'years', (select coalesce(jsonb_agg(jsonb_build_object('school_year', t.school_year, 'starts_on', t.starts_on, 's1_ends_on', t.s1_ends_on, 'ends_on', t.ends_on)
                                        order by t.school_year), '[]'::jsonb)
                from public.term_dates t where t.course_id is null and t.school_id = v_school
                 and exists (select 1 from public.courses co where co.school_id = v_school and co.school_year = t.school_year
                               and (co.teacher_id = v_uid and co.id <> all (private.given_away_course_ids()) or co.id in (select s.course_id from private.staff_periods(v_uid) s)))),
    'empty', (select coalesce(jsonb_agg(co.id), '[]'::jsonb) from public.courses co
               where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and co.closed_at is null
                 and not exists (select 1 from public.activities a where a.course_id = co.id)
                 and not exists (select 1 from public.units u where u.course_id = co.id)
                 and not exists (select 1 from public.learning_objectives lo where lo.course_id = co.id)),
    'copied', (select coalesce(jsonb_object_agg(k.course_id, jsonb_build_object('name', f.name, 'school_year', f.school_year)), '{}'::jsonb)
                 from (select distinct on (x.course_id) x.course_id, x.from_id from public.class_copies x
                        where x.course_id in (select private.whole_course_ids(v_uid)) and x.whole and x.undone_at is null order by x.course_id, x.created_at desc) k
                 join public.courses f on f.id = k.from_id));
end;
$$;

create or replace function public.other_teachers()
returns TABLE(id uuid, name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select t.id, t.name, case when t.same > 1 then t.email end
      from (select p.id, p.display_name as name, lower(u.email)::text as email,
                   count(*) over (partition by lower(regexp_replace(btrim(p.display_name), '\s+', ' ', 'g'))) as same
              from public.profiles p
              join public.school_members ur on ur.user_id = p.id and ur.school_id = private.my_school() and ur.teacher
              join auth.users u on u.id = p.id) t
     where t.id <> v_uid
     order by lower(t.name), t.email;
end;
$$;

create or replace function public.add_class_teacher(p_course_id uuid, p_teacher_id uuid, p_role text, p_class_ids uuid[], p_last_day date, p_show_name boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.act_main_teacher(p_course_id);
  v_new   public.class_staff;
begin
  perform private.lock_own_course(p_course_id, v_owner);
  perform private.check_staff_choices(p_course_id, p_role, p_last_day);
  if p_teacher_id is null or not private.teaches_at(p_teacher_id, private.course_school(p_course_id)) then
    raise exception 'mastery_lab: choose a teacher at your school' using errcode = '22023';
  end if;
  -- Someone whose last day has passed can be added again.
  update public.class_staff s set ended_at = now()
   where s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null and s.last_day < private.star_school_day(p_course_id);
  if p_teacher_id = v_owner and exists (select 1 from public.classes_given_away g where g.course_id = p_course_id) then
    raise exception 'mastery_lab: that teacher had this class before, so the school office has to move it back' using errcode = '22023';
  end if;
  if p_teacher_id = v_owner or exists (select 1 from public.class_staff s where s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null) then
    raise exception 'mastery_lab: that person already teaches this class' using errcode = '23505';
  end if;
  insert into public.class_staff (course_id, teacher_id, role, all_periods, last_day, show_name, added_by)
  values (p_course_id, p_teacher_id, p_role, p_class_ids is null, p_last_day, coalesce(p_show_name, true), (select auth.uid()))
  returning * into v_new;
  perform private.set_staff_periods(v_new, p_class_ids);
  return v_new.id;
end;
$$;

create or replace function public.copy_class(p_from_id uuid, p_course_id uuid, p_unit_ids uuid[] DEFAULT NULL::uuid[], p_with_dates boolean DEFAULT true, p_activity_ids uuid[] DEFAULT NULL::uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_still_teacher(jsonb_build_array(p_from_id, p_course_id, p_unit_ids, p_activity_ids));
begin
  if (select count(*) from private.whole_course_ids(v_uid) x(id) where x.id in (p_from_id, p_course_id))
     <> (case when p_from_id = p_course_id then 1 else 2 end) then
    perform private.deny();
  end if;
  if private.course_school(p_from_id) <> private.course_school(p_course_id) then
    raise exception 'mastery_lab: that class is at another school, so it can''t be copied here' using errcode = '22023';
  end if;
  return private.copy_course(p_from_id, p_course_id, p_unit_ids, p_with_dates, p_activity_ids);
end;
$$;

create or replace function private.rubric_is_shared_with(p_rubric rubrics, p_uid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_rubric.archived_at is null and p_rubric.teacher_id <> p_uid
     and ((p_rubric.shared = 'school' and private.teaches_at(p_uid, p_rubric.shared_school_id))
          or (p_rubric.shared = 'some' and exists (select 1 from public.rubric_shares s where s.rubric_id = p_rubric.id and s.teacher_id = p_uid)));
$$;

create or replace function public.share_rubric(p_rubric_id uuid, p_shared text, p_teacher_ids uuid[] DEFAULT '{}'::uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_still_teacher(jsonb_build_array(p_rubric_id, p_teacher_ids));
  v     public.rubrics := private.lock_own_rubric(p_rubric_id, v_uid);
begin
  if p_shared is null or p_shared not in ('none', 'school', 'some') then
    raise exception 'mastery_lab: choose who can see it' using errcode = '22023';
  end if;
  if p_shared = 'some' then
    if coalesce(cardinality(p_teacher_ids), 0) not between 1 and 200 then
      raise exception 'mastery_lab: add at least one teacher' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(p_teacher_ids) t where t is null or t = v_uid or not private.teaches_at(t, private.my_school())) then
      perform private.deny();
    end if;
  end if;
  update public.rubrics r set shared = p_shared, shared_school_id = case when p_shared = 'school' then private.require_my_school() end where r.id = v.id;
  delete from public.rubric_shares s where s.rubric_id = v.id;
  if p_shared = 'some' then
    insert into public.rubric_shares (rubric_id, owner_id, teacher_id) select distinct v.id, v_uid, t from unnest(p_teacher_ids) t;
  end if;
end;
$$;

-- 8. The office and observers ---------------------------------------------------------

create or replace function public.add_office_staff(p_email text)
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
  insert into public.office_staff (school_id, email, added_by) values (private.my_school(), v_email, v_uid) on conflict (email, school_id) do nothing;
  perform private.join_school(private.my_school(), private.user_of_email(v_email));
end;
$$;

create or replace function public.remove_office_staff(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  delete from public.office_staff o where o.id = p_id and o.school_id = private.my_school();
end;
$$;

create or replace function public.office_staff_list()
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
      left join public.profiles p on p.id = private.user_of_email(o.email)
     where o.school_id = private.my_school()), '[]'::jsonb);
end;
$$;

create or replace function public.save_school_office(p_school_name text, p_phone text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  update public.school_office o
     set phone = btrim(coalesce(p_phone, '')), email = btrim(coalesce(p_email, '')), updated_at = now()
   where o.school_id = private.my_school();
  -- The name is kept with the school's look; null leaves it as it is.
  update public.schools s set name = btrim(p_school_name), updated_at = now() where s.id = private.my_school() and p_school_name is not null;
end;
$$;

-- Signed out, only a sign-in page of its own says which school. With one school
-- there's nothing to ask.
drop function public.school_office_contact();
create function public.school_office_contact(p_slug text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('school_name', s.name, 'phone', o.phone, 'email', o.email)
    from public.schools s join public.school_office o on o.school_id = s.id
   where s.off_at is null
     and s.id = coalesce((select x.id from public.schools x where x.slug = lower(p_slug)), private.my_school(), private.only_school());
$$;

create or replace function public.add_invited_student(p_invitation_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  perform 1 from public.observer_invitations i where i.id = p_invitation_id and i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null for no key update;
  if not found then
    raise exception 'mastery_lab: that invitation was used or taken off the list' using errcode = 'P0002';
  end if;
  if not private.followable_here(p_student_id) then
    perform private.deny();
  end if;
  insert into public.observer_invitation_students (invitation_id, student_id) values (p_invitation_id, p_student_id)
  on conflict on constraint observer_invitation_students_id do update set removed_at = null;
end;
$$;

create function private.followable_here(p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select private.at_school(p_student_id, private.my_school()) and private.is_followable(p_student_id); $$;

create or replace function public.cancel_observer_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitations i set canceled_at = now() where i.id = p_id and i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null;
end;
$$;

create or replace function public.confirm_observer_email(p_observer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitations i set email_ok_at = now() where i.accepted_by = p_observer_id and i.school_id = private.my_school() and i.email_ok_at is null;
end;
$$;

create or replace function public.remake_observer_invitation(p_id uuid)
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
   where i.id = p_id and i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null;
  if not found then
    raise exception 'mastery_lab: that invitation was used or taken off the list' using errcode = 'P0002';
  end if;
  return private.invitation_shown(p_id, v_code);
end;
$$;

create or replace function public.set_invited_student(p_line_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  update public.observer_invitation_students x set removed_at = case when p_on then null else now() end where x.id = p_line_id
     and exists (select 1 from public.observer_invitations i where i.id = x.invitation_id and i.school_id = private.my_school());
  if not found or p_on is null then
    perform private.deny();
  end if;
end;
$$;

create or replace function public.make_observer_invitations(p_rows jsonb)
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
     where private.followable_here(u.id) and u.id <> all (v_students);
    select coalesce(array_agg(w), '{}') into v_waiting
      from unnest(v_waiting) w where not coalesce(private.user_of_email(w) = any (v_students), false);
    if cardinality(v_students) + cardinality(v_waiting) not between 1 and 20 then
      raise exception 'mastery_lab: choose 1 to 20 students' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_students) x where not private.followable_here(x)) then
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
       where i.email = v_email and i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null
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

create or replace function private.invited_observers(p_student_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'invited_at', i.invited_at) order by i.invited_at, i.id), '[]'::jsonb)
    from public.observer_invitation_students x
    join public.observer_invitations i on i.id = x.invitation_id
   where x.student_id = p_student_id and private.at_school((select auth.uid()), i.school_id) and x.removed_at is null
     and i.accepted_at is null and i.canceled_at is null and i.expires_at > now();
$$;

create or replace function private.tg_link_waiting_observers()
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
     and private.at_school(new.student_id, i.school_id)
  on conflict do nothing;
  -- One line each: it may be on the invitation by name too.
  delete from public.observer_invitation_students x
   where x.student_email = v_email
     and exists (select 1 from public.observer_invitations i where i.id = x.invitation_id and private.at_school(new.student_id, i.school_id))
     and exists (select 1 from public.observer_invitation_students y where y.invitation_id = x.invitation_id and y.student_id = new.student_id);
  update public.observer_invitation_students x set student_id = new.student_id, student_email = null where x.student_email = v_email
     and exists (select 1 from public.observer_invitations i where i.id = x.invitation_id and private.at_school(new.student_id, i.school_id));
  return null;
end;
$$;

create or replace function private.use_invitation(p_invitation_id uuid, p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.observer_invitations i set accepted_at = now(), accepted_by = p_user_id where i.id = p_invitation_id;
  insert into public.user_roles (user_id, role) values (p_user_id, 'parent') on conflict do nothing;
  perform private.join_school((select i.school_id from public.observer_invitations i where i.id = p_invitation_id), p_user_id);
  -- Students who signed in since it was made.
  update public.observer_invitation_students x set student_id = private.user_of_email(x.student_email), student_email = null
   where x.invitation_id = p_invitation_id and x.removed_at is null and x.student_email is not null
     and private.is_followable(private.user_of_email(x.student_email))
     and private.at_school(private.user_of_email(x.student_email), (select i.school_id from public.observer_invitations i where i.id = p_invitation_id))
     and not exists (select 1 from public.observer_invitation_students y
                      where y.invitation_id = p_invitation_id and y.student_id = private.user_of_email(x.student_email));
  insert into public.parent_links (parent_id, student_id)
  select p_user_id, x.student_id from public.observer_invitation_students x
   where x.invitation_id = p_invitation_id and x.removed_at is null and x.student_id is not null and x.student_id <> p_user_id
  on conflict do nothing;
end;
$$;

create or replace function public.make_observer_sign_in_link(p_observer_id uuid)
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
  if p_observer_id is null or not private.user_has_role(p_observer_id, 'parent') or not private.at_school(p_observer_id, private.my_school()) then
    perform private.deny();
  end if;
  if not private.only_observes(p_observer_id) then
    raise exception 'mastery_lab: they also have a school account here, so they sign in with that' using errcode = '23514';
  end if;
  -- The link opens everything they follow, so one school can't make it for two.
  if private.active_schools(p_observer_id) > 1 then
    raise exception 'mastery_lab: they also follow a student at another school, so one school can''t make this. Ask STEMwise staff' using errcode = '23514';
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

create or replace function public.office_observers()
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
                                           where i.accepted_by = p.id and i.school_id = private.my_school() and i.email is not null and i.email_ok_at is null and i.email <> lower(u.email::text)
                                             -- An admin who changed the address (Admin › People) knows it's theirs.
                                             and not exists (select 1 from public.admin_changes a where a.person_id = p.id and a.kind = 'email')),
               'can_link', private.only_observes(p.id) and private.active_schools(p.id) <= 1,
               'students', coalesce((select jsonb_agg(jsonb_build_object('id', l.student_id, 'name', sp.display_name) order by sp.display_name, l.student_id)
                                       from public.parent_links l join public.profiles sp on sp.id = l.student_id
                                      where l.parent_id = p.id and private.at_school(l.student_id, private.my_school())), '[]'::jsonb)
                           || coalesce((select jsonb_agg(jsonb_build_object('line_id', x.id, 'name', x.student_email) order by x.student_email)
                                          from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id
                                         where i.accepted_by = p.id and i.school_id = private.my_school() and x.student_email is not null and x.removed_at is null), '[]'::jsonb)) as r
        from public.user_roles r
        join public.profiles p on p.id = r.user_id
        join auth.users u on u.id = p.id
       where r.role = 'parent' and private.at_school(p.id, private.my_school())
      union all
      select jsonb_build_object(
               'kind', 'invited', 'id', i.id, 'name', i.name, 'email', i.email, 'at', i.invited_at, 'expires_at', i.expires_at,
               'students', coalesce((select jsonb_agg(jsonb_build_object('line_id', x.id, 'name', coalesce(sp.display_name, x.student_email))
                                                      order by coalesce(sp.display_name, x.student_email), x.id)
                                       from public.observer_invitation_students x left join public.profiles sp on sp.id = x.student_id
                                      where x.invitation_id = i.id and x.removed_at is null), '[]'::jsonb))
        from public.observer_invitations i
       where i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null) y(r)), '[]'::jsonb);
end;
$$;

create or replace function public.office_students(p_query text)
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
               and private.followable_here(p.id)
             order by p.display_name, p.id
             limit case when v_q = '' then 20000 else 12 end) x), '[]'::jsonb);
end;
$$;

create or replace function public.set_observer_student(p_observer_id uuid, p_student_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  if p_on is null or p_observer_id is null or not private.user_has_role(p_observer_id, 'parent')
     or not private.at_school(p_observer_id, private.my_school()) or not private.at_school(p_student_id, private.my_school()) then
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

-- 9. Help -------------------------------------------------------------------------------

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
             'status', n.status, 'reply', n.reply, 'changed_at', n.changed_at, 'created_at', n.created_at,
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

create or replace function public.help_waiting()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  return (select jsonb_build_object('new', count(*)::int, 'latest', max(n.created_at),
                                    'broken', (count(*) filter (where n.kind = 'broken'))::int,
                                    'confusing', (count(*) filter (where n.kind = 'confusing'))::int,
                                    'idea', (count(*) filter (where n.kind = 'idea'))::int)
            from public.help_notes n where n.school_id = (select private.my_school()) and n.status = 'new' and n.same_as is null);
end;
$$;

create or replace function public.join_help(p_id uuid, p_main uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_with uuid[];
begin
  perform private.require_role('admin');
  -- Both rows, in one order: two admins can't join them to each other.
  perform 1 from public.help_notes n where n.id in (p_id, p_main) and n.school_id = private.my_school() order by n.id for update;
  if p_id is null or p_main is null or p_id = p_main
     or (select count(*) from public.help_notes n where n.id in (p_id, p_main) and n.school_id = private.my_school() and n.same_as is null) <> 2 then
    perform private.deny();
  end if;
  with moved as (
    update public.help_notes n set same_as = p_main, joined_at = clock_timestamp() where n.same_as = p_id returning n.id
  ) select coalesce(array_agg(id), '{}') into v_with from moved;
  update public.help_notes n set same_as = p_main, joined_at = clock_timestamp() where n.id = p_id;
  return v_with;
end;
$$;

create or replace function public.split_help(p_id uuid, p_with uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_main uuid;
begin
  perform private.require_role('admin');
  select n.same_as into v_main from public.help_notes n where n.id = p_id and n.school_id = private.my_school() for update;
  if v_main is null then
    perform private.deny();
  end if;
  update public.help_notes n set same_as = null, joined_at = null where n.id = p_id;
  update public.help_notes n set same_as = p_id where n.id = any (coalesce(p_with, '{}')) and n.same_as = v_main and n.id <> p_id;
end;
$$;

create or replace function public.set_help_status(p_id uuid, p_status text, p_reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   public.help_notes;
  v_reply text := btrim(coalesce(p_reply, ''));
begin
  perform private.require_role('admin');
  if p_status is null or p_status not in ('new', 'planned', 'fixed', 'wont') then
    raise exception 'mastery_lab: unknown choice' using errcode = '22023';
  end if;
  if char_length(v_reply) > 1000 then
    raise exception 'mastery_lab: a message back can be up to 1,000 characters' using errcode = '22023';
  end if;
  if p_status = 'wont' and v_reply = '' then
    raise exception 'mastery_lab: say why, so they know you read it' using errcode = '22023';
  end if;
  select * into v_old from public.help_notes n where n.id = p_id and n.school_id = private.my_school() and n.same_as is null for update;
  if v_old.id is null then
    perform private.deny();
  end if;
  if (v_old.status, v_old.reply) is not distinct from (p_status, v_reply) then
    return;
  end if;
  update public.help_notes n
     set status = p_status, reply = v_reply, changed_at = clock_timestamp(),
         undo_to = jsonb_build_object('status', v_old.status, 'reply', v_old.reply, 'changed_at', v_old.changed_at)
   where n.id = p_id;
end;
$$;

create or replace function public.undo_help_status(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  update public.help_notes n
     set status = n.undo_to ->> 'status', reply = n.undo_to ->> 'reply', changed_at = (n.undo_to ->> 'changed_at')::timestamptz, undo_to = null
   where n.id = p_id and n.school_id = private.my_school() and n.undo_to is not null;
  if not found then
    raise exception 'mastery_lab: there''s nothing to undo' using errcode = '22023';
  end if;
end;
$$;

create or replace function private.help_picture_for_admin(p_name text)
returns boolean
language sql
stable
security definer COST 1000
set search_path = ''
as $$
  select private.is_admin() and exists (select 1 from public.help_notes n where n.picture_path = p_name and n.school_id = private.my_school());
$$;

-- 10. Being at two schools ----------------------------------------------------------------

-- A teacher at two schools works in one at a time. These are the others, which
-- their lists leave out; and any school that was turned off.
create function private.schools_aside()
returns uuid[]
language sql
stable
security definer cost 5000
set search_path = ''
as $$
  select coalesce(array_agg(m.school_id), '{}')
    from public.school_members m join public.schools s on s.id = m.school_id
   where m.user_id = (select auth.uid())
     and (s.off_at is not null or (m.teacher and m.school_id <> private.my_school()));
$$;

create policy one_school_at_a_time on public.courses as restrictive for select to authenticated
  using (school_id <> all ((select private.schools_aside())::uuid[]));

create function private.classes_aside()
returns uuid[]
language plpgsql
stable
security definer cost 5000
set search_path = ''
as $$
declare
  v_aside uuid[] := private.schools_aside();
begin
  -- Nearly everyone: nothing to look for.
  if v_aside = '{}' then return '{}'; end if;
  return (select coalesce(array_agg(c.id), '{}') from public.classes c join public.courses co on co.id = c.course_id where co.school_id = any (v_aside));
end;
$$;
create policy one_school_at_a_time on public.classes as restrictive for select to authenticated
  using (id <> all ((select private.classes_aside())::uuid[]));

create or replace function private.proofs_waiting(p_uid uuid)
returns table (attempt_id uuid, student_id uuid, class_id uuid, activity_id uuid, lab_id text, late boolean, again boolean, handed_in_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select lt.id, lt.student_id, la.class_id, la.activity_id, la.lab_id,
         la.graded and lt.ended_at > d.due_at,
         exists (select 1 from public.lab_attempts o join public.lab_readings r on r.attempt_id = o.id
                  where o.assignment_id = lt.assignment_id and o.student_id = lt.student_id and o.started_at < lt.started_at),
         lt.ended_at
    from public.lab_assignments la
    join public.classes c on c.id = la.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null and co.school_id <> all ((select private.schools_aside())::uuid[])
                          and co.school_year = private.current_school_year()
    join public.activities act on act.id = la.activity_id and act.archived_at is null
    join public.lab_attempts lt on lt.assignment_id = la.id and lt.status = 'handed_in'
    join public.class_enrollments e on e.class_id = la.class_id and e.student_id = lt.student_id and e.status = 'active'
    left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = lt.student_id
    cross join lateral (select greatest(la.due_at, coalesce(sd.due_at, la.due_at)) as due_at) d
   where private.lab_is_read(la.lab_id)
     and (la.teacher_id = p_uid and not coalesce(la.class_id = any (private.given_away_class_ids()), false) or la.class_id = any (private.shared_class_ids()))
     and la.archived_at is null
     -- Graded on completion: handing it in is the grade, so nothing waits.
     and not la.completion
     and not exists (select 1 from public.lab_readings r where r.attempt_id = lt.id)
     and private.is_given(la.id, lt.student_id)
     and not exists (select 1 from public.excused_work ew where la.graded and ew.activity_id = act.id and ew.student_id = lt.student_id)
     and not exists (select 1 from public.test_students ts where ts.student_id = lt.student_id)
     -- In the period while the work was open, as in lab_gradebook_cells.
     and exists (
       select 1 from public.class_enrollment_events ev
        where ev.class_id = la.class_id and ev.student_id = lt.student_id
          and ev.event in ('joined', 'restored')
          and ev.occurred_at <= coalesce(case when la.graded then d.due_at end, 'infinity'::timestamptz)
          and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                         where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                           and rm.event = 'removed' and rm.id > ev.id
                         order by rm.id limit 1), 'infinity'::timestamptz) >= la.opens_at);
$$;

-- As 20271214235000, for the school they're in now.
create or replace function public.students_waiting_to_get_in()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return jsonb_build_object('server_now', now(), 'students', coalesce((
    select jsonb_agg(jsonb_build_object(
             'attempt_id', at.id, 'name', p.display_name, 'assessment_id', t.id, 'title', t.title, 'kind', t.kind, 'course_id', c.course_id,
             'reason', at.locked_reason, 'left_at', at.locked_from, 'back_at', at.back_at,
             'deadline_at', at.deadline_at, 'paused_at', at.paused_at) order by t.title, t.id, at.back_at, at.id)
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id
      join public.classes c on c.id = at.class_id
      join public.class_enrollments e on e.class_id = at.class_id and e.student_id = at.student_id and e.status = 'active'
      join public.profiles p on p.id = at.student_id
     where at.locked_at is not null and at.back_at is not null and at.status = 'in_progress'
       and (at.paused_at is not null or at.deadline_at > now())
       and private.may_see_class(at.class_id)
       and at.class_id <> all ((select private.classes_aside())::uuid[])
       and not private.is_test_student(at.student_id)), '[]'::jsonb));
end;
$$;

create or replace function public.work_to_grade()
 RETURNS TABLE(course_id uuid, class_id uuid, period text, course_name text, hand_in_id uuid, assessment_id uuid, activity_id uuid, title text, waiting integer, late integer, again integer, oldest_at timestamp with time zone, handed_in_at timestamp with time zone[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(distinct coalesce(v.source_version_id, v.id))::int,
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(distinct v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null and co.school_id <> all ((select private.schools_aside())::uuid[])
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where (ha.teacher_id = v_uid and not coalesce(ha.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or ha.class_id = any (private.shared_class_ids()))
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and private.is_given(ha.id, v.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and (at.teacher_id = v_uid and not coalesce(at.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or at.class_id = any (private.shared_class_ids()))
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null and co.school_id <> all ((select private.schools_aside())::uuid[])
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and private.is_given(aa.id, at.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
    union all
    -- A lab whose proof a teacher reads: neither a hand-in nor an assessment.
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, null::uuid, w.activity_id,
           -- Its id: the app knows its name (lib/labs/registry.ts).
           w.lab_id,
           count(distinct w.student_id)::int,
           (count(distinct w.student_id) filter (where w.late))::int,
           -- Read before, then handed in again.
           (count(distinct w.student_id) filter (where w.again))::int,
           min(w.handed_in_at),
           array_agg(w.handed_in_at order by w.handed_in_at desc)
      from private.proofs_waiting(v_uid) w
      join public.classes c on c.id = w.class_id
      join public.courses co on co.id = c.course_id
     group by co.id, c.id, w.lab_id, w.activity_id
     order by 12, 2, 5, 6;
end;
$$;

create or replace function public.teacher_dated_work()
returns TABLE(kind text, activity_id uuid, item_id uuid, assignment_id uuid, course_id uuid, course_name text, class_id uuid, period text, title text, lab_id text, test_kind text, opens_at timestamp with time zone, due_at timestamp with time zone, questions integer, total integer, done integer, working integer, left_name text, left_at timestamp with time zone, test_due_at timestamp with time zone, own_dates jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    with items as (
      select 'practice'::text as kind, act.id as activity_id, a.review_id as item_id, a.id as assignment_id, a.class_id, r.title, null::text as lab_id, null::text as test_kind,
             a.opens_at, a.due_at, null::int as questions
        from public.assignments a
        join public.reviews r on r.id = a.review_id
        join public.classes c on c.id = a.class_id
        join public.activities act on act.review_id = a.review_id and act.course_id = c.course_id
       where (a.teacher_id = v_uid and not coalesce(a.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or a.class_id = any (private.home_class_ids())) and a.archived_at is null and a.due_at > now() - interval '1 day'
      union all
      select 'lab', act.id, act.id, la.id, la.class_id, '', la.lab_id, null, la.opens_at, la.due_at, null
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
       where (la.teacher_id = v_uid and not coalesce(la.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or la.class_id = any (private.home_class_ids())) and la.archived_at is null and la.due_at > now() - interval '1 day'
      union all
      select 'video', act.id, v.id, va.id, va.class_id, v.title, null, null, va.opens_at, va.due_at, null
        from public.video_assignments va
        join public.videos v on v.id = va.video_id and v.archived_at is null
        join public.activities act on act.video_id = v.id
       where (va.teacher_id = v_uid and not coalesce(va.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or va.class_id = any (private.home_class_ids())) and va.archived_at is null and va.due_at > now() - interval '1 day'
      union all
      select 'handin', act.id, h.id, ha.id, ha.class_id, h.title, null, null, ha.opens_at, ha.due_at, null
        from public.hand_in_assignments ha
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.activities act on act.hand_in_id = h.id
       where (ha.teacher_id = v_uid and not coalesce(ha.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or ha.class_id = any (private.home_class_ids())) and ha.archived_at is null and ha.due_at > now() - interval '1 day'
      union all
      select 'test', act.id, t.id, aa.id, aa.class_id, t.title, null, t.kind::text, aa.opens_at, aa.closes_at,
             (select coalesce(sum(coalesce(i.draw_count, 1)), 0)::int from public.assessment_items i where i.assessment_id = t.id)
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
        join public.activities act on act.assessment_id = t.id
       where (aa.teacher_id = v_uid and not coalesce(aa.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or aa.class_id = any (private.home_class_ids())) and aa.archived_at is null
         and (aa.closes_at > now() - interval '1 day' or aa.closes_at is null
              or exists (select 1 from public.assessment_attempts x
                          where x.assignment_id = aa.id and x.status = 'in_progress' and not x.practice
                            and x.paused_at is null and x.deadline_at > now())
              or exists (select 1 from public.assessment_student_settings s
                          where s.assignment_id = aa.id and s.closes_at > now() and s.opens_at < now() + interval '1 day'))
    )
    select i.kind, i.activity_id, i.item_id, i.assignment_id, co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name), i.title, i.lab_id,
           i.test_kind, i.opens_at, i.due_at, i.questions, n.total, n.done, n.working,
           case when n.working > 0 then l.name end, case when n.working > 0 then l.at end,
           case when i.kind = 'test' then (select coalesce(d.due_at, d.closes_at) from public.assessment_assignments d where d.id = i.assignment_id) end,
           case when i.kind = 'test' then (
             select jsonb_agg(distinct jsonb_build_object('opens_at', s.opens_at, 'due_at', coalesce(s.due_at, s.closes_at), 'closes_at', s.closes_at))
               from public.assessment_student_settings s
               join public.class_enrollments oe on oe.class_id = s.class_id and oe.student_id = s.student_id and oe.status = 'active'
               join public.assessment_assignments oa on oa.id = s.assignment_id
              where s.assignment_id = i.assignment_id and s.closes_at > now() and s.opens_at < now() + interval '1 day'
                and not private.is_test_student(s.student_id)
                and private.is_given(s.assignment_id, s.student_id)
                and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = s.student_id)
                and not exists (select 1 from public.assessment_attempts x
                                 where x.assignment_id = s.assignment_id and x.student_id = s.student_id and x.status <> 'in_progress' and not x.practice and x.started_at >= s.opens_at)
                and (oa.attempts_allowed is null
                     or private.test_attempts_used(s.assignment_id, s.student_id) < greatest(oa.attempts_allowed, s.attempts_allowed)
                     or exists (select 1 from public.assessment_attempts x
                                 where x.assignment_id = s.assignment_id and x.student_id = s.student_id and x.status = 'in_progress' and not x.practice))) end
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null and co.school_id <> all ((select private.schools_aside())::uuid[]) and co.school_year = private.current_school_year()
      cross join lateral (
        select count(*)::int as total,
               (count(*) filter (where case i.kind
                  when 'practice' then exists (select 1 from public.assignment_progress p where p.assignment_id = i.assignment_id and p.student_id = e.student_id and p.current_pct >= 100)
                  when 'lab' then exists (select 1 from public.lab_attempts x where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'handed_in')
                  when 'handin' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)
                  when 'video' then coalesce((select case when s.total > 0 then s.finished_at is not null else vp.completed_at is not null end
                                                from private.video_scores(i.assignment_id, e.student_id, null) s
                                                left join public.video_progress vp on vp.assignment_id = i.assignment_id and vp.student_id = e.student_id), false)
                  else exists (select 1 from public.assessment_attempts x
                                where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status <> 'in_progress' and not x.practice)
                       and not exists (select 1 from public.assessment_attempts x
                                        where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)
                end))::int as done,
               (count(*) filter (where i.kind = 'test' and exists (
                  select 1 from public.assessment_attempts x
                   where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)))::int as working
          from public.class_enrollments e
         where e.class_id = i.class_id and e.status = 'active' and not private.is_test_student(e.student_id)
           and private.is_given(i.assignment_id, e.student_id)
           and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = e.student_id)
           and not (i.kind = 'video' and exists (select 1 from public.video_student_settings vs
                                                  where vs.assignment_id = i.assignment_id and vs.student_id = e.student_id and vs.excused))) n
      left join lateral (
        select pr.display_name as name, ev.occurred_at as at
          from public.assessment_events ev
          join public.assessment_attempts x on x.id = ev.attempt_id and x.status = 'in_progress' and not x.practice
          join public.profiles pr on pr.id = ev.student_id
         where i.kind = 'test' and ev.assignment_id = i.assignment_id and ev.kind = 'left' and ev.occurred_at > now() - interval '1 hour'
           and not private.is_test_student(ev.student_id)
           and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
         order by ev.id desc limit 1) l on true
     order by coalesce(i.due_at, i.opens_at), i.title, 8, i.assignment_id;
end;
$$;

create or replace function public.teacher_day()
returns TABLE(course_id uuid, course_name text, class_id uuid, period text, students integer, has_times boolean, meets boolean, starts_at timestamp with time zone, ends_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name),
           (select count(*)::int from public.class_enrollments e where e.class_id = c.id and e.status = 'active' and not private.is_test_student(e.student_id)),
           t.has_times, m.starts_at is not null, m.starts_at, m.ends_at
      from public.classes c
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_id <> all ((select private.schools_aside())::uuid[]) and co.school_year = private.current_school_year()
      left join public.school_periods sp on sp.id = c.school_period_id
      left join public.school_calendars sc on sc.id = sp.school_calendar_id
      cross join lateral (select sp.id is not null
                                 and exists (select 1 from public.day_type_times x where x.school_period_id = sp.id)
                                 and exists (select 1 from public.school_days d where d.school_calendar_id = sc.id) as has_times) t
      left join lateral (
        select dt.starts_at, dt.ends_at
          from (select (dt0.on_date + x.starts_at) at time zone sc.time_zone as starts_at, (dt0.on_date + x.ends_at) at time zone sc.time_zone as ends_at
                  from (select (now() at time zone sc.time_zone)::date as on_date) dt0
                  cross join lateral private.day_times(private.school_day_type(sc.id, dt0.on_date), dt0.on_date) x
                 where x.school_period_id = sp.id) dt
         where t.has_times
         limit 1) m on true
     where (c.teacher_id = v_uid and not coalesce(c.id = any ((select private.given_away_class_ids())::uuid[]), false) or c.id = any (private.shared_class_ids())) and c.archived_at is null
     order by m.starts_at nulls last, 4, co.name, c.id;
end;
$$;

create or replace function public.my_moved_classes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'course_id', co.id, 'name', co.name, 'from', f.display_name, 'by', b.display_name, 'at', m.at,
             'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                           from public.classes c where c.course_id = co.id and c.archived_at is null),
             'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                           where c.course_id = co.id and c.archived_at is null and not private.is_test_student(e.student_id)),
             'next_test', (select jsonb_build_object('title', t.title, 'at', aa.opens_at)
                             from public.classes c join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null and aa.opens_at > now()
                             join public.assessments t on t.id = aa.assessment_id
                            where c.course_id = co.id and c.archived_at is null order by aa.opens_at, t.title limit 1))
             order by lower(co.name), co.id)
      from public.class_moves m
      join public.courses co on co.id = m.course_id
      left join public.profiles f on f.id = m.from_id
      left join public.profiles b on b.id = m.moved_by
     where m.to_id = v_uid and co.school_id <> all ((select private.schools_aside())::uuid[]) and m.undone_at is null and m.seen_at is null and private.main_teacher(co.id) = v_uid
       and m.id = (select max(n.id) from public.class_moves n where n.course_id = m.course_id)), '[]'::jsonb);
end;
$$;

create or replace function public.my_shared_classes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'course_id', co.id, 'name', co.name, 'subject', co.subject, 'school_year', co.school_year, 'color', co.color, 'archived_at', co.archived_at,
             'owner_id', co.teacher_id, 'main', pr.display_name, 'role', s.role, 'all_periods', s.all_periods, 'last_day', s.last_day,
             'work_on_home', s.work_on_home, 'told', s.told_at is not null, 'added_by', ab.display_name,
             'periods', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', coalesce(nullif(btrim(c.section), ''), c.name), 'archived_at', c.archived_at,
                                                    'students', (select count(*) from public.class_enrollments e where e.class_id = c.id and e.status = 'active'
                                                                    and not private.is_test_student(e.student_id)))
                                                   order by c.section, c.id)
                                    from public.classes c
                                   where c.course_id = co.id and c.id in (select p.class_id from private.staff_periods(v_uid) p)), '[]'::jsonb))
             order by co.name, co.id)
      from public.class_staff s
      join public.courses co on co.id = s.course_id
      join public.profiles pr on pr.id = private.main_teacher(co.id)
      left join public.profiles ab on ab.id = s.added_by
     where s.teacher_id = v_uid and co.school_id <> all ((select private.schools_aside())::uuid[]) and s.id in (select p.staff_id from private.staff_periods(v_uid) p)), '[]'::jsonb);
end;
$$;

-- A person's day, when no calendar of theirs says: their school's.
create function private.person_time_zone(p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select sc.time_zone from public.school_calendars sc where sc.teacher_id = p_user_id
                    order by (sc.school_id = private.school_in_use(p_user_id)) desc nulls last, sc.school_year desc limit 1),
                  (select s.time_zone from public.schools s where s.id = private.school_in_use(p_user_id)), 'America/Los_Angeles');
$$;

create or replace function private.course_time_zone(p_course_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select sc.time_zone from public.courses co
       join public.school_calendars sc on sc.teacher_id = co.teacher_id and sc.school_id = co.school_id and sc.school_year = co.school_year
      where co.id = p_course_id
      limit 1),
    (select s.time_zone from public.schools s where s.id = private.course_school(p_course_id)), 'America/Los_Angeles');
$$;

create or replace function private.star_school_day(p_course_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select (clock_timestamp() at time zone coalesce(
            (select sc.time_zone from public.courses co
               join public.school_calendars sc
                 on sc.teacher_id = co.teacher_id and sc.school_year = co.school_year and sc.school_id = co.school_id
              where co.id = p_course_id
              limit 1),
            (select s.time_zone from public.schools s where s.id = private.course_school(p_course_id)), 'America/Los_Angeles'))::date;
$$;

create or replace function public.my_no_school_days(p_from date, p_to date)
returns TABLE(day date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 100 then
    raise exception 'mastery_lab: choose up to 100 days' using errcode = '22023';
  end if;
  return query
    with cals as (
      select distinct sc.id, sc.first_day, sc.last_day
        from public.class_enrollments e
        join public.classes cl on cl.id = e.class_id
        join public.courses co on co.id = cl.course_id
        join public.school_calendars sc on sc.teacher_id = co.teacher_id and sc.school_year = co.school_year and sc.school_id = co.school_id
       where e.student_id = v_uid and e.status = 'active'
         and sc.first_day is not null and sc.last_day is not null
         and exists (select 1 from public.school_days sd where sd.school_calendar_id = sc.id)
    ), days as (
      select d::date as day
        from generate_series(p_from, p_to, interval '1 day') d
       where extract(isodow from d) <= 5
    )
    select days.day
      from days
     where exists (select 1 from cals where days.day between cals.first_day and cals.last_day)
       and not exists (
         select 1 from cals
          where days.day between cals.first_day and cals.last_day
            and private.school_day_type(cals.id, days.day) is not null)
     order by days.day;
end;
$$;

create or replace function private.points_back_until(p_teacher_id uuid, p_out timestamp with time zone, p_from timestamp with time zone, p_days integer)
returns timestamp with time zone
language sql
stable
set search_path = ''
as $$
  select case when p_days is not null then
           ((greatest(p_out, p_from) at time zone z.tz)::date + p_days + time '23:59') at time zone z.tz end
    from (select private.person_time_zone(p_teacher_id) as tz) z;
$$;

create or replace function public.my_file_cleanups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', d.day, 'pictures', d.pictures, 'files', d.files, 'bytes', d.bytes) order by d.day desc)
      from (select (c.removed_at at time zone private.person_time_zone(v_uid))::date as day,
                   count(*) filter (where c.kind = 'picture') as pictures,
                   count(*) filter (where c.kind = 'file') as files,
                   sum(c.bytes) as bytes
              from public.file_cleanups c
             where c.teacher_id = v_uid
             group by 1
             order by 1 desc
             limit 5) d), '[]'::jsonb);
end;
$$;

create or replace function public.calendars_to_sync(p_key text)
returns TABLE(id uuid, google_calendar_id text, school_year text, first_day date, last_day date, day_titles text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  return query
  select c.id, c.google_calendar_id, c.school_year, c.first_day, c.last_day,
         coalesce((select array_agg(d.title order by d.title) from public.day_types d where d.school_calendar_id = c.id), '{}')
           || c.extra_day_titles
    from public.school_calendars c
   where c.source = 'google'
     and c.school_year = private.school_year_for((now() at time zone c.time_zone)::date)
   order by c.synced_at nulls first, c.id
   limit 500;
end;
$$;

create or replace function private.test_next_attempt_at(p_assignment_id uuid, p_student_id uuid)
returns timestamp with time zone
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_aa   public.assessment_assignments;
  v_last timestamptz;
  v_cal  uuid;
  v_tz   text;
  v_day  date;
  v_next date;
begin
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id;
  if v_aa.id is null or v_aa.attempt_wait = 'none'
     or (p_student_id is distinct from (select auth.uid()) and not private.may_see_class(v_aa.class_id)
         and (select auth.uid()) is not null) then
    return null;
  end if;
  select max(at.submitted_at) into v_last from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = p_student_id and not at.practice and at.status <> 'in_progress';
  if v_last is null then
    return null;
  end if;
  if v_aa.attempt_wait = 'hour' then
    return v_last + interval '1 hour';
  end if;
  v_cal := private.class_calendar(v_aa.class_id);
  v_tz := coalesce((select sc.time_zone from public.school_calendars sc where sc.id = v_cal),
                   private.person_time_zone(v_aa.teacher_id));
  v_day := (v_last at time zone v_tz)::date + 1;
  if v_cal is not null then
    select min(d::date) into v_next
      from generate_series(v_day, v_day + 60, interval '1 day') d
     where private.school_day_type(v_cal, d::date) is not null;
    v_day := coalesce(v_next, v_day);
  end if;
  return v_day::timestamp at time zone v_tz;
end;
$$;

create or replace function private.apply_import_grades(p_import_id uuid, p_teacher_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_import public.course_imports;
  v_setup  jsonb;
  v_course uuid;
  v_cat    jsonb;
  v_id     uuid;
  v_name   text;
  v_at     integer;
  v_fresh  boolean;
  v_new    integer := 0;
  v_joined integer := 0;
  v_items  integer := 0;
  v_due    integer := 0;
  v_late   boolean := false;
  v_map    jsonb := '{}'::jsonb;
  v_tz     text;
begin
  select * into v_import from public.course_imports i where i.id = p_import_id and i.teacher_id = p_teacher_id;
  if v_import.id is null then
    perform private.deny();
  end if;
  v_setup := v_import.grade_setup;
  v_course := v_import.course_id;
  if v_setup is null then
    return;
  end if;
  perform private.lock_own_course(v_course, p_teacher_id);

  -- Categories.
  select coalesce(max(g.position), 0), count(*) = 0 into v_at, v_fresh from public.gradebook_categories g where g.course_id = v_course;
  for v_cat in select c.v from jsonb_array_elements(v_setup -> 'categories') with ordinality as c(v, n)
                where (c.v ->> 'include')::boolean order by c.n loop
    v_name := left(btrim(regexp_replace(v_cat ->> 'name', '\s+', ' ', 'g')), 60);
    select g.id into v_id from public.gradebook_categories g
     where g.course_id = v_course and (g.id::text = v_cat ->> 'existing_id' or lower(btrim(g.name)) = lower(v_name))
     order by (g.id::text = v_cat ->> 'existing_id') desc nulls last limit 1;
    if v_id is not null then
      v_joined := v_joined + 1;
    elsif (select count(*) from public.gradebook_categories g where g.course_id = v_course) < 20 and v_name <> '' and lower(v_name) <> 'not graded' then
      v_at := v_at + 1;
      insert into public.gradebook_categories (teacher_id, course_id, name, weight, position, drop_lowest)
      values (p_teacher_id, v_course, v_name, (v_cat ->> 'weight')::numeric, v_at, least(20, greatest(0, coalesce((v_cat ->> 'drop')::integer, 0))))
      returning id into v_id;
      v_new := v_new + 1;
    end if;
    if v_id is not null then
      v_map := v_map || jsonb_build_object(v_cat ->> 'source_id', v_id);
    end if;
  end loop;
  if v_fresh and v_new > 0 then
    update public.courses c set weighted_categories = (v_setup ->> 'weighted')::boolean
     where c.id = v_course and c.weighted_categories is distinct from (v_setup ->> 'weighted')::boolean;
  end if;

  update public.activities a set category_id = (v_map ->> (x.grade ->> 'group'))::uuid
    from private.import_graded_items(p_import_id) x
   where a.id = x.activity_id and (x.grade ->> 'counts')::boolean and v_map ? (x.grade ->> 'group');
  get diagnostics v_items = row_count;

  -- Points. An assessment's are its questions'.
  if (v_setup ->> 'use_points')::boolean then
    update public.activities a set points = (x.grade ->> 'points')::numeric
      from private.import_graded_items(p_import_id) x
     where a.id = x.activity_id and x.kind = 'practice' and (x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000;
    update public.hand_ins h set points = (x.grade ->> 'points')::numeric, updated_at = now()
      from private.import_graded_items(p_import_id) x
     where h.id = x.result_id and x.kind = 'hand_in' and (x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000;
    update public.course_import_items i set notes = i.notes || '[{"code": "no-points"}]'::jsonb
      from private.import_graded_items(p_import_id) x
     where i.id = x.item_id and x.kind = 'hand_in' and not coalesce((x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000, false);
    update public.course_import_items i
       set notes = i.notes || jsonb_build_array(jsonb_build_object('code', 'points-differ', 'count', private.item_points(x.activity_id), 'total', x.grade -> 'points'))
      from private.import_graded_items(p_import_id) x
     where i.id = x.item_id and x.kind = 'assessment' and (x.grade ->> 'points')::numeric > 0
       and private.item_points(x.activity_id) <> (x.grade ->> 'points')::numeric;
  end if;

  -- Due dates, moved by whole weeks if the teacher chose that: the same time
  -- of day where the teacher is.
  if (v_setup ->> 'use_due')::boolean then
    v_tz := private.person_time_zone(p_teacher_id);
    update public.canvas_links l
       set due_at = ((x.grade ->> 'dueAt')::timestamptz at time zone v_tz + make_interval(days => v_import.date_shift_days)) at time zone v_tz
      from private.import_graded_items(p_import_id) x
     where l.course_id = v_course and l.kind = x.kind and l.source_id = x.source_id and l.target_id = x.result_id
       and x.grade ->> 'dueAt' is not null;
    get diagnostics v_due = row_count;
  end if;

  -- The late policy, through the same two steps as Class settings.
  if (v_setup ->> 'use_late')::boolean and jsonb_typeof(v_setup -> 'late') = 'object' then
    if public.save_late_policy_draft(v_course, v_setup -> 'late') -> 'pending' = 'true'::jsonb then
      perform public.apply_late_policy(v_course);
    end if;
    v_late := true;
  end if;

  update public.course_imports i
     set grade_setup = v_setup || jsonb_build_object('made', jsonb_build_object(
           'new', v_new, 'joined', v_joined, 'items', v_items, 'due', v_due, 'late', v_late))
   where i.id = p_import_id;
end;
$$;

create or replace function private.copy_course(p_from_id uuid, p_course_id uuid, p_unit_ids uuid[] DEFAULT NULL::uuid[], p_with_dates boolean DEFAULT true, p_activity_ids uuid[] DEFAULT NULL::uuid[])
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_from   public.courses;
  v_to     public.courses;
  v_copy   uuid;
  v_whole  boolean := p_unit_ids is null and p_activity_ids is null;
  v_empty  boolean;
  v_days   integer;
  v_zone   text;
  v_dated  integer := 0;
  v_undated integer := 0;
  v_unit   uuid;
  v_pos    integer;
  v_id     uuid;
  r        record;
  v_result jsonb;
begin
  if p_from_id = p_course_id then
    raise exception 'mastery_lab: choose a different class to copy from' using errcode = '22023';
  end if;
  -- Both in id order, so two copies can't deadlock.
  perform 1 from public.courses co where co.id in (p_from_id, p_course_id) order by co.id for no key update;
  select * into v_from from public.courses co where co.id = p_from_id;
  select * into v_to from public.courses co where co.id = p_course_id;
  v_uid := v_to.teacher_id;
  if v_from.id is null or v_to.id is null then
    perform private.deny();
  end if;
  if v_to.closed_at is not null or v_to.archived_at is not null then
    raise exception 'mastery_lab: that class is closed' using errcode = '55000';
  end if;
  if p_activity_ids is not null and (cardinality(p_activity_ids) = 0
       or exists (select 1 from unnest(p_activity_ids) x(id) where not exists (select 1 from public.activities a where a.id = x.id and a.course_id = v_from.id))) then
    raise exception 'mastery_lab: choose something to copy' using errcode = '22023';
  end if;
  if p_unit_ids is not null and (cardinality(p_unit_ids) = 0
       or exists (select 1 from unnest(p_unit_ids) x(id) where not exists (select 1 from public.units u where u.id = x.id and u.course_id = v_from.id))) then
    raise exception 'mastery_lab: choose at least one unit' using errcode = '22023';
  end if;
  -- Pressed twice: the first copy is the answer.
  select k.result || jsonb_build_object('copy_id', k.id) into v_result from public.class_copies k
   where k.course_id = v_to.id and k.from_id = v_from.id and k.whole = v_whole and k.undone_at is null and k.created_at > now() - interval '30 seconds'
     and (v_whole or ((k.result -> 'unit_ids') is not distinct from coalesce(to_jsonb(p_unit_ids), 'null'::jsonb)
                      and (k.result -> 'activity_ids') is not distinct from coalesce(to_jsonb(p_activity_ids), 'null'::jsonb))) limit 1;
  if v_result is not null then
    return v_result;
  end if;

  v_empty := not exists (select 1 from public.activities a where a.course_id = v_to.id) and not exists (select 1 from public.gradebook_categories g where g.course_id = v_to.id);
  v_zone := coalesce((select t.time_zone from public.term_dates t where t.school_id = v_to.school_id and t.school_year = v_to.school_year and t.course_id is null),
                     (select s.time_zone from public.schools s where s.id = v_to.school_id));
  -- Whole weeks, so a Monday stays a Monday.
  v_days := case when p_with_dates then round((private.class_starts_on(v_to.id) - private.class_starts_on(v_from.id)) / 7.0)::integer * 7 end;
  insert into public.class_copies (teacher_id, from_id, course_id, whole, with_dates, before)
  values (v_uid, v_from.id, v_to.id, v_whole, p_with_dates, case when v_whole and v_empty then private.course_choices(v_to) end)
  returning id into v_copy;

  -- Categories by name: every graded thing needs one. New ones in a class that already has some start at 0%.
  for r in select g.* from public.gradebook_categories g where g.course_id = v_from.id order by g.position loop
    select g.id into v_id from public.gradebook_categories g where g.course_id = v_to.id and lower(btrim(g.name)) = lower(btrim(r.name)) order by g.position limit 1;
    if v_id is not null then
      insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept) values (v_copy, 'category', r.id, v_id, true);
    elsif v_whole or v_empty or exists (select 1 from public.activities a where a.category_id = r.id and (a.unit_id = any (p_unit_ids) or a.id = any (p_activity_ids))) then
      insert into public.gradebook_categories (teacher_id, course_id, name, weight, drop_lowest, position)
      values (v_uid, v_to.id, r.name, case when v_empty then r.weight else 0 end, case when v_empty then r.drop_lowest else 0 end,
              coalesce((select max(g.position) from public.gradebook_categories g where g.course_id = v_to.id), 0) + 1)
      returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'category', r.id, v_id);
    end if;
  end loop;

  if v_whole and v_empty then
    perform private.set_course_choices(v_to.id, private.course_choices(v_from));
    insert into public.course_defaults (course_id, teacher_id, kind, settings)
    select v_to.id, v_uid, d.kind,
           d.settings || case when d.settings ->> 'category_id' is not null
                              then jsonb_build_object('category_id', private.copied(v_copy, 'category', (d.settings ->> 'category_id')::uuid)) else '{}'::jsonb end
      from public.course_defaults d where d.course_id = v_from.id
    on conflict (course_id, kind) do nothing;
    insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent, late_interval, lowest_percent, applied_at, applied_by)
    select v_to.id, v_uid, l.missing_on, l.missing_percent, l.late_on, l.late_percent, l.late_interval, l.lowest_percent, now(), v_uid
      from public.course_late_policy l where l.course_id = v_from.id and l.applied_at is not null
    on conflict (course_id) do nothing;
  end if;
  if v_whole then
    insert into public.course_syllabi (course_id, teacher_id, body_html, body_text, visible, show_grading, show_late, show_units)
    select v_to.id, v_uid, y.body_html, y.body_text, false, y.show_grading, y.show_late, y.show_units
      from public.course_syllabi y where y.course_id = v_from.id
    on conflict (course_id) do nothing;
    for r in select x.id from public.rubrics x where x.course_id = v_from.id and x.archived_at is null order by x.created_at, x.id loop
      perform private.copy_rubric_in(v_copy, r.id, v_to.id);
    end loop;
  end if;

  -- Units first, then their skills, then their work, so a practice finds its skills where they belong.
  v_pos := coalesce((select max(u.position) from public.units u where u.course_id = v_to.id), 0);
  for r in select u.* from public.units u where u.course_id = v_from.id and (v_whole or u.id = any (p_unit_ids)) order by u.position loop
    v_pos := v_pos + 1;
    insert into public.units (course_id, teacher_id, title, position, hidden, overview_html, overview_text)
    values (v_to.id, v_uid, r.title, v_pos, true, r.overview_html, r.overview_text) returning id into v_unit;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'unit', r.id, v_unit);
  end loop;
  -- One thing goes in the unit with the same name, or a new hidden one, so it's where the teacher will look.
  for r in select distinct u.id, u.title, u.position from public.activities a join public.units u on u.id = a.unit_id where a.id = any (p_activity_ids) order by u.position loop
    select u.id into v_unit from public.units u where u.course_id = v_to.id and lower(btrim(u.title)) = lower(btrim(r.title)) order by u.position limit 1;
    v_id := v_unit;
    if v_unit is null then
      v_pos := v_pos + 1;
      insert into public.units (course_id, teacher_id, title, position, hidden) values (v_to.id, v_uid, r.title, v_pos, true) returning id into v_unit;
    end if;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept) values (v_copy, 'unit', r.id, v_unit, v_id is not null);
  end loop;
  for r in
    select x.id, x.unit_id from (
      select lo.id, lo.unit_id, lo.position from public.learning_objectives lo where lo.course_id = v_from.id and lo.kind = 'skill' and lo.archived_at is null
      union all
      select h.objective_id, h.unit_id, h.position from public.course_shared_skills h join public.learning_objectives lo on lo.id = h.objective_id
       where h.course_id = v_from.id and lo.archived_at is null) x
      left join public.units u on u.id = x.unit_id
     where v_whole or x.unit_id = any (p_unit_ids)
     order by u.position nulls last, x.position, x.id
  loop
    perform private.copy_skill_in(v_copy, r.id, v_to.id, private.copied(v_copy, 'unit', r.unit_id));
  end loop;
  for r in
    select a.id, a.kind, a.unit_id from public.activities a left join public.units u on u.id = a.unit_id
     where a.course_id = v_from.id and (v_whole or a.unit_id = any (p_unit_ids) or a.id = any (p_activity_ids))
     order by u.position nulls last, a.position, a.id
  loop
    v_id := private.copy_activity(v_copy, r.id, v_to.id, private.copied(v_copy, 'unit', r.unit_id), v_days);
  end loop;
  -- On its own, a page or a note waits for the teacher to show it, even in a unit students see.
  if p_activity_ids is not null then
    update public.resources x set visible = false from public.class_copy_items i where i.copy_id = v_copy and i.kind = 'resource' and x.id = i.target_id and x.visible;
    update public.unit_notes x set visible = false from public.class_copy_items i where i.copy_id = v_copy and i.kind = 'note' and x.id = i.target_id and x.visible;
  end if;
  -- A question saved for a test last year was in practice by the end of it. If a skill can't do without, it stays in practice.
  delete from public.assessment_question_holds h
   using public.class_copy_items i, public.questions q
   where i.copy_id = v_copy and i.kind = 'question' and i.target_id = h.question_id and q.id = h.question_id
     and exists (select 1 from public.assessment_question_holds o where o.question_id = i.source_id and o.released_at is not null)
     and not private.objective_pool_ok(q.objective_id)
     and exists (select 1 from public.review_objectives ro where ro.objective_id = q.objective_id);
  -- "Put with" links between a resource and other work, when both came.
  insert into public.resource_links (resource_id, activity_id, teacher_id, position)
  select ri.target_id, ai.target_id, v_uid, l.position
    from public.resource_links l
    join public.class_copy_items ri on ri.copy_id = v_copy and ri.kind = 'resource' and ri.source_id = l.resource_id
    join public.class_copy_items ai on ai.copy_id = v_copy and ai.kind = 'activity' and ai.source_id = l.activity_id
  on conflict do nothing;

  for r in select i.source_id, i.target_id, a.kind from public.class_copy_items i join public.activities a on a.id = i.source_id
            where i.copy_id = v_copy and i.kind = 'activity' and a.kind in ('practice', 'test', 'video', 'handin', 'lab') loop
    if p_with_dates and private.copy_dates(r.source_id, r.target_id, v_days, v_zone) then
      v_dated := v_dated + 1;
    else
      v_undated := v_undated + 1;
    end if;
  end loop;

  if p_with_dates then
    for r in select d.* from public.course_dates d join public.class_copy_items i on i.copy_id = v_copy and i.kind = 'unit' and not i.kept and p_activity_ids is null and i.source_id = d.unit_id loop
      insert into public.course_dates (teacher_id, unit_id, title, note) values (v_uid, private.copied(v_copy, 'unit', r.unit_id), r.title, r.note) returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'date', r.id, v_id);
      insert into public.course_date_periods (date_id, class_id, on_date)
      select v_id, c.id, coalesce(
               (select p.on_date from public.course_date_periods p join public.classes k on k.id = p.class_id where p.date_id = r.id and lower(coalesce(k.section, '')) = lower(coalesce(c.section, '')) limit 1),
               (select min(p.on_date) from public.course_date_periods p where p.date_id = r.id)) + v_days
        from public.classes c where c.course_id = v_to.id and c.archived_at is null
         and exists (select 1 from public.course_date_periods p where p.date_id = r.id);
    end loop;
  end if;
  if v_whole then
    for r in select distinct p.id, p.title, p.body_html, p.shows_for, p.created_at from public.class_posts p
               join public.class_post_periods pp on pp.post_id = p.id join public.classes c on c.id = pp.class_id
              where c.course_id = v_from.id order by p.created_at, p.id loop
      insert into public.class_posts (teacher_id, title, body_html, shows_for) values (v_uid, r.title, r.body_html, r.shows_for) returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'post', r.id, v_id);
      insert into public.class_post_periods (post_id, class_id, teacher_id) select v_id, c.id, v_uid from public.classes c where c.course_id = v_to.id and c.archived_at is null;
    end loop;
  end if;
  perform private.renumber_skills(v_to.id, null);
  -- The files it shows, also those of the teacher the class was handed over from.
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select u.file_id, u.item_kind, i.target_id, v_uid
    from public.class_copy_items i
    join public.content_file_uses u on u.item_id = i.source_id
     and u.item_kind = case i.kind when 'practice' then 'review' when 'test' then 'assessment' when 'handin' then 'hand_in' else i.kind end
   where i.copy_id = v_copy and not i.kept
  union
  select u.file_id, u.item_kind, y.id, v_uid
    from public.course_syllabi y
    join public.course_syllabi f on f.course_id = v_from.id and f.body_html = y.body_html
    join public.content_file_uses u on u.item_kind = 'syllabus' and u.item_id = f.id
   where v_whole and y.course_id = v_to.id
  on conflict do nothing;

  v_result := (select jsonb_build_object(
      'units', count(*) filter (where i.kind = 'unit' and not i.kept), 'items', count(*) filter (where i.kind = 'activity'),
      'questions', count(*) filter (where i.kind = 'question' and not i.kept), 'news', count(*) filter (where i.kind = 'post'),
      'dated', v_dated, 'undated', v_undated, 'unit_ids', to_jsonb(p_unit_ids), 'activity_ids', to_jsonb(p_activity_ids),
      'unit_id', (select u.target_id from public.class_copy_items u where u.copy_id = v_copy and u.kind = 'unit' and p_activity_ids is not null limit 1))
      from public.class_copy_items i where i.copy_id = v_copy);
  update public.class_copies k set result = v_result where k.id = v_copy;
  return v_result || jsonb_build_object('copy_id', v_copy);
end;
$$;

create or replace function public.save_school_calendar(p_school_year text, p_source text, p_google_calendar_id text, p_time_zone text, p_first_day date DEFAULT NULL::date, p_last_day date DEFAULT NULL::date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_old public.school_calendars;
  v_id  uuid;
  v_gid text := nullif(btrim(coalesce(p_google_calendar_id, '')), '');
begin
  if p_school_year is null or p_school_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'mastery_lab: a school year like 2026-27' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('google', 'manual') then
    raise exception 'mastery_lab: unknown calendar source' using errcode = '22023';
  end if;
  -- A Google Calendar ID, or (new) a school website's calendar link: https,
  -- no user:password@, at most 300 characters (the column's limit). The app
  -- fetches a link only under lib/safe-fetch.ts's rules.
  if p_source = 'google' and (v_gid is null or (v_gid !~ '^[^\s/?#]{1,200}@[^\s/?#]{1,100}$'
                                                and v_gid !~ '^https://[^\s/?#@]+(/[^\s]*)?$')) then
    raise exception 'mastery_lab: that doesn''t look like a Calendar ID or a calendar link' using errcode = '22023';
  end if;
  if not private.valid_time_zone(p_time_zone) then
    raise exception 'mastery_lab: unknown time zone' using errcode = '22023';
  end if;
  if p_first_day is not null and p_last_day is not null and p_first_day > p_last_day then
    raise exception 'mastery_lab: the first day of school must be before the last' using errcode = '22023';
  end if;

  select * into v_old from public.school_calendars c where c.teacher_id = v_uid and c.school_id = private.my_school() and c.school_year = p_school_year for update;
  if v_old.id is null then
    insert into public.school_calendars (teacher_id, school_year, source, google_calendar_id, time_zone, first_day, last_day)
    values (v_uid, p_school_year, p_source, case when p_source = 'google' then v_gid end, p_time_zone, p_first_day, p_last_day)
    returning id into v_id;
    return v_id;
  end if;

  if (p_source = 'google') is distinct from (v_old.source = 'google')
     or (p_source = 'google' and v_gid is distinct from v_old.google_calendar_id) then
    delete from public.school_days d where d.school_calendar_id = v_old.id and d.source = 'calendar';
    update public.school_calendars c
       set synced_at = null, sync_error = null, sync_failed_since = null, ignored_events = '[]'::jsonb
     where c.id = v_old.id;
  end if;
  update public.school_calendars c
     set source = p_source, google_calendar_id = case when p_source = 'google' then v_gid end,
         time_zone = p_time_zone,
         first_day = coalesce(p_first_day, c.first_day), last_day = coalesce(p_last_day, c.last_day)
   where c.id = v_old.id;
  return v_old.id;
end;
$$;

create or replace function public.copy_last_year_calendar(p_school_year text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_prev public.school_calendars;
  v_id   uuid;
begin
  if p_school_year is null or p_school_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'mastery_lab: a school year like 2026-27' using errcode = '22023';
  end if;
  if exists (select 1 from public.school_calendars c where c.teacher_id = v_uid and c.school_id = private.my_school() and c.school_year = p_school_year) then
    raise exception 'mastery_lab: that year already has a school calendar' using errcode = '23505';
  end if;
  select * into v_prev from public.school_calendars c
   where c.teacher_id = v_uid and c.school_id = private.my_school() and c.school_year < p_school_year
   order by c.school_year desc limit 1;
  if v_prev.id is null then
    raise exception 'mastery_lab: no earlier school calendar to copy' using errcode = '22023';
  end if;
  insert into public.school_calendars (teacher_id, school_year, source, google_calendar_id, time_zone, extra_day_titles)
  values (v_uid, p_school_year, v_prev.source, v_prev.google_calendar_id, v_prev.time_zone, v_prev.extra_day_titles)
  returning id into v_id;
  insert into public.school_periods (school_calendar_id, name, position)
  select v_id, sp.name, sp.position from public.school_periods sp where sp.school_calendar_id = v_prev.id;
  insert into public.day_types (school_calendar_id, title, times_set_at, color, in_use)
  select v_id, d.title, d.times_set_at, d.color, false from public.day_types d where d.school_calendar_id = v_prev.id;
  perform private.set_day_type_parents(v_id);
  insert into public.day_type_time_sets (day_type_id, weekdays)
  select nd.id, s.weekdays
    from public.day_type_time_sets s
    join public.day_types od on od.id = s.day_type_id and od.school_calendar_id = v_prev.id
    join public.day_types nd on nd.school_calendar_id = v_id and nd.title = od.title;
  insert into public.day_type_times (day_type_id, set_id, school_period_id, starts_at, ends_at)
  select nd.id, ns.id, nsp.id, t.starts_at, t.ends_at
    from public.day_type_times t
    join public.day_type_time_sets os on os.id = t.set_id
    join public.day_types od on od.id = os.day_type_id and od.school_calendar_id = v_prev.id
    join public.day_types nd on nd.school_calendar_id = v_id and nd.title = od.title
    join public.day_type_time_sets ns on ns.day_type_id = nd.id and ns.weekdays = os.weekdays
    join public.school_periods osp on osp.id = t.school_period_id
    join public.school_periods nsp on nsp.school_calendar_id = v_id and nsp.name = osp.name;
  return v_id;
end;
$$;

create policy one_school_at_a_time on public.school_calendars as restrictive for select to authenticated
  using (school_id <> all ((select private.schools_aside())::uuid[]));

create or replace function public.send_help(p_kind text, p_body text, p_page_path text, p_page_title text, p_browser text, p_screen text, p_picture_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_teacher uuid;
  v_sender  uuid;
  v_role    text;
  v_id      uuid;
begin
  if p_kind is null or p_kind not in ('broken', 'confusing', 'idea') then
    raise exception 'mastery_lab: unknown kind of message' using errcode = '22023';
  end if;
  if coalesce(btrim(p_body), '') = '' then
    raise exception 'mastery_lab: write a few words first' using errcode = '22023';
  end if;
  if char_length(btrim(p_body)) > 2000 then
    raise exception 'mastery_lab: a message can be up to 2,000 characters' using errcode = '22023';
  end if;
  if p_picture_path is not null
     and (split_part(p_picture_path, '/', 1) <> v_uid::text
          or not exists (select 1 from storage.objects o where o.bucket_id = 'help-pictures' and o.name = p_picture_path)) then
    perform private.deny();
  end if;
  -- Student view: it's from the teacher.
  select ts.teacher_id into v_teacher from public.test_students ts where ts.student_id = v_uid;
  v_sender := coalesce(v_teacher, v_uid);
  perform pg_advisory_xact_lock(hashtextextended('help:' || v_sender::text, 0));
  if (select count(*) from public.help_notes n where n.sender_id = v_sender and n.created_at > now() - interval '1 day') >= 20 then
    raise exception 'mastery_lab: that''s 20 messages today, the most in a day; try again tomorrow' using errcode = '22023';
  end if;
  v_role := case
    when private.user_has_role(v_sender, 'teacher') then 'teacher'
    when private.user_has_role(v_sender, 'admin') then 'admin'
    when private.is_office(v_sender) and not private.has_any_class(v_sender) then 'office'
    when private.user_has_role(v_sender, 'parent') and not private.has_any_class(v_sender) then 'observer'
    else 'student'
  end;
  insert into public.help_notes (school_id, sender_id, sender_role, student_view, kind, body, page_path, page_title, browser, screen, picture_path)
  values (coalesce(private.school_in_use(v_sender), private.only_school()), v_sender, v_role, v_teacher is not null, p_kind, btrim(p_body), left(coalesce(p_page_path, ''), 500), left(coalesce(p_page_title, ''), 200),
          left(coalesce(p_browser, ''), 100), left(coalesce(p_screen, ''), 40), p_picture_path)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.teacher_class_posts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_seen boolean;
  v_aside uuid[] := private.classes_aside();
begin
  select coalesce(n.show_seen, false) into v_seen from (select 1) one left join public.news_state n on n.user_id = v_uid;
  return jsonb_build_object('show_seen', v_seen, 'posts', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'title', p.title, 'body_html', p.body_html, 'appears_at', p.appears_at, 'ends_at', p.ends_at, 'shows_for', p.shows_for,
             'stopped_at', p.stopped_at, 'changed_at', p.changed_at, 'updated_at', p.updated_at,
             'showing', coalesce((select bool_or(private.post_showing(p, pp.unit_ended_at)) from public.class_post_periods pp where pp.post_id = p.id), false),
             'periods', (select coalesce(jsonb_agg(jsonb_build_object('class_id', c.id, 'course_id', c.course_id, 'course', co.name,
                                                             'period', coalesce(nullif(btrim(c.section), ''), c.name))
                                          order by co.name, c.section, c.id), '[]'::jsonb)
                           from public.class_post_periods pp join public.classes c on c.id = pp.class_id join public.courses co on co.id = c.course_id and private.may_see_class(c.id)
                          where pp.post_id = p.id),
             'students', case when v_seen and p.appears_at <= now() then st.students end,
             'seen', case when v_seen and p.appears_at <= now() then st.seen end)
             order by coalesce(p.appears_at, p.updated_at) desc, p.id)
      from ((select * from public.class_posts x where not exists (select 1 from public.class_post_periods a where a.post_id = x.id and a.class_id = any (v_aside)) and (x.teacher_id = v_uid and not private.gave_away('post', x.id) or exists (
        select 1 from public.class_post_periods g join private.staff_periods(v_uid) s on s.class_id = g.class_id and s.role <> 'helper' where g.post_id = x.id)) and x.appears_at is not null order by x.appears_at desc limit 200)
            union all
            (select * from public.class_posts x where not exists (select 1 from public.class_post_periods a where a.post_id = x.id and a.class_id = any (v_aside)) and (x.teacher_id = v_uid and not private.gave_away('post', x.id) or exists (
        select 1 from public.class_post_periods g join private.staff_periods(v_uid) s on s.class_id = g.class_id and s.role <> 'helper' where g.post_id = x.id)) and x.appears_at is null order by x.updated_at desc limit 200)) p
      left join lateral (
        select count(distinct ce.student_id)::int as students,
               count(distinct ce.student_id) filter (where s.seen_at >= coalesce(p.changed_at, p.appears_at))::int as seen
          from public.class_post_periods pp
          join public.class_enrollments ce on ce.class_id = pp.class_id and ce.status = 'active' and not private.is_test_student(ce.student_id)
          left join public.class_post_seen s on s.post_id = p.id and s.student_id = ce.student_id
         where v_seen and pp.post_id = p.id and private.may_see_class(pp.class_id)) st on true), '[]'::jsonb));
end;
$$;

create or replace function public.teacher_news_events()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object(
    'moves', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'course', co.name, 'got', m.to_id = v_uid, 'at', m.at,
                                          'course_id', case when private.main_teacher(co.id) = v_uid then co.id end,
                                          'other', (select pr.display_name from public.profiles pr where pr.id = case when m.to_id = v_uid then m.from_id else m.to_id end)) order by m.id desc)
        from public.class_moves m join public.courses co on co.id = m.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where v_uid in (m.from_id, m.to_id) and m.undone_at is null and m.at > now() - interval '14 days'), '[]'::jsonb),
    'left', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc)
        from (
          select at.id as attempt_id, pr.display_name as student, t.id as test_id, t.title, t.kind, c.id as class_id, co.id as course_id, co.name as course,
                 coalesce(nullif(btrim(c.section), ''), c.name) as period, max(ev.occurred_at) as at, count(*)::int as times
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            join public.classes c on c.id = aa.class_id and c.archived_at is null
            join public.courses co on co.id = c.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
            join public.assessment_events ev on ev.assignment_id = aa.id and ev.kind = 'left' and ev.occurred_at > now() - interval '14 days'
            join public.assessment_attempts at on at.id = ev.attempt_id and not at.practice
            join public.profiles pr on pr.id = ev.student_id
           where (aa.teacher_id = v_uid and not coalesce(aa.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or aa.class_id = any (private.home_class_ids())) and not private.is_test_student(ev.student_id)
             and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
           group by at.id, pr.display_name, t.id, c.id, co.id
           order by 10 desc limit 50) x), '[]'::jsonb),
    'imports', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'course_id', i.course_id, 'course', co.name, 'status', i.status, 'at', i.finished_at) order by i.finished_at desc)
        from public.course_imports i join public.courses co on co.id = i.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where i.teacher_id = v_uid and i.course_id <> all (private.given_away_course_ids()) and i.status in ('done', 'failed') and i.finished_at > now() - interval '14 days'), '[]'::jsonb),
    -- An admin asks for a semester's grades to be marked ready.
    'reminders', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'term', k.term, 'at', k.reminded_at) order by k.reminded_at desc)
        from public.semester_closings k join public.courses co on co.id = k.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and k.ready_at is null and k.reminded_at > now() - interval '14 days'), '[]'::jsonb));
end;
$$;

create or replace function public.teacher_question_notes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'question_id', g.question_id, 'skill_id', q.objective_id, 'prompt', q.prompt, 'kind', g.kind, 'item_id', g.item_id,
             'course_id', g.course_id, 'course', g.course, 'dismissed', g.dismissed, 'latest', g.latest, 'students', g.students, 'periods', g.periods,
             'title', case g.kind when 'test' then t.title else r.title end,
             -- Its number in the assessment, unless it was drawn from a skill.
             'number', (select ai.position from public.assessment_items ai
                         where g.kind = 'test' and ai.assessment_id = g.item_id and ai.question_id = g.question_id
                           and not exists (select 1 from public.assessment_items b
                                            where b.assessment_id = ai.assessment_id and b.kind = 'random' and b.position < ai.position)),
             'notes', g.notes) order by g.latest desc, g.question_id)
      from (
        select n.question_id, n.kind, n.item_id, co.id as course_id, co.name as course, n.dismissed_at is not null as dismissed,
               max(n.created_at) as latest, count(distinct n.student_id)::int as students,
               jsonb_agg(distinct coalesce(nullif(btrim(c.section), ''), c.name)) as periods,
               jsonb_agg(jsonb_build_object('id', n.id, 'student_id', n.student_id, 'student', p.display_name, 'class_id', c.id,
                                            'period', coalesce(nullif(btrim(c.section), ''), c.name), 'body', n.body, 'at', n.created_at)
                         order by n.created_at desc, n.id) as notes
          from public.question_notes n
          join public.classes c on c.id = n.class_id and c.archived_at is null
          join public.courses co on co.id = c.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
          join public.profiles p on p.id = n.student_id
         where (n.teacher_id = v_uid and n.class_id <> all (private.given_away_class_ids()) or exists (
        select 1 from private.staff_periods(v_uid) p where p.class_id = n.class_id and p.role <> 'helper')) and n.created_at > now() - interval '60 days' and not private.is_test_student(n.student_id)
         group by n.question_id, n.kind, n.item_id, co.id, n.dismissed_at is not null) g
      join public.questions q on q.id = g.question_id
      left join public.assessments t on g.kind = 'test' and t.id = g.item_id
      left join public.reviews r on g.kind = 'practice' and r.id = g.item_id), '[]'::jsonb);
end;
$$;

-- Who may call what ---------------------------------------------------------------------

revoke all on function
  private.only_school(),
  private.at_school(uuid, uuid),
  private.teaches_at(uuid, uuid),
  private.admin_at(uuid, uuid),
  private.school_in_use(uuid),
  private.my_school(),
  private.require_my_school(),
  private.course_school(uuid),
  private.tg_fill_school(),
  private.tg_course_school(),
  private.tg_school_made(),
  private.join_school(uuid, uuid, boolean, boolean),
  private.tg_role_school(),
  private.tg_enrollment_school(),
  private.tg_observer_school(),
  private.is_office_here(),
  private.check_my_course(uuid),
  private.my_school_people(),
  private.my_school_courses(),
  private.admin_for_account(uuid),
  private.active_schools(uuid),
  private.use_school(uuid, uuid),
  private.school_time_zone(uuid, text),
  public.school_office_contact(text),
  private.followable_here(uuid),
  private.schools_aside(),
  private.classes_aside(),
  private.person_time_zone(uuid)
  from public, anon, authenticated, service_role;
-- The policies ask these.
grant execute on function private.my_school(), private.my_school_people(), private.my_school_courses(), private.schools_aside(), private.classes_aside() to authenticated;
grant execute on function public.school_office_contact(text) to anon, authenticated;

-- Read through functions only.
alter table public.schools enable row level security;
alter table public.school_members enable row level security;
revoke all on public.schools, public.school_members from public, anon, authenticated, service_role;
