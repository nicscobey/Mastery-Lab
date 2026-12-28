-- =============================================================================
-- STEMwise: attendance and conduct for observers (docs/attendance-conduct-design.md).
--
-- An observer's Home gets two boxes for each student: attendance (absent,
-- tardy, left class) and conduct reports. The records are the school's
-- (Blackbaud); nobody types them into STEMwise. Until they come from there,
-- only made-up test students have any (private.make_up_records).
--
--   1. parent_links.relation, observer_invitation_students.relation:
--      'guardian' (a parent or guardian) or 'tutor' (a tutor or anyone else)
--   2. student_records, attendance_records, conduct_reports
--   3. What a student and their observers may read:
--      student_record, student_missed_days
--   4. The office says who an observer is: invite_observers,
--      set_observer_relation, set_invited_relation, office_observer_relations
--   5. private.make_up_records: made-up records for one test student
--   6. Privileges
--
-- Kept safe:
-- * Nobody reads the new tables directly. student_record checks who is asking:
--   the student, or an observer linked to them.
-- * Only a parent or guardian (and the student) gets conduct, and the reason
--   for an absence or where a student went. A tutor, and anyone whose relation
--   the office hasn't said, gets neither, whatever they ask for.
-- * Attendance stops at the day before today at school. A conduct report shows
--   once home has been contacted. Comments a school marks confidential have no
--   column here, so they can't be brought in.
-- * A student with no records gets null, never zeros.
--
-- No existing function changes and no stored data changes. The database can go
-- live before the code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Who an observer is to a student
-- -----------------------------------------------------------------------------

-- Null: nobody has said, which is treated as 'tutor'.
alter table public.parent_links add column relation text check (relation in ('guardian', 'tutor'));
alter table public.observer_invitation_students add column relation text check (relation in ('guardian', 'tutor'));

-- A link made from an invitation takes what the office said on it. The newest
-- invitation counts.
create function private.tg_link_relation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.relation is null then
    new.relation := (
      select x.relation
        from public.observer_invitation_students x
        join public.observer_invitations i on i.id = x.invitation_id
       where i.accepted_by = new.parent_id and x.removed_at is null
         and (x.student_id = new.student_id or x.student_email = private.proven_email(new.student_id))
       order by i.invited_at desc, i.id, x.id limit 1);
  end if;
  return new;
end;
$$;
create trigger parent_links_relation
  before insert on public.parent_links
  for each row execute function private.tg_link_relation();

-- -----------------------------------------------------------------------------
-- 2. The records
-- -----------------------------------------------------------------------------

-- One row for each student whose records STEMwise has. No row: nothing is shown.
create table public.student_records (
  student_id  uuid primary key references public.profiles (id) on delete cascade,
  source      text not null check (source in ('blackbaud', 'made_up')),
  -- The last whole day of attendance brought in.
  through     date not null,
  updated_at  timestamptz not null default now(),
  -- The last try that didn't work, if it was after updated_at.
  failed_at   timestamptz
);

create table public.attendance_records (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.student_records (student_id) on delete cascade,
  class_id    uuid not null references public.classes (id) on delete cascade,
  on_date     date not null,
  kind        text not null check (kind in ('absent', 'tardy', 'left')),
  excused     boolean,
  reason      text not null default '' check (char_length(reason) <= 120),
  -- Where they went, for 'left'.
  place       text check (place in ('bathroom', 'locker', 'nurse', 'other')),
  constraint attendance_records_fields check (
    case when kind = 'left' then place is not null and excused is null and reason = ''
         else place is null and excused is not null end)
);
create unique index attendance_records_one on public.attendance_records (student_id, class_id, on_date, kind) where kind <> 'left';
create index attendance_records_student_idx on public.attendance_records (student_id, on_date);
create index attendance_records_class_idx on public.attendance_records (class_id);

create table public.conduct_reports (
  id                 uuid primary key default gen_random_uuid(),
  student_id         uuid not null references public.student_records (student_id) on delete cascade,
  -- Null: it happened outside class.
  class_id           uuid references public.classes (id) on delete cascade,
  on_date            date not null,
  title              text not null check (char_length(btrim(title)) between 1 and 120),
  -- What the school lets parents read, and nothing else.
  description        text not null default '' check (char_length(description) <= 2000),
  consequence        text not null default '' check (char_length(consequence) <= 300),
  home_contacted_at  timestamptz
);
create index conduct_reports_student_idx on public.conduct_reports (student_id, on_date);
create index conduct_reports_class_idx on public.conduct_reports (class_id);

alter table public.student_records enable row level security;
alter table public.attendance_records enable row level security;
alter table public.conduct_reports enable row level security;
create policy student_records_none on public.student_records for select to authenticated using (false);
create policy attendance_records_none on public.attendance_records for select to authenticated using (false);
create policy conduct_reports_none on public.conduct_reports for select to authenticated using (false);
create policy leave_out_test_student on public.student_records as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy leave_out_test_student on public.attendance_records as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy leave_out_test_student on public.conduct_reports as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- -----------------------------------------------------------------------------
-- 3. Reading them
-- -----------------------------------------------------------------------------

-- What the caller is to a student: 'student' (it's them), 'guardian', 'tutor',
-- or null: nobody who may see their records.
create function private.record_reader(p_student_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_student_id is null or (select auth.uid()) is null then null
    when p_student_id = (select auth.uid()) then case when private.user_has_role(p_student_id, 'student') then 'student' end
    when private.user_has_role((select auth.uid()), 'parent') then
      (select case when l.relation = 'guardian' then 'guardian' else 'tutor' end
         from public.parent_links l where l.parent_id = (select auth.uid()) and l.student_id = p_student_id)
  end;
$$;

-- The classes a student is in now.
create function private.record_classes(p_student_id uuid)
returns table (class_id uuid, course_id uuid, course text, period text, teacher text)
language sql
stable
set search_path = ''
as $$
  select c.id, co.id, co.name, coalesce(c.section, ''), tp.display_name
    from public.class_enrollments ce
    join public.classes c on c.id = ce.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                          and co.school_year = private.current_school_year()
    left join public.profiles tp on tp.id = private.main_teacher(c.course_id)
   where ce.student_id = p_student_id and ce.status = 'active';
$$;

-- Today at school, and the day this semester started ('year': its classes have
-- no semester dates, so the school year). With more than one answer, the
-- earliest day is today: a day that isn't over is never counted.
create function private.record_days(p_student_id uuid)
returns table (today date, starts_on date, span text)
language sql
stable
set search_path = ''
as $$
  with t as (
    select (now() at time zone coalesce((d.x).time_zone, 'America/Los_Angeles'))::date as today,
           (d.x).starts_on as s1, (d.x).s2_starts_on as s2
      from (select distinct r.course_id from private.record_classes(p_student_id) r) c
      cross join lateral (select private.terms_of(c.course_id) as x) d
  ), y as (
    select coalesce(min(t.today), (now() at time zone 'America/Los_Angeles')::date) as today,
           min(case when t.today < t.s2 then t.s1 else t.s2 end) as starts_on
      from t
  )
  select y.today, coalesce(y.starts_on, make_date(left(private.current_school_year(), 4)::int, 7, 1)),
         case when y.starts_on is null then 'year' else 'semester' end
    from y;
$$;

-- One student's records, as far as the caller may see them. Null for anyone
-- else, and for a student with no records.
--   {"reader", "source", "today", "week_from", "starts_on", "span", "through",
--    "updated_at", "failed",
--    "classes": [{"class_id", "course_id", "course", "period", "teacher"}],
--    "attendance": [{"id", "class_id", "on", "kind", "excused", "reason", "place"}],
--    "conduct": [{"id", "class_id", "on", "title", "description", "consequence"}]}
-- For a tutor there is no "conduct", and no "reason" or "place".
create function public.student_record(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_reader  text := private.record_reader(p_student_id);
  v_all     boolean := coalesce(v_reader in ('student', 'guardian'), false);
  v_rec     public.student_records;
  v_days    record;
  v_through date;
  v_out     jsonb;
begin
  if v_reader is null then
    return null;
  end if;
  select r.* into v_rec from public.student_records r where r.student_id = p_student_id;
  if v_rec.student_id is null then
    return null;
  end if;
  select d.* into v_days from private.record_days(p_student_id) d;
  -- Never today. Made-up records have no last day of their own.
  v_through := case when v_rec.source = 'made_up' then v_days.today - 1 else least(v_rec.through, v_days.today - 1) end;

  v_out := jsonb_build_object(
    'reader', v_reader, 'source', v_rec.source, 'today', v_days.today,
    'week_from', date_trunc('week', v_days.today::timestamp)::date, 'starts_on', v_days.starts_on, 'span', v_days.span,
    'through', v_through, 'updated_at', v_rec.updated_at, 'failed', coalesce(v_rec.failed_at > v_rec.updated_at, false),
    'classes', coalesce((select jsonb_agg(to_jsonb(c) order by c.course, c.period, c.class_id) from private.record_classes(p_student_id) c), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'class_id', a.class_id, 'on', a.on_date, 'kind', a.kind, 'excused', a.excused)
                       || case when v_all then jsonb_build_object('reason', a.reason, 'place', a.place) else '{}'::jsonb end
                       order by a.on_date desc, c.period, a.kind, a.id)
        from public.attendance_records a
        join private.record_classes(p_student_id) c on c.class_id = a.class_id
       where a.student_id = p_student_id and a.on_date between v_days.starts_on and v_through), '[]'::jsonb));

  if v_all then
    v_out := v_out || jsonb_build_object('conduct', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'class_id', r.class_id, 'on', r.on_date, 'title', r.title,
                                          'description', r.description, 'consequence', r.consequence)
                       order by r.on_date desc, r.id)
        from public.conduct_reports r
       where r.student_id = p_student_id and r.home_contacted_at <= now()
         and r.on_date between v_days.starts_on and v_days.today
         and (r.class_id is null or r.class_id in (select c.class_id from private.record_classes(p_student_id) c))), '[]'::jsonb));
  end if;
  return v_out;
end;
$$;

-- What each class did on the days the student was absent, from what the
-- teacher dated or assigned here: [{"on", "class_id", "week", "dates": [title],
-- "work": [{"kind", "id", "title", "lab_id", "due_at"}], "unit"}]. "unit" is
-- the class's current one, for a day with nothing else. Only what the student
-- can see themselves. Empty for anyone who can't see their attendance.
create function public.student_missed_days(p_student_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select distinct (a.v ->> 'on')::date as on_date, (a.v ->> 'class_id')::uuid as class_id
      from jsonb_array_elements(coalesce(public.student_record(p_student_id) -> 'attendance', '[]'::jsonb)) a(v)
     where a.v ->> 'kind' = 'absent'
  ), given as (
    select x.id, x.class_id, x.opens_at from public.assignments x where x.class_id in (select d.class_id from days d)
    union all
    select x.id, x.class_id, x.opens_at from public.lab_assignments x where x.class_id in (select d.class_id from days d)
    union all
    select x.id, x.class_id, x.opens_at from public.video_assignments x where x.class_id in (select d.class_id from days d)
    union all
    select x.id, x.class_id, x.opens_at from public.hand_in_assignments x where x.class_id in (select d.class_id from days d)
    union all
    select x.id, x.class_id, x.opens_at from public.assessment_assignments x where x.class_id in (select d.class_id from days d)
  ), work as (
    select g.class_id, (g.opens_at at time zone coalesce((private.terms_of(w.course_id)).time_zone, 'America/Los_Angeles'))::date as on_date,
           w.kind, w.id, w.title, w.lab_id, w.due_at
      from private.student_work(p_student_id, array(select distinct d.class_id from days d)) w
      join given g on g.id = w.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'on', d.on_date, 'class_id', d.class_id,
           'week', (select n.title
                      from public.unit_notes n
                      join public.activities act on act.note_id = n.id and act.course_id = co.id
                     where n.kind = 'heading' and n.visible and d.on_date between n.starts_on and coalesce(n.ends_on, n.starts_on)
                       and private.unit_shown(act.unit_id)
                     order by n.starts_on desc, act.position limit 1),
           'dates', coalesce((select jsonb_agg(cd.title order by cd.title, cd.id)
                                from public.course_dates cd
                                join public.course_date_periods dp on dp.date_id = cd.id and dp.class_id = d.class_id and dp.on_date = d.on_date
                               where private.unit_shown(cd.unit_id)), '[]'::jsonb),
           'work', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'title', w.title, 'lab_id', w.lab_id, 'due_at', w.due_at)
                                              order by w.due_at, w.title, w.id)
                               from work w where w.class_id = d.class_id and w.on_date = d.on_date), '[]'::jsonb),
           'unit', (select u.title from public.units u where u.id = co.current_unit_id and private.unit_shown(u.id)))
         order by d.on_date desc, d.class_id), '[]'::jsonb)
    from days d
    join public.classes c on c.id = d.class_id
    join public.courses co on co.id = c.course_id;
$$;

-- -----------------------------------------------------------------------------
-- 4. The office says who an observer is
-- -----------------------------------------------------------------------------

-- As make_observer_invitations, where each row also says who the observer is
-- to these students: "relation": "guardian" or "tutor".
create function public.invite_observers(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out      jsonb;
  v_n        integer;
  v_row      jsonb;
  v_made     jsonb;
  v_students uuid[];
  v_waiting  text[];
  v_email    text;
  v_who      uuid;
begin
  perform private.require_office();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_rows) x where coalesce(x ->> 'relation', '') not in ('guardian', 'tutor')) then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  v_out := public.make_observer_invitations(p_rows);

  for v_n in 0 .. jsonb_array_length(p_rows) - 1 loop
    v_row := p_rows -> v_n;
    v_made := v_out -> v_n;
    v_email := nullif(lower(btrim(coalesce(v_row ->> 'email', ''))), '');
    select coalesce(array_agg(x::uuid), '{}') into v_students from jsonb_array_elements_text(coalesce(v_row -> 'students', '[]'::jsonb)) x;
    select coalesce(array_agg(lower(btrim(x))), '{}') into v_waiting from jsonb_array_elements_text(coalesce(v_row -> 'waiting', '[]'::jsonb)) x;
    if v_made ->> 'status' = 'invited' then
      update public.observer_invitation_students x
         set relation = case
               when private.is_one_of(x.student_id, x.student_email, v_students, v_waiting) then v_row ->> 'relation'
               -- Kept from the invitation this one took over from.
               else (select max(o.relation)
                       from public.observer_invitation_students o join public.observer_invitations i on i.id = o.invitation_id
                      where i.email = v_email and i.canceled_at = now() and i.id <> x.invitation_id and o.removed_at is null
                        and (o.student_id = x.student_id or o.student_email = x.student_email)) end
       where x.invitation_id = (v_made ->> 'id')::uuid;
    else
      -- They have an account already: the office's newest word counts.
      v_who := private.user_of_email(v_email);
      update public.parent_links l set relation = v_row ->> 'relation'
       where l.parent_id = v_who and private.is_one_of(l.student_id, null, v_students, v_waiting);
      update public.observer_invitation_students x set relation = v_row ->> 'relation'
        from public.observer_invitations i
       where i.id = x.invitation_id and i.accepted_by = v_who and private.is_one_of(x.student_id, x.student_email, v_students, v_waiting);
    end if;
  end loop;
  return v_out;
end;
$$;

-- A student, by account or school email, in a row the office sent.
create function private.is_one_of(p_student_id uuid, p_email text, p_students uuid[], p_waiting text[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_student_id = any (p_students), false) or coalesce(p_email = any (p_waiting), false)
      or (p_student_id is not null and cardinality(p_waiting) > 0 and coalesce(private.proven_email(p_student_id) = any (p_waiting), false));
$$;

-- For someone who has joined. Their invitation says the same from now on, so
-- taking the student off and putting them back can't bring the old answer back.
create function public.set_observer_relation(p_observer_id uuid, p_student_id uuid, p_relation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  if p_relation is null or p_relation not in ('guardian', 'tutor') then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  update public.parent_links l set relation = p_relation where l.parent_id = p_observer_id and l.student_id = p_student_id;
  if not found then
    perform private.deny();
  end if;
  update public.observer_invitation_students x set relation = p_relation
    from public.observer_invitations i
   where i.id = x.invitation_id and i.accepted_by = p_observer_id and x.student_id = p_student_id;
end;
$$;

-- For a line of an invitation: one that's waiting, or a student who hasn't
-- signed in yet.
create function public.set_invited_relation(p_line_id uuid, p_relation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  if p_relation is null or p_relation not in ('guardian', 'tutor') then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  update public.observer_invitation_students x set relation = p_relation where x.id = p_line_id;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- Beside office_observers: {"links": {observer id: {student id: relation}},
-- "lines": {line id: relation}}. One nobody has said isn't there.
create function public.office_observer_relations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  return jsonb_build_object(
    'links', coalesce((select jsonb_object_agg(p.parent_id, p.r)
                         from (select l.parent_id, jsonb_object_agg(l.student_id, l.relation) as r
                                 from public.parent_links l where l.relation is not null group by l.parent_id) p), '{}'::jsonb),
    'lines', coalesce((select jsonb_object_agg(x.id, x.relation)
                         from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id
                        where x.relation is not null and x.removed_at is null and i.canceled_at is null
                          and (i.accepted_at is null or x.student_email is not null)), '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Made-up records, until they come from Blackbaud
-- -----------------------------------------------------------------------------

-- Fills in about nine weeks for one made-up test student, ending yesterday;
-- again starts over. Nobody using the app can call it: it's run by hand, on
-- the database, with the student's id and their name exactly as it's shown,
-- so a wrong id doesn't put made-up absences on a real student.
create function private.make_up_records(p_student_id uuid, p_name text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_days    record;
  v_classes uuid[];
  v_school  date[];
  v_n       integer;
begin
  if not private.is_followable(p_student_id)
     or not exists (select 1 from public.profiles p where p.id = p_student_id and p.display_name = p_name) then
    raise exception 'mastery_lab: no student with that id and name' using errcode = '22023';
  end if;
  if exists (select 1 from public.student_records r where r.student_id = p_student_id and r.source <> 'made_up') then
    raise exception 'mastery_lab: that student has real records' using errcode = '55000';
  end if;
  select d.* into v_days from private.record_days(p_student_id) d;
  v_classes := array(select c.class_id from private.record_classes(p_student_id) c order by c.period, c.course, c.class_id);
  v_n := cardinality(v_classes);
  if v_n = 0 then
    raise exception 'mastery_lab: that student isn''t in a class this year' using errcode = '55000';
  end if;
  -- Weekdays, newest first: [1] is the last one before today.
  v_school := array(select g::date from generate_series(v_days.today - 63, v_days.today - 1, interval '1 day') g
                     where extract(isodow from g) < 6 order by g desc);

  delete from public.student_records r where r.student_id = p_student_id;
  insert into public.student_records (student_id, source, through) values (p_student_id, 'made_up', v_days.today - 1);
  insert into public.attendance_records (student_id, class_id, on_date, kind, excused, reason)
  select p_student_id, v_classes[1 + x.c % v_n], v_school[x.d], x.k, x.e, x.r
    from (values (1, 3, 'absent', false, ''), (5, 0, 'tardy', false, ''), (8, 1, 'tardy', true, 'Doctor’s appointment'),
                 (20, 0, 'tardy', false, ''), (43, 0, 'tardy', false, '')) x(d, c, k, e, r);
  insert into public.attendance_records (student_id, class_id, on_date, kind, excused, reason)
  select p_student_id, c, v_school[30], 'absent', true, 'Ill' from unnest(v_classes) c;
  insert into public.attendance_records (student_id, class_id, on_date, kind, place)
  select p_student_id, v_classes[1 + x.c % v_n], v_school[x.d], 'left', x.p
    from (values (3, 2, 'nurse'), (6, 4, 'bathroom'), (10, 1, 'bathroom'), (15, 3, 'bathroom'), (23, 1, 'bathroom'), (33, 4, 'locker'), (40, 1, 'bathroom')) x(d, c, p);
  insert into public.conduct_reports (student_id, class_id, on_date, title, description, consequence, home_contacted_at)
  values (p_student_id, v_classes[1 + 1 % v_n], v_school[2], 'Phone use', 'Had a phone out during a lab, after one reminder.', 'Lunch detention', now()),
         (p_student_id, null, v_school[13], 'Running in the hallway', 'Was running between classes near the gym.', 'A warning', now());
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.student_records, public.attendance_records, public.conduct_reports from public, anon, authenticated, service_role;
revoke all on function
  private.tg_link_relation(), private.record_reader(uuid), private.record_classes(uuid), private.record_days(uuid),
  private.is_one_of(uuid, text, uuid[], text[]), private.make_up_records(uuid, text),
  public.student_record(uuid), public.student_missed_days(uuid), public.invite_observers(jsonb),
  public.set_observer_relation(uuid, uuid, text), public.set_invited_relation(uuid, text), public.office_observer_relations()
from public, anon, authenticated, service_role;
grant execute on function
  public.student_record(uuid), public.student_missed_days(uuid), public.invite_observers(jsonb),
  public.set_observer_relation(uuid, uuid, text), public.set_invited_relation(uuid, text), public.office_observer_relations()
to authenticated;
