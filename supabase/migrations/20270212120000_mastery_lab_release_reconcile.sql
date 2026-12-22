-- =============================================================================
-- The Dec 20 release: two lines of work meet (docs/review/release-dec20.md).
--
-- Migrations 20270112 to 20270116 (GS3 extra credit for stars, C1 the Home
-- calendar, H1/H2 photo hand-ins, G1/G2 the grader) were built without
-- 20270117 to 20270211 (number answers, pictures, rich text, resources,
-- units: show and hide, headings, links and files, the student's unit page,
-- week by week, hiding rules, Canvas imports), and the other way round.
-- Run in order, the later ones rebuilt some shared objects without the
-- hand-in. This puts back both lines' behavior, object by object:
--
--   1. activities: the kind 'handin' (and its hand_in_id column) is allowed
--      again next to resources, headings, text, links and files
--      (activities_kind_check, activities_kind_columns), and hand_in_id can't
--      change once set (the activities_immutable trigger), as 20270114 meant.
--   2. public.calendar_feed: hand-ins with a due time are back in a
--      student's calendar feed (20270114), and, like every other item since
--      20270130, only when their unit is shown.
--   3. Hand-ins in a unit that isn't shown (U1, 20270130): students can't
--      read them (private.can_see_hand_in, behind the read rules on hand_ins
--      and hand_in_assignments), and can't add pages or hand in
--      (private.tg_unit_shown_guard, now on hand_in_pages and
--      hand_in_versions too). The class's teacher is let through.
--   4. public.my_star_extra_credit (GS3): a student no longer gets the
--      extra credit line of a unit (or a practice) that isn't shown, so a
--      hidden unit's name never leaves the database for them.
--
-- Nothing here changes stored scores, grades, attempts or hand-ins. Adds
-- back allowed values only: it can't fail on existing rows. The database can
-- go live before the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. activities: every kind, both lines
-- -----------------------------------------------------------------------------

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check
  check (kind in ('practice', 'lab', 'test', 'video', 'handin', 'resource', 'heading', 'text', 'link', 'file'));
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'handin') = (hand_in_id is not null))
  and ((kind = 'resource') = (resource_id is not null))
  and ((kind in ('heading', 'text', 'link', 'file')) = (note_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'video_id', 'hand_in_id', 'resource_id',
    'note_id', 'created_at');


-- -----------------------------------------------------------------------------
-- 2. A student's calendar feed: as in 20270130120000, plus hand-ins
--    (20270114120000), each only when its unit is shown.
-- -----------------------------------------------------------------------------

create or replace function public.calendar_feed(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feed public.calendar_feeds;
  v_from timestamptz := now() - interval '14 days';
  v_to   timestamptz := now() + interval '60 days';
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v_feed from public.calendar_feeds f
   where f.token_hash = private.calendar_token_hash(p_token) and f.revoked_at is null;
  if v_feed.student_id is null then
    return null;
  end if;
  if v_feed.last_fetched_at is null or v_feed.last_fetched_at < now() - interval '5 minutes' then
    update public.calendar_feeds f set last_fetched_at = now() where f.student_id = v_feed.student_id;
  end if;

  return jsonb_build_object('generated_at', now(), 'events', coalesce((
    select jsonb_agg(e order by e->>'starts_at', e->>'id') from (
      -- Quizzes and tests: the student's own window and extra time.
      select jsonb_build_object(
               'kind', t.kind, 'id', aa.id, 'title', t.title, 'class', co.name, 'period', c.section,
               'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
               'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and private.test_student_opens_at(aa.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
      union all
      -- Practice with a due time, once it has opened.
      select jsonb_build_object(
               'kind', 'practice', 'id', a.id, 'title', r.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assignments a on a.class_id = c.id and a.archived_at is null and a.opens_at <= now()
        join public.reviews r on r.id = a.review_id
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between v_from and v_to
         and private.practice_unit_shown(c.course_id, a.review_id)
      union all
      -- Labs with a due time, once opened (the app names the lab from lab_id).
      select jsonb_build_object(
               'kind', 'lab', 'id', la.id, 'title', null, 'lab_id', la.lab_id, 'class', co.name, 'period', c.section,
               'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and la.opens_at <= now()
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between v_from and v_to
         and private.unit_shown(act.unit_id)
      union all
      -- Videos with a due time, once opened.
      select jsonb_build_object(
               'kind', 'video', 'id', va.id, 'title', v.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.video_assignments va on va.class_id = c.id and va.archived_at is null and va.opens_at <= now()
        join public.videos v on v.id = va.video_id and v.archived_at is null
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
      union all
      -- Hand-ins with a due time, once opened.
      select jsonb_build_object(
               'kind', 'handin', 'id', ha.id, 'title', h.title, 'class', co.name, 'period', c.section,
               'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and ha.opens_at <= now()
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and private.hand_in_due_at(ha.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
    ) x), '[]'::jsonb));
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Hand-ins in a unit that isn't shown
-- -----------------------------------------------------------------------------

-- As in 20270114120000, plus its unit being shown (fails closed: a hand-in
-- with no placement row isn't seen).
create or replace function private.can_see_hand_in(p_hand_in_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select exists (
    select 1
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
     where ha.hand_in_id = p_hand_in_id and ha.archived_at is null and ha.opens_at <= now()
       and private.unit_shown(act.unit_id)
  );
$$;

-- As in 20270130120000, plus a hand-in's pages and versions: adding a page
-- or handing in is refused while its unit isn't shown.
create or replace function private.tg_unit_shown_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_unit uuid;
  v_teacher uuid;
  v_found boolean := false;
begin
  if new.assignment_id is null then
    return new;                       -- a lab in free play: not in a class
  end if;
  if tg_table_name = 'practice_attempts' then
    select act.unit_id, a.teacher_id, true into v_unit, v_teacher, v_found
      from public.assignments a
      join public.classes c on c.id = a.class_id
      join public.activities act on act.course_id = c.course_id and act.review_id = a.review_id
     where a.id = new.assignment_id
     order by private.unit_shown(act.unit_id)   -- false first: any hidden copy refuses
     limit 1;
  elsif tg_table_name = 'assessment_attempts' then
    select act.unit_id, aa.teacher_id, true into v_unit, v_teacher, v_found
      from public.assessment_assignments aa
      join public.classes c on c.id = aa.class_id
      join public.activities act on act.course_id = c.course_id and act.assessment_id = aa.assessment_id
     where aa.id = new.assignment_id
     limit 1;
  elsif tg_table_name = 'lab_attempts' then
    select act.unit_id, la.teacher_id, true into v_unit, v_teacher, v_found
      from public.lab_assignments la
      join public.activities act on act.id = la.activity_id
     where la.id = new.assignment_id
     limit 1;
  elsif tg_table_name = 'video_progress' then
    select act.unit_id, va.teacher_id, true into v_unit, v_teacher, v_found
      from public.video_assignments va
      join public.classes c on c.id = va.class_id
      join public.activities act on act.course_id = c.course_id and act.video_id = va.video_id
     where va.id = new.assignment_id
     limit 1;
  elsif tg_table_name in ('hand_in_pages', 'hand_in_versions') then
    select act.unit_id, ha.teacher_id, true into v_unit, v_teacher, v_found
      from public.hand_in_assignments ha
      join public.activities act on act.hand_in_id = ha.hand_in_id
     where ha.id = new.assignment_id
     limit 1;
  end if;
  if v_found and not private.unit_shown(v_unit) and v_teacher is distinct from (select auth.uid()) then
    raise exception 'mastery_lab: your teacher hasn''t opened this yet' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger hand_in_pages_unit_shown
  before insert on public.hand_in_pages
  for each row execute function private.tg_unit_shown_guard();
create trigger hand_in_versions_unit_shown
  before insert on public.hand_in_versions
  for each row execute function private.tg_unit_shown_guard();


-- -----------------------------------------------------------------------------
-- 4. Extra credit for stars: only what's in a shown unit
-- -----------------------------------------------------------------------------

-- As in 20270112120000, plus the item's unit (or its practice's unit) being shown.
create or replace function public.my_star_extra_credit(p_course_id uuid)
returns table (item_id uuid, unit_id uuid, review_id uuid, title text, points numeric, possible numeric,
               stars int, star_target int, due_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = v_uid and e.status = 'active') then
    perform private.deny();
  end if;
  return query
    select x.id, x.unit_id, x.review_id,
           coalesce(u.title, rv.title, 'Practice'),
           r.points, x.points, r.stars,
           case when x.show_target then x.star_target end,
           r.due_at
      from private.star_extra_credit_rows(p_course_id, v_uid) r
      join public.star_extra_credit x on x.id = r.item_id
      left join public.units u on u.id = x.unit_id
      left join public.reviews rv on rv.id = x.review_id
     where (x.show_before_due or (r.due_at is not null and r.due_at <= now()))
       and private.unit_shown(x.unit_id)
       and (x.review_id is null or private.practice_unit_shown(p_course_id, x.review_id));
end;
$$;

-- create or replace keeps each function's grants (calendar_feed: anon and
-- authenticated; the private helpers: as 20270114120000 and 20270130120000
-- set them; my_star_extra_credit: authenticated). Said again here so this file
-- reads on its own.
revoke all on function public.calendar_feed(text) from public;
revoke all on function private.tg_unit_shown_guard() from public, anon, authenticated, service_role;
revoke all on function public.my_star_extra_credit(uuid) from public, anon;
