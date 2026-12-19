-- Mastery Lab: Game mode step 3, part 2 (GS2): the teacher's side of stars
-- and the period race.
--
--   * courses.game_race (on): the period race, its own switch.
--   * save_game_settings: also takes "race" (on/off) and "daily_goal"
--     (5 to 100 stars).
--   * class_star_activity(class): for its teacher, each student's practice
--     days and stars in the last 7 days.
--   * student_star_weeks(class, student): for its teacher, one student's
--     last 4 weeks.
--   * period_race(practice) for a student, course_period_race(class) for the
--     teacher: each period's average share of the unit's skills at
--     Proficient. Never stars, never names. Periods with fewer than 5 active
--     students are left out, and the race shows only with 2 or more periods.
--
-- Read-only, apart from the settings. Nothing here changes answers, levels,
-- Proficient, scores or grades.

alter table public.courses add column game_race boolean not null default true;

create or replace function public.save_game_settings(p_course_id uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_key text;
  v_val jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if v_key in ('quest', 'race') then
      if jsonb_typeof(v_val) <> 'boolean' then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      if v_key = 'quest' then
        update public.courses c set game_quest = v_val::boolean where c.id = p_course_id;
      else
        update public.courses c set game_race = v_val::boolean where c.id = p_course_id;
      end if;
    elsif v_key = 'daily_goal' then
      if jsonb_typeof(v_val) <> 'number' or v_val::numeric <> trunc(v_val::numeric)
         or v_val::numeric not between 5 and 100 then
        raise exception 'mastery_lab: the daily goal must be a whole number from 5 to 100' using errcode = '22023';
      end if;
      update public.courses c set daily_star_goal = v_val::int where c.id = p_course_id;
    else
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  return (select jsonb_build_object('quest', c.game_quest, 'race', c.game_race, 'daily_goal', c.daily_star_goal)
            from public.courses c where c.id = p_course_id);
end;
$$;

-- The caller teaches this class, or the call is refused.
create function private.require_course_teacher(p_course_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return v_uid;
end;
$$;
revoke all on function private.require_course_teacher(uuid) from public, anon, authenticated, service_role;

-- The class's time zone (as for stars' school day).
create function private.course_time_zone(p_course_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select sc.time_zone from public.courses co
       join public.school_calendars sc on sc.teacher_id = co.teacher_id and sc.school_year = co.school_year
      where co.id = p_course_id
      limit 1),
    'America/Los_Angeles');
$$;
revoke all on function private.course_time_zone(uuid) from public, anon, authenticated, service_role;

-- Students page: each student's practice days and stars over the last 7
-- school days (today and the 6 before). Practice days count any practice
-- answer, stars or not.
create function public.class_star_activity(p_course_id uuid)
returns table (student_id uuid, practice_days int, stars int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text;
  v_day date;
begin
  perform private.require_course_teacher(p_course_id);
  v_zone := private.course_time_zone(p_course_id);
  v_day := private.star_school_day(p_course_id);
  return query
    with students as (
      select distinct e.student_id
        from public.class_enrollments e join public.classes c on c.id = e.class_id
       where c.course_id = p_course_id
    ), days as (
      select qr.student_id, count(distinct (qr.answered_at at time zone v_zone)::date)::int as n
        from public.question_responses qr
        join public.assignments a on a.id = qr.assignment_id
        join public.classes c on c.id = a.class_id
       where c.course_id = p_course_id
         and qr.answered_at >= ((v_day - 6)::timestamp at time zone v_zone)
       group by qr.student_id
    ), st as (
      select se.student_id, sum(se.stars)::int as n
        from public.star_events se
       where se.course_id = p_course_id and se.school_day between v_day - 6 and v_day
       group by se.student_id
    )
    select s.student_id, coalesce(d.n, 0), coalesce(t.n, 0)
      from students s
      left join days d on d.student_id = s.student_id
      left join st t on t.student_id = s.student_id;
end;
$$;

-- A student's page: their last 4 weeks (Monday first, this week last), stars
-- and practice days each.
create function public.student_star_weeks(p_course_id uuid, p_student_id uuid)
returns table (week_start date, practice_days int, stars int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text;
  v_day date;
  v_monday date;
begin
  perform private.require_course_teacher(p_course_id);
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  v_zone := private.course_time_zone(p_course_id);
  v_day := private.star_school_day(p_course_id);
  v_monday := v_day - (extract(isodow from v_day)::int - 1);
  return query
    select w.ws,
           (select count(distinct (qr.answered_at at time zone v_zone)::date)::int
              from public.question_responses qr
              join public.assignments a on a.id = qr.assignment_id
              join public.classes c on c.id = a.class_id
             where c.course_id = p_course_id and qr.student_id = p_student_id
               and qr.answered_at >= (w.ws::timestamp at time zone v_zone)
               and qr.answered_at < ((w.ws + 7)::timestamp at time zone v_zone)),
           (select coalesce(sum(se.stars), 0)::int
              from public.star_events se
             where se.course_id = p_course_id and se.student_id = p_student_id
               and se.school_day between w.ws and w.ws + 6)
      from (select (v_monday - 7 * k) as ws from generate_series(3, 0, -1) as k) w
     order by w.ws;
end;
$$;

-- The race: for each open period with 5 or more active students, the average
-- share of the skills at Proficient (in this class) over its active
-- students. Null when fewer than 2 periods qualify.
create function private.period_race_rows(p_course_id uuid, p_skills uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  with periods as (
    select c.id, c.section as label,
           (select count(*) from public.class_enrollments e where e.class_id = c.id and e.status = 'active') as n
      from public.classes c
     where c.course_id = p_course_id and c.archived_at is null
  ), shares as (
    select p.id, p.label,
           avg((select count(distinct om.objective_id)::numeric
                  from public.objective_mastery om
                  join public.assignments a on a.id = om.assignment_id
                  join public.classes c2 on c2.id = a.class_id
                 where c2.course_id = p_course_id and om.student_id = e.student_id and om.is_mastered
                   and om.objective_id = any (p_skills)) / cardinality(p_skills)) as share
      from periods p
      join public.class_enrollments e on e.class_id = p.id and e.status = 'active'
     where p.n >= 5
     group by p.id, p.label
  )
  select case when count(*) >= 2 and cardinality(p_skills) > 0
              then jsonb_agg(jsonb_build_object('period_id', s.id, 'label', s.label,
                                                'pct', round(100 * s.share)::int)
                             order by s.label)
         end
    from shares s;
$$;
revoke all on function private.period_race_rows(uuid, uuid[]) from public, anon, authenticated, service_role;

-- A unit's skills in a class: its own skills and the ones shared into it.
create function private.unit_skills(p_course_id uuid, p_unit_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(x.id), '{}') from (
    select lo.id from public.learning_objectives lo
     where lo.course_id = p_course_id and lo.unit_id = p_unit_id
       and lo.archived_at is null and lo.kind = 'skill'
    union
    select ss.objective_id from public.course_shared_skills ss
     where ss.course_id = p_course_id and ss.unit_id = p_unit_id
  ) x;
$$;
revoke all on function private.unit_skills(uuid, uuid) from public, anon, authenticated, service_role;

-- For a student on a practice: the race for that practice's unit (or, for a
-- practice in no unit, its own skills), with their own period marked. Null
-- when the race is off, the Quest look is off, or it doesn't qualify.
create function public.period_race(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_class uuid;
  v_course uuid;
  v_unit uuid;
  v_title text;
  v_skills uuid[];
  v_rows jsonb;
begin
  select a.class_id, c.course_id into v_class, v_course
    from public.assignments a join public.classes c on c.id = a.class_id
   where a.id = p_assignment_id;
  if v_class is null or not exists (
       select 1 from public.class_enrollments e
        where e.class_id = v_class and e.student_id = v_uid and e.status = 'active') then
    perform private.deny();
  end if;
  if not exists (select 1 from public.courses co where co.id = v_course and co.game_quest and co.game_race) then
    return null;
  end if;
  select ac.unit_id, u.title into v_unit, v_title
    from public.assignments a
    join public.activities ac on ac.review_id = a.review_id
    left join public.units u on u.id = ac.unit_id
   where a.id = p_assignment_id;
  v_skills := case when v_unit is not null then private.unit_skills(v_course, v_unit) end;
  if v_skills is null or cardinality(v_skills) = 0 then
    select array_agg(ao.objective_id) into v_skills
      from public.assignment_objectives ao where ao.assignment_id = p_assignment_id;
    v_title := null;
  end if;
  v_rows := private.period_race_rows(v_course, coalesce(v_skills, '{}'));
  if v_rows is null then
    return null;
  end if;
  return jsonb_build_object(
    'unit_title', v_title,
    'periods', (select jsonb_agg(r - 'period_id' || jsonb_build_object('mine', (r ->> 'period_id')::uuid = v_class))
                  from jsonb_array_elements(v_rows) r));
end;
$$;

-- For the teacher's class page: the race for the class's current unit. Null
-- when there's no current unit, the race is off, or it doesn't qualify.
create function public.course_period_race(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_unit uuid;
  v_title text;
  v_rows jsonb;
begin
  perform private.require_course_teacher(p_course_id);
  select co.current_unit_id, u.title into v_unit, v_title
    from public.courses co left join public.units u on u.id = co.current_unit_id
   where co.id = p_course_id and co.game_quest and co.game_race;
  if v_unit is null then
    return null;
  end if;
  v_rows := private.period_race_rows(p_course_id, private.unit_skills(p_course_id, v_unit));
  if v_rows is null then
    return null;
  end if;
  return jsonb_build_object('unit_title', v_title, 'periods', v_rows);
end;
$$;

revoke all on function public.class_star_activity(uuid) from public, anon, authenticated, service_role;
revoke all on function public.student_star_weeks(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.period_race(uuid) from public, anon, authenticated, service_role;
revoke all on function public.course_period_race(uuid) from public, anon, authenticated, service_role;
grant execute on function public.class_star_activity(uuid) to authenticated;
grant execute on function public.student_star_weeks(uuid, uuid) to authenticated;
grant execute on function public.period_race(uuid) to authenticated;
grant execute on function public.course_period_race(uuid) to authenticated;
