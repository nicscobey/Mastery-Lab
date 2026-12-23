-- =============================================================================
-- The class's Overview page for students and their parents
-- (docs/class-overview-design.md).
--
-- One page per class: the current unit, its key dates and learning
-- objectives, what to study, and how to reach the teacher. Nearly all of it is
-- read from what the class already has. New here:
--
--   public.teacher_contacts           room, office hours, a link to book a time, a short
--                                     note, and the email to show: one row for all of a
--                                     teacher's classes, or one for a single class
--   public.course_dates               a date a teacher adds to a unit ("Lab day")
--   public.course_date_periods        its day in each period
--   public.save_teacher_contact       the teacher saves them (all classes, or this one)
--   public.save_course_date           adds or changes a date, with each period's day
--   public.delete_course_date
--   public.class_overview_setup       what the teacher's own Overview tab shows
--   public.my_class_overview          a student's page
--   public.family_class_overview      a linked parent's page for one of their student's classes
--   public.family_syllabus            the same class's syllabus, once it's shown
--   public.family_reading             a resource or file in it, once it's shown
--   public.parent_student_view        as before, plus how much work is missing in each class
--
-- Students and parents never read the new tables: only these functions, which
-- check who is asking and return nothing otherwise. Dates are the student's
-- own period's. Parents see statuses (missing, started, done), never a score.
-- A parent can now open the files inside a resource, file item or syllabus
-- their student can open (can_see_content_item), and nothing else in storage.
--
-- Nothing about work, scores or grades changes. The database can (and must)
-- go live before the code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.teacher_contacts (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null references public.profiles (id) on delete cascade,
  -- Null: all of the teacher's classes. A class's own row wins over it.
  course_id     uuid,
  -- Null: the account's email. Empty: no email on the page.
  email         text check (email is null or char_length(email) <= 254),
  room          text not null default '' check (char_length(room) <= 80),
  office_hours  text not null default '' check (char_length(office_hours) <= 200),
  booking_url   text check (booking_url is null or (char_length(booking_url) between 8 and 2000 and booking_url ~* '^https?://[^\s/?#]+')),
  note_html     text not null default '' check (char_length(note_html) <= 5000),
  updated_at    timestamptz not null default now(),
  constraint teacher_contacts_course_key unique (course_id),
  constraint teacher_contacts_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete cascade
);
create unique index teacher_contacts_everywhere_key on public.teacher_contacts (teacher_id) where course_id is null;
create index teacher_contacts_teacher_idx on public.teacher_contacts (teacher_id);
create trigger teacher_contacts_immutable
  before update on public.teacher_contacts
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'course_id');

-- In a unit, so it goes with the unit: into another class when two are
-- merged, and away when the unit is deleted.
create table public.course_dates (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  unit_id     uuid not null references public.units (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  note        text not null default '' check (char_length(note) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index course_dates_unit_idx on public.course_dates (unit_id);
create index course_dates_teacher_idx on public.course_dates (teacher_id);
create trigger course_dates_immutable
  before update on public.course_dates
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'unit_id', 'created_at');

create table public.course_date_periods (
  date_id   uuid not null references public.course_dates (id) on delete cascade,
  class_id  uuid not null references public.classes (id) on delete cascade,
  on_date   date not null,
  primary key (date_id, class_id)
);
create index course_date_periods_class_idx on public.course_date_periods (class_id);

alter table public.teacher_contacts enable row level security;
alter table public.course_dates enable row level security;
alter table public.course_date_periods enable row level security;

-- Their teacher only. Students and parents read them through the functions below.
create policy teacher_contacts_select on public.teacher_contacts for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy course_dates_select on public.course_dates for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy course_date_periods_select on public.course_date_periods for select to authenticated
  using (exists (select 1 from public.course_dates d where d.id = date_id and d.teacher_id = (select auth.uid())));

revoke all on table public.teacher_contacts, public.course_dates, public.course_date_periods from public, anon, authenticated, service_role;
grant select on table public.teacher_contacts, public.course_dates, public.course_date_periods to authenticated;

-- -----------------------------------------------------------------------------
-- 2. The teacher writes
-- -----------------------------------------------------------------------------

create function public.save_teacher_contact(
  p_course_id uuid, p_everywhere boolean, p_email text, p_room text, p_office_hours text, p_booking_url text, p_note_html text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_email text := btrim(coalesce(p_email, ''));
  v_url   text := nullif(btrim(coalesce(p_booking_url, '')), '');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_everywhere is null then
    raise exception 'mastery_lab: say which classes to use these in' using errcode = '22023';
  end if;
  if v_email <> '' and (char_length(v_email) > 254 or v_email !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$') then
    raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
  end if;
  if v_url is not null and (char_length(v_url) > 2000 or v_url !~* '^https?://[^\s/?#]+') then
    raise exception 'mastery_lab: use a web address that starts with https://' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_room, ''))) > 80 or char_length(btrim(coalesce(p_office_hours, ''))) > 200
     or char_length(coalesce(p_note_html, '')) > 5000 then
    raise exception 'mastery_lab: that''s too long. Make it shorter' using errcode = '22023';
  end if;
  -- The account's own email isn't copied, so it follows the account.
  if lower(v_email) = (select lower(u.email) from auth.users u where u.id = v_uid) then
    v_email := null;
  end if;

  -- One at a time for a teacher, so two saves can't both add the row.
  perform 1 from public.profiles p where p.id = v_uid for no key update;
  if p_everywhere then
    delete from public.teacher_contacts t where t.teacher_id = v_uid;
  else
    delete from public.teacher_contacts t where t.course_id = p_course_id;
  end if;
  insert into public.teacher_contacts (teacher_id, course_id, email, room, office_hours, booking_url, note_html)
  values (v_uid, case when not p_everywhere then p_course_id end, v_email,
          btrim(coalesce(p_room, '')), btrim(coalesce(p_office_hours, '')), v_url, coalesce(p_note_html, ''));
end;
$$;

-- p_days: [{"class_id": …, "on": "2026-11-23"}, …], one for each period that
-- has it. p_date_id null: a new one.
create function public.save_course_date(p_unit_id uuid, p_date_id uuid, p_title text, p_note text, p_days jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_course uuid;
  v_id     uuid := p_date_id;
  v_title  text := btrim(coalesce(p_title, ''));
  v_note   text := btrim(coalesce(p_note, ''));
begin
  select u.course_id into v_course from public.units u where u.id = p_unit_id and u.teacher_id = v_uid for key share;
  if v_course is null then
    perform private.deny();
  end if;
  if v_title = '' then
    raise exception 'mastery_lab: say what''s happening' using errcode = '22023';
  end if;
  if char_length(v_title) > 120 then
    raise exception 'mastery_lab: keep what''s happening to 120 letters or fewer' using errcode = '22023';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'mastery_lab: keep the note to 200 letters or fewer' using errcode = '22023';
  end if;
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) = 0 then
    raise exception 'mastery_lab: pick a date for at least one period' using errcode = '22023';
  end if;
  if jsonb_array_length(p_days) > 100
     or exists (select 1 from jsonb_array_elements(p_days) d
                 where coalesce(d->>'class_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                    or coalesce(d->>'on', '') !~ '^\d{4}-\d{2}-\d{2}$') then
    raise exception 'mastery_lab: that date can''t be read. Pick it again' using errcode = '22023';
  end if;
  if (select count(distinct (d->>'class_id')::uuid) from jsonb_array_elements(p_days) d) <> jsonb_array_length(p_days) then
    raise exception 'mastery_lab: one date for each period' using errcode = '22023';
  end if;
  -- Every period is one of this class's.
  if exists (select 1 from jsonb_array_elements(p_days) d
              where not exists (select 1 from public.classes c
                                 where c.id = (d->>'class_id')::uuid and c.course_id = v_course
                                   and c.teacher_id = v_uid and c.archived_at is null)) then
    perform private.deny();
  end if;

  if v_id is null then
    insert into public.course_dates (teacher_id, unit_id, title, note) values (v_uid, p_unit_id, v_title, v_note) returning id into v_id;
  else
    update public.course_dates d set title = v_title, note = v_note, updated_at = now()
     where d.id = v_id and d.unit_id = p_unit_id and d.teacher_id = v_uid;
    if not found then
      perform private.deny();
    end if;
    -- An archived period keeps its day.
    delete from public.course_date_periods p using public.classes c
     where p.date_id = v_id and c.id = p.class_id and c.archived_at is null;
  end if;
  begin
    insert into public.course_date_periods (date_id, class_id, on_date)
    select v_id, (d->>'class_id')::uuid, (d->>'on')::date from jsonb_array_elements(p_days) d;
  exception when datetime_field_overflow or invalid_datetime_format then
    raise exception 'mastery_lab: that date can''t be read. Pick it again' using errcode = '22023';
  end;
  return v_id;
end;
$$;

create function public.delete_course_date(p_date_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  delete from public.course_dates d where d.id = p_date_id and d.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. The pieces of the page, shared by its three readers
-- -----------------------------------------------------------------------------

-- How to reach the class's teacher: the class's own details, or the ones for all classes.
create function private.contact_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'name', p.display_name,
           'email', nullif(coalesce(t.email, u.email), ''),
           'room', coalesce(t.room, ''),
           'office_hours', coalesce(t.office_hours, ''),
           'booking_url', t.booking_url,
           'note_html', coalesce(t.note_html, ''))
    from public.courses co
    join public.profiles p on p.id = co.teacher_id
    left join auth.users u on u.id = co.teacher_id
    left join lateral (
      select x.* from public.teacher_contacts x
       where x.teacher_id = co.teacher_id and (x.course_id = co.id or x.course_id is null)
       order by x.course_id is null
       limit 1) t on true
   where co.id = p_course_id;
$$;

-- A unit's name, overview, and days: from its first week heading to its last (shown ones).
create function private.overview_unit(p_unit_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'id', u.id, 'title', u.title, 'overview_html', u.overview_html,
           'starts_on', h.starts_on, 'ends_on', h.ends_on)
    from public.units u
    left join lateral (
      select min(coalesce(n.starts_on, n.ends_on)) as starts_on, max(coalesce(n.ends_on, n.starts_on)) as ends_on
        from public.activities a join public.unit_notes n on n.id = a.note_id
       where a.unit_id = u.id and a.kind = 'heading' and n.visible) h on true
   where u.id = p_unit_id;
$$;

-- A unit's skills, in the Units tab's order.
create function private.unit_objectives(p_course_id uuid, p_unit_id uuid)
returns table (id uuid, title text, place integer)
language sql
stable
set search_path = ''
as $$
  select x.id, x.title, (row_number() over (order by x."position", x.title, x.id))::integer
    from (
      select lo.id, lo.title, lo."position" from public.learning_objectives lo
       where lo.course_id = p_course_id and lo.unit_id = p_unit_id and lo.archived_at is null and lo.kind <> 'test_only'
      union all
      select lo.id, lo.title, s."position" from public.course_shared_skills s
        join public.learning_objectives lo on lo.id = s.objective_id
       where s.course_id = p_course_id and s.unit_id = p_unit_id and lo.archived_at is null and lo.kind <> 'test_only') x;
$$;

-- What to study in a unit: its practice that isn't graded, open in one of
-- these periods, and its shown readings, links and files. `id` is what opens it.
create function private.unit_study(p_unit_id uuid, p_class_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'title', x.title, 'url', x.url) order by x."position", x.id), '[]'::jsonb)
    from (
      select 'practice' as kind, given.id, r.title, null::text as url, a."position"
        from public.activities a
        join public.reviews r on r.id = a.review_id and r.archived_at is null and r.status = 'published'
        join lateral (select s.id from public.assignments s
                       where s.review_id = r.id and s.class_id = any (p_class_ids) and s.archived_at is null
                         and s.mode = 'formative' and s.opens_at <= now()
                       order by s.opens_at, s.id limit 1) given on true
       where a.unit_id = p_unit_id and a.kind = 'practice'
      union all
      select 'resource', r.id, r.title, null, a."position"
        from public.activities a join public.resources r on r.id = a.resource_id
       where a.unit_id = p_unit_id and a.kind = 'resource' and r.visible
      union all
      select a.kind, n.id, n.title, n.url, a."position"
        from public.activities a join public.unit_notes n on n.id = a.note_id
       where a.unit_id = p_unit_id and a.kind in ('link', 'file') and n.visible) x;
$$;

-- The class's shown resources that are pinned, first pinned first.
create function private.pinned_shown(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title) order by r.pinned_at, r.id), '[]'::jsonb)
    from public.activities a join public.resources r on r.id = a.resource_id
   where a.course_id = p_course_id and a.kind = 'resource' and r.visible and r.pinned_at is not null
     and private.unit_shown(a.unit_id);
$$;

-- The open periods a student is in, in one class.
create function private.student_periods(p_course_id uuid, p_student_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(c.id order by c.section, c.id), '{}')
    from public.class_enrollments ce join public.classes c on c.id = ce.class_id
   where ce.student_id = p_student_id and ce.status = 'active' and c.course_id = p_course_id and c.archived_at is null;
$$;

-- A student's key dates still to come: quizzes and tests (when their own
-- opens), labs (their own due date) and dates their teacher added. In one
-- unit, or the whole class when p_unit_id is null.
create function private.student_key_dates(p_course_id uuid, p_unit_id uuid, p_class_ids uuid[], p_student_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.e order by coalesce(x.at, x.on_date + time '08:00' at time zone 'UTC'), x.e->>'title', x.e->>'id'), '[]'::jsonb)
    from (
      select w.at, null::date as on_date,
             jsonb_build_object('kind', t.kind, 'id', aa.id, 'title', t.title, 'at', w.at, 'ends_at', nullif(w.until, 'infinity'::timestamptz),
                                'minutes', t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.test_student_multiplier(aa.id, p_student_id)),
                                'excused', private.is_excused('test', aa.id, p_student_id)) as e
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        join public.activities act on act.assessment_id = aa.assessment_id and act.course_id = p_course_id
        cross join lateral (select private.test_student_opens_at(aa.id, p_student_id) as at, private.test_student_close_at(aa.id, p_student_id) as until) w
       where aa.class_id = any (p_class_ids) and aa.archived_at is null
         and (p_unit_id is null or act.unit_id = p_unit_id) and private.unit_shown(act.unit_id)
         and greatest(w.at, coalesce(nullif(w.until, 'infinity'::timestamptz), w.at)) > now() - interval '12 hours'
      union all
      select w.at, null,
             jsonb_build_object('kind', 'lab', 'id', la.id, 'lab_id', la.lab_id, 'at', w.at, 'excused', private.is_excused('lab', la.id, p_student_id))
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
        cross join lateral (select greatest(la.due_at, coalesce(sd.due_at, la.due_at)) as at) w
       where la.class_id = any (p_class_ids) and la.archived_at is null
         and (p_unit_id is null or act.unit_id = p_unit_id) and private.unit_shown(act.unit_id)
         and w.at > now() - interval '12 hours'
      union all
      select null, dp.on_date,
             jsonb_build_object('kind', 'added', 'id', d.id, 'title', d.title, 'note', d.note, 'on', dp.on_date, 'excused', false)
        from public.course_dates d
        join public.course_date_periods dp on dp.date_id = d.id and dp.class_id = any (p_class_ids)
        join public.units u on u.id = d.unit_id and u.course_id = p_course_id
       where (p_unit_id is null or d.unit_id = p_unit_id) and private.unit_shown(d.unit_id)
         -- A plain day, still shown that evening anywhere in the US.
         and dp.on_date >= ((now() - interval '12 hours') at time zone 'UTC')::date) x;
$$;

-- What a student and their parents both see at the top of the page. The caller
-- has checked that this student is in the class.
create function private.class_overview(p_course_id uuid, p_student_id uuid, p_class_ids uuid[])
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_co   public.courses;
  v_unit uuid;
begin
  select * into v_co from public.courses c where c.id = p_course_id;
  -- A hidden unit isn't named.
  v_unit := case when v_co.current_unit_id is not null and private.unit_shown(v_co.current_unit_id) then v_co.current_unit_id end;
  return jsonb_build_object(
    'name', v_co.name,
    'period', (select c.section from public.classes c where c.id = p_class_ids[1]),
    'contact', private.contact_of(p_course_id),
    'syllabus', exists (select 1 from public.course_syllabi s where s.course_id = p_course_id and s.visible),
    'pinned', private.pinned_shown(p_course_id),
    'unit', case when v_unit is not null then private.overview_unit(v_unit) end,
    'dates', private.student_key_dates(p_course_id, v_unit, p_class_ids, p_student_id),
    'study', case when v_unit is not null then private.unit_study(v_unit, p_class_ids) else '[]'::jsonb end,
    'objectives', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'status', coalesce(ss.status, 'not_started')) order by o.place)
        from private.unit_objectives(p_course_id, v_unit) o
        left join public.student_skill_status ss
          on ss.objective_id = o.id and ss.course_id = p_course_id and ss.student_id = p_student_id), '[]'::jsonb));
end;
$$;

-- A student's work in these periods, as their own class page counts it:
-- open, done or past due, and whether they've started. No scores.
create function private.student_work(p_student_id uuid, p_class_ids uuid[])
returns table (course_id uuid, kind text, id uuid, title text, lab_id text, unit_id uuid, due_at timestamptz,
               state text, started boolean, excused boolean, upcoming boolean)
language sql
stable
set search_path = ''
as $$
  select c.course_id, 'practice', a.id, r.title, null, act.unit_id, w.due_at,
         case when w.excused or w.done then 'done' when a.mode = 'graded' and w.due_at < now() then 'past_due' else 'open' end,
         exists (select 1 from public.question_responses q where q.assignment_id = a.id and q.student_id = p_student_id),
         w.excused, false
    from public.assignments a
    join public.classes c on c.id = a.class_id
    join public.reviews r on r.id = a.review_id
    left join lateral (select x.unit_id from public.activities x where x.course_id = c.course_id and x.review_id = a.review_id limit 1) act on true
    left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = p_student_id
    cross join lateral (
      select case when a.mode = 'graded' then greatest(a.due_at, coalesce(sd.due_at, a.due_at)) else a.due_at end as due_at,
             a.mode = 'graded' and private.is_excused('practice', a.id, p_student_id) as excused,
             case when a.mode = 'graded'
                  then exists (select 1 from public.assignment_results ar where ar.assignment_id = a.id and ar.student_id = p_student_id)
                  else exists (select 1 from public.assignment_objectives ao where ao.assignment_id = a.id)
                       and not exists (select 1 from public.assignment_objectives ao
                                        where ao.assignment_id = a.id
                                          and not exists (select 1 from public.objective_mastery om
                                                           where om.assignment_id = a.id and om.objective_id = ao.objective_id
                                                             and om.student_id = p_student_id and om.is_mastered))
             end as done) w
   where a.class_id = any (p_class_ids) and a.archived_at is null and a.opens_at <= now()
     and private.practice_unit_shown(c.course_id, a.review_id)
  union all
  select c.course_id, 'lab', la.id, null, la.lab_id, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then 'done' when (la.graded or la.completion) and w.due_at < now() then 'past_due' else 'open' end,
         w.handed_in or exists (select 1 from public.lab_attempts lt where lt.assignment_id = la.id and lt.student_id = p_student_id and lt.status = 'in_progress'),
         w.excused, false
    from public.lab_assignments la
    join public.classes c on c.id = la.class_id
    join public.activities act on act.id = la.activity_id and act.archived_at is null
    left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
    cross join lateral (
      select case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) else la.due_at end as due_at,
             la.graded and private.is_excused('lab', la.id, p_student_id) as excused,
             exists (select 1 from public.lab_attempts lt where lt.assignment_id = la.id and lt.student_id = p_student_id and lt.status = 'handed_in') as handed_in) w
   where la.class_id = any (p_class_ids) and la.archived_at is null and la.opens_at <= now() and private.unit_shown(act.unit_id)
  union all
  select c.course_id, 'video', va.id, v.title, null, act.unit_id, w.due_at,
         case when w.excused or w.done then 'done' when w.due_at < now() then 'past_due' else 'open' end,
         p.assignment_id is not null or coalesce(s.done, 0) > 0, w.excused, false
    from public.video_assignments va
    join public.classes c on c.id = va.class_id
    join public.videos v on v.id = va.video_id and v.archived_at is null
    join public.activities act on act.video_id = v.id
    left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = p_student_id
    left join public.video_progress p on p.assignment_id = va.id and p.student_id = p_student_id
    cross join lateral private.video_scores(va.id, p_student_id, null) s
    cross join lateral (
      select greatest(va.due_at, coalesce(ss.due_at, va.due_at)) as due_at,
             coalesce(ss.excused, false) or (va.excused_at is not null and s.finished_at is null) as excused,
             case when coalesce(s.total, 0) > 0 then s.finished_at is not null else p.completed_at is not null end as done) w
   where va.class_id = any (p_class_ids) and va.archived_at is null and va.opens_at <= now() and private.unit_shown(act.unit_id)
  union all
  select c.course_id, 'handin', ha.id, h.title, null, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then 'done' when w.due_at < now() then 'past_due' else 'open' end,
         w.handed_in or exists (select 1 from public.hand_in_pages g where g.assignment_id = ha.id and g.student_id = p_student_id and g.version_id is null),
         w.excused, false
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
    join public.activities act on act.hand_in_id = h.id
    cross join lateral (
      select private.hand_in_due_at(ha.id, p_student_id) as due_at,
             private.is_excused('handin', ha.id, p_student_id) as excused,
             exists (select 1 from public.hand_in_versions hv where hv.assignment_id = ha.id and hv.student_id = p_student_id) as handed_in) w
   where ha.class_id = any (p_class_ids) and ha.archived_at is null and ha.opens_at <= now() and private.unit_shown(act.unit_id)
  union all
  select c.course_id, t.kind::text, aa.id, t.title, null, act.unit_id, nullif(w.closes, 'infinity'::timestamptz),
         case when w.excused or w.last = 'submitted' then 'done' when w.last is null and now() >= w.closes then 'past_due' else 'open' end,
         w.last is not null, w.excused, w.last is null and now() < w.opens
    from public.assessment_assignments aa
    join public.classes c on c.id = aa.class_id
    join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
    join public.activities act on act.assessment_id = aa.assessment_id and act.course_id = c.course_id
    cross join lateral (
      select private.test_student_opens_at(aa.id, p_student_id) as opens,
             private.test_student_close_at(aa.id, p_student_id) as closes,
             aa.graded and private.is_excused('test', aa.id, p_student_id) as excused,
             (select case when at.status = 'in_progress' then 'in_progress' else 'submitted' end
                from public.assessment_attempts at
               where at.assignment_id = aa.id and at.student_id = p_student_id
               order by at.attempt_number desc limit 1) as last) w
   where aa.class_id = any (p_class_ids) and aa.archived_at is null and private.unit_shown(act.unit_id)
     -- The student's own page lists a test from a week before.
     and w.opens <= now() + interval '7 days';
$$;

-- -----------------------------------------------------------------------------
-- 4. The three readers
-- -----------------------------------------------------------------------------

-- A student's own page; null when they aren't in the class now.
create function public.my_class_overview(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_periods uuid[] := private.student_periods(p_course_id, v_uid);
begin
  if cardinality(v_periods) = 0 then
    return null;
  end if;
  return private.class_overview(p_course_id, v_uid, v_periods);
end;
$$;

-- The student's periods in a class, only for someone linked to them as a
-- parent; empty for anyone else.
create function private.family_periods(p_student_id uuid, p_course_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select case when p_student_id is not null
                   and private.user_has_role((select auth.uid()), 'parent')
                   and exists (select 1 from public.parent_links l where l.parent_id = (select auth.uid()) and l.student_id = p_student_id)
              then private.student_periods(p_course_id, p_student_id)
              else '{}'::uuid[] end;
$$;

create function public.family_class_overview(p_student_id uuid, p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_periods uuid[] := private.family_periods(p_student_id, p_course_id);
begin
  if v_uid is null or cardinality(v_periods) = 0 then
    return null;
  end if;
  return private.class_overview(p_course_id, p_student_id, v_periods) || jsonb_build_object(
    'student', (select p.display_name from public.profiles p where p.id = p_student_id),
    'work', coalesce((
      select jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'title', w.title, 'lab_id', w.lab_id, 'unit_id', w.unit_id, 'due_at', w.due_at,
                                          'state', w.state, 'started', w.started, 'excused', w.excused, 'upcoming', w.upcoming)
                       order by w.due_at, w.title, w.id)
        from private.student_work(p_student_id, v_periods) w), '[]'::jsonb));
end;
$$;

-- The class's syllabus for a linked parent, as syllabus_of gives it to the
-- student; null while it's a draft.
create function public.family_syllabus(p_student_id uuid, p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_s   public.course_syllabi;
  v_co  public.courses;
  v_lp  public.course_late_policy;
begin
  if v_uid is null or cardinality(private.family_periods(p_student_id, p_course_id)) = 0 then
    return null;
  end if;
  select * into v_s from public.course_syllabi s where s.course_id = p_course_id and s.visible;
  if v_s.id is null then
    return null;
  end if;
  select * into v_co from public.courses c where c.id = p_course_id;
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id;
  return jsonb_build_object(
    'id', v_s.id, 'body_html', v_s.body_html, 'visible', true,
    'show_grading', v_s.show_grading, 'show_late', v_s.show_late, 'show_units', v_s.show_units, 'updated_at', v_s.updated_at,
    'weighted', v_co.weighted_categories,
    'letters', private.letters_of(p_course_id),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position, g.id)
                              from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb),
    'late', case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
    'units', coalesce((select jsonb_agg(u.title order by u.position, u.id) from public.units u where u.course_id = p_course_id), '[]'::jsonb));
end;
$$;

-- A resource, or a file item, for a linked parent: only one their student can open.
create function public.family_reading(p_student_id uuid, p_course_id uuid, p_kind text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if v_uid is null or cardinality(private.family_periods(p_student_id, p_course_id)) = 0 then
    return null;
  end if;
  if p_kind = 'resource' then
    return (select jsonb_build_object('title', r.title, 'body_html', r.body_html, 'file_id', null)
              from public.resources r join public.activities a on a.resource_id = r.id
             where r.id = p_id and a.course_id = p_course_id and r.visible and private.unit_shown(a.unit_id));
  elsif p_kind = 'file' then
    return (select jsonb_build_object('title', n.title, 'body_html', '', 'file_id', n.file_id)
              from public.unit_notes n join public.activities a on a.note_id = n.id
             where n.id = p_id and n.kind = 'file' and a.course_id = p_course_id and n.visible and private.unit_shown(a.unit_id));
  end if;
  return null;
end;
$$;

-- What the teacher's Overview tab shows: the same panels, every period's dates
-- on one line, and what can be changed here.
create function public.class_overview_setup(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_co      public.courses;
  v_unit    uuid;
  v_periods uuid[];
  v_own     public.teacher_contacts;
begin
  select * into v_co from public.courses c where c.id = p_course_id and c.teacher_id = v_uid;
  if v_co.id is null then
    perform private.deny();
  end if;
  v_unit := v_co.current_unit_id;
  select coalesce(array_agg(c.id), '{}') into v_periods from public.classes c where c.course_id = p_course_id and c.archived_at is null;
  select * into v_own from public.teacher_contacts t
   where t.teacher_id = v_uid and (t.course_id = p_course_id or t.course_id is null) order by t.course_id is null limit 1;
  return jsonb_build_object(
    'contact', private.contact_of(p_course_id),
    'account_email', (select u.email from auth.users u where u.id = v_uid),
    -- Null: nothing typed yet.
    'everywhere', case when v_own.id is not null then v_own.course_id is null end,
    -- Classes with details of their own, which "all my classes" replaces.
    'own_details', coalesce((select jsonb_agg(c.name order by c.name) from public.teacher_contacts t join public.courses c on c.id = t.course_id
                              where t.teacher_id = v_uid and t.course_id <> p_course_id and c.archived_at is null), '[]'::jsonb),
    'syllabus', exists (select 1 from public.course_syllabi s where s.course_id = p_course_id and s.visible),
    'pinned', private.pinned_shown(p_course_id),
    'unit', case when v_unit is not null then private.overview_unit(v_unit) || jsonb_build_object('shown', private.unit_shown(v_unit)) end,
    'study', case when v_unit is not null then private.unit_study(v_unit, v_periods) else '[]'::jsonb end,
    'objectives', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title) order by o.place)
                              from private.unit_objectives(p_course_id, v_unit) o), '[]'::jsonb),
    -- "Day A": the one kind of school day a period has times on, where the calendar has more than one kind.
    'day_of', coalesce((
      select jsonb_object_agg(k.class_id, k.title) from (
        select c.id as class_id, min(m.title) as title
          from public.classes c
          join public.day_type_times t on t.school_period_id = c.school_period_id
          join public.day_types d on d.id = t.day_type_id and d.in_use
          join public.day_types m on m.id = coalesce(d.parent_id, d.id)
         where c.id = any (v_periods)
           and exists (select 1 from public.day_types o join public.day_type_times ot on ot.day_type_id = o.id
                        where o.school_calendar_id = d.school_calendar_id and o.in_use and coalesce(o.parent_id, o.id) <> m.id)
         group by c.id having count(distinct m.id) = 1) k), '{}'::jsonb),
    'dates', coalesce((
      select jsonb_agg(x.e) from (
        select jsonb_build_object('kind', t.kind, 'id', t.id, 'title', t.title, 'minutes', t.time_limit_minutes,
                                  'days', jsonb_agg(jsonb_build_object('class_id', aa.class_id, 'at', aa.opens_at))) as e
          from public.activities a
          join public.assessments t on t.id = a.assessment_id and t.archived_at is null and t.status = 'published'
          join public.assessment_assignments aa on aa.assessment_id = t.id and aa.archived_at is null and aa.class_id = any (v_periods)
         where a.course_id = p_course_id and a.unit_id = v_unit
         group by t.id
        union all
        select jsonb_build_object('kind', 'lab', 'id', a.id, 'lab_id', a.lab_id,
                                  'days', jsonb_agg(jsonb_build_object('class_id', la.class_id, 'at', la.due_at)))
          from public.activities a
          join public.lab_assignments la on la.activity_id = a.id and la.archived_at is null and la.class_id = any (v_periods) and la.due_at is not null
         where a.course_id = p_course_id and a.unit_id = v_unit and a.archived_at is null
         group by a.id
        union all
        select jsonb_build_object('kind', 'added', 'id', d.id, 'title', d.title, 'note', d.note,
                                  'days', coalesce(jsonb_agg(jsonb_build_object('class_id', p.class_id, 'on', p.on_date)) filter (where p.class_id = any (v_periods)), '[]'::jsonb))
          from public.course_dates d left join public.course_date_periods p on p.date_id = d.id
         where d.unit_id = v_unit
         group by d.id) x), '[]'::jsonb));
end;
$$;

-- As in 20270215120100, plus 'missing': how much work in each class is past
-- due and not started, for the student's list of classes.
create or replace function public.parent_student_view(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null
     or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from public.parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;

  return jsonb_build_object(
    'name', (select p.display_name from public.profiles p where p.id = p_student_id),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'period', c.section, 'teacher', tp.display_name,
                                          'missing', (select count(*) from private.student_work(p_student_id, array[c.id]) w
                                                       where w.state = 'past_due' and not w.started))
                       order by co.name, c.section)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
       where ce.student_id = p_student_id and ce.status = 'active'), '[]'::jsonb),
    'due', private.student_due_events(p_student_id, now() - interval '7 days', now() + interval '21 days'),
    'skills', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', ss.course_id, 'skill', lo.title, 'status', ss.status)
                       order by ss.course_id, lo.title)
        from public.student_skill_status ss
        join public.learning_objectives lo on lo.id = ss.objective_id
       where ss.student_id = p_student_id
         and ss.course_id in (select c.course_id from public.class_enrollments ce
                                join public.classes c on c.id = ce.class_id and c.archived_at is null
                               where ce.student_id = p_student_id and ce.status = 'active')), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Files in what a parent can read
-- -----------------------------------------------------------------------------

-- A shown resource, file item or syllabus of a class that one of the caller's
-- linked students is in now.
create function private.family_can_read(p_kind text, p_item_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select exists (
    select 1
      from (select a.course_id from public.resources r join public.activities a on a.resource_id = r.id
             where p_kind = 'resource' and r.id = p_item_id and r.visible and private.unit_shown(a.unit_id)
            union all
            select a.course_id from public.unit_notes n join public.activities a on a.note_id = n.id
             where p_kind = 'note' and n.id = p_item_id and n.visible and private.unit_shown(a.unit_id)
            union all
            select s.course_id from public.course_syllabi s where p_kind = 'syllabus' and s.id = p_item_id and s.visible) i
      join public.classes c on c.course_id = i.course_id and c.archived_at is null
      join public.class_enrollments ce on ce.class_id = c.id and ce.status = 'active'
      join public.parent_links l on l.student_id = ce.student_id
     where l.parent_id = (select auth.uid()) and private.user_has_role((select auth.uid()), 'parent'));
$$;

-- As in 20270216120000, plus a linked parent for the three kinds above.
create or replace function private.can_see_content_item(p_kind text, p_item_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select case p_kind
    when 'review' then private.can_read_review(p_item_id)
    when 'assessment' then exists (select 1 from public.assessments a
                                    where a.id = p_item_id
                                      and (a.teacher_id = (select auth.uid())
                                           or (a.archived_at is null and private.can_read_test(a.id))))
    when 'resource' then private.can_read_resource(p_item_id) or private.family_can_read('resource', p_item_id)
    when 'syllabus' then private.can_read_syllabus(p_item_id) or private.family_can_read('syllabus', p_item_id)
    when 'note' then private.can_read_note(p_item_id) or private.family_can_read('note', p_item_id)
    -- The hand-in's teacher, or a student who can see it (opened, in an active period, its unit shown).
    when 'hand_in' then exists (select 1 from public.hand_ins h
                                 where h.id = p_item_id
                                   and (h.teacher_id = (select auth.uid()) or private.can_see_hand_in(h.id)))
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

revoke all on function
  private.contact_of(uuid), private.overview_unit(uuid), private.unit_objectives(uuid, uuid), private.unit_study(uuid, uuid[]),
  private.pinned_shown(uuid), private.student_periods(uuid, uuid), private.student_key_dates(uuid, uuid, uuid[], uuid),
  private.class_overview(uuid, uuid, uuid[]), private.student_work(uuid, uuid[]), private.family_periods(uuid, uuid),
  private.family_can_read(text, uuid), private.can_see_content_item(text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.can_see_content_item(text, uuid) to authenticated;

revoke all on function
  public.save_teacher_contact(uuid, boolean, text, text, text, text, text), public.save_course_date(uuid, uuid, text, text, jsonb),
  public.delete_course_date(uuid), public.class_overview_setup(uuid), public.my_class_overview(uuid),
  public.family_class_overview(uuid, uuid), public.family_syllabus(uuid, uuid), public.family_reading(uuid, uuid, text, uuid),
  public.parent_student_view(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_teacher_contact(uuid, boolean, text, text, text, text, text), public.save_course_date(uuid, uuid, text, text, jsonb),
  public.delete_course_date(uuid), public.class_overview_setup(uuid), public.my_class_overview(uuid),
  public.family_class_overview(uuid, uuid), public.family_syllabus(uuid, uuid), public.family_reading(uuid, uuid, text, uuid),
  public.parent_student_view(uuid)
  to authenticated;
