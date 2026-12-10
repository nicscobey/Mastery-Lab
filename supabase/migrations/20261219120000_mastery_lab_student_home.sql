-- =============================================================================
-- Student Home: what's due next (docs/due-days-design.md §5; build plan parts
-- A and B), using today's due times (no school calendar yet).
--
-- Additive: new columns, tables and functions only. Nothing the live app
-- reads changes shape.
--
--   1. Class colors: courses.color from a fixed palette of 8, given in order
--      when a class is made (existing classes filled in); the teacher can
--      change it (set_course_color).
--   2. Hiding past-due items on the student's Home (student_hidden_items):
--      the student's own rows, written only through hide_past_due_items and
--      show_hidden_item. Teachers never read it: Grades, Late and Missing,
--      Needs attention and Canvas sync are unchanged.
--   3. A quiz or test's skills for the student's Home ("proficient in 1 of 2
--      skills", "Study 1 skill"): my_test_skills. "New results" for
--      quizzes and tests released in the last 3 days: my_new_results.
--   4. The private calendar feed (§5.5): calendar_feeds keeps only the
--      SHA-256 of a 32-byte random token. make_calendar_feed returns a new
--      token once (revoking any old one), turn_off_calendar_feed revokes it,
--      and calendar_feed(token), the only function anon may call besides
--      keep_alive, returns that student's events.
--   5. Privileges
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Class colors
-- -----------------------------------------------------------------------------

-- The palette's names; the app holds the colors (accessible on white, and
-- always next to the class name, so a color never carries meaning alone).
create function private.course_colors()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['blue', 'teal', 'green', 'amber', 'purple', 'red', 'orange', 'pink'];
$$;

alter table public.courses add column color text;
update public.courses c
   set color = (private.course_colors())[((x.n - 1) % 8) + 1]
  from (select id, row_number() over (partition by teacher_id order by created_at, id) as n from public.courses) x
 where x.id = c.id;
alter table public.courses alter column color set not null;
alter table public.courses add constraint courses_color_check
  check (color = any (array['blue', 'teal', 'green', 'amber', 'purple', 'red', 'orange', 'pink']));

-- A new class gets the next color in order for its teacher.
create function private.tg_courses_color()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.color is null then
    new.color := (private.course_colors())[
      ((select count(*) from public.courses c where c.teacher_id = new.teacher_id) % 8) + 1];
  end if;
  return new;
end;
$$;

create trigger courses_color
  before insert on public.courses
  for each row execute function private.tg_courses_color();

create function public.set_course_color(p_course_id uuid, p_color text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_color is null or not (p_color = any (private.course_colors())) then
    raise exception 'mastery_lab: unknown color' using errcode = '22023';
  end if;
  update public.courses c set color = p_color where c.id = p_course_id and c.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Hiding past-due items
-- -----------------------------------------------------------------------------

-- item_id: the period row (assignments.id or lab_assignments.id).
create table public.student_hidden_items (
  student_id  uuid not null references public.profiles (id) on delete cascade,
  item_kind   text not null check (item_kind in ('practice', 'lab')),
  item_id     uuid not null,
  hidden_at   timestamptz not null default now(),
  primary key (student_id, item_kind, item_id)
);
alter table public.student_hidden_items enable row level security;

create policy student_hidden_items_select on public.student_hidden_items
  for select to authenticated
  using (student_id = (select auth.uid()));

-- The student's own due time for a practice or lab in one of their active
-- periods (their extension where they have one), or null when it isn't
-- theirs or has no due time.
create function private.my_item_due_at(p_kind text, p_item_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_kind
    when 'practice' then (
      select greatest(a.due_at, coalesce(sd.due_at, a.due_at))
        from public.assignments a
        join public.classes c on c.id = a.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = a.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = p_student_id
       where a.id = p_item_id and a.archived_at is null and a.opens_at <= now())
    when 'lab' then (
      select greatest(la.due_at, coalesce(sd.due_at, la.due_at))
        from public.lab_assignments la
        join public.classes c on c.id = la.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = la.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
       where la.id = p_item_id and la.archived_at is null and la.opens_at <= now())
  end;
$$;

-- Hide one or more of the student's own items whose due time has passed
-- (Hide, Hide all). Items that aren't theirs or aren't past due are skipped.
-- Returns how many are hidden now.
create function public.hide_past_due_items(p_kind text, p_item_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_n   integer;
begin
  if p_kind is null or p_kind not in ('practice', 'lab') then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  if p_item_ids is null or cardinality(p_item_ids) > 200 then
    raise exception 'mastery_lab: at most 200 items at once' using errcode = '22023';
  end if;
  insert into public.student_hidden_items (student_id, item_kind, item_id)
  select v_uid, p_kind, i.id
    from (select distinct unnest(p_item_ids) as id) i
   where private.my_item_due_at(p_kind, i.id, v_uid) < now()
  on conflict (student_id, item_kind, item_id) do nothing;
  select count(*) into v_n from public.student_hidden_items h
   where h.student_id = v_uid and h.item_kind = p_kind and h.item_id = any (p_item_ids);
  return v_n;
end;
$$;

-- "Show on Home": takes one item off the hidden list.
create function public.show_hidden_item(p_kind text, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  delete from public.student_hidden_items h
   where h.student_id = v_uid and h.item_kind = p_kind and h.item_id = p_item_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. A quiz or test's skills, for the student's Home
-- -----------------------------------------------------------------------------

-- The skills of the questions on each test in one of the student's active
-- periods (a random block's skill too), leaving out the hidden "Only on this
-- test" skill and archived skills. Only published, unarchived tests.
create function public.my_test_skills(p_assignment_ids uuid[])
returns table (assessment_assignment_id uuid, objective_id uuid, title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if cardinality(coalesce(p_assignment_ids, '{}')) > 100 then
    raise exception 'mastery_lab: at most 100 tests at once' using errcode = '22023';
  end if;
  return query
  select distinct aa.id, lo.id, lo.title
    from public.assessment_assignments aa
    join public.class_enrollments ce on ce.class_id = aa.class_id and ce.student_id = v_uid and ce.status = 'active'
    join public.assessments t on t.id = aa.assessment_id
    join public.assessment_items i on i.assessment_id = t.id
    left join public.questions q on q.id = i.question_id
    join public.learning_objectives lo on lo.id = coalesce(i.objective_id, q.objective_id)
   where aa.id = any (coalesce(p_assignment_ids, '{}'))
     and aa.archived_at is null and t.archived_at is null and t.status = 'published'
     and lo.id <> t.test_only_objective_id
     and lo.archived_at is null
   order by 1, 3;
end;
$$;

-- "New results" on the student's Home: their quizzes and tests whose result
-- was released to them in the last 3 days. Nothing stores when a result
-- reached a student, so it is worked out from the rule that released it:
-- "Release results" (results_released_at), on submit (the submit time of
-- the attempt that counts) or after the window closes (the later of the
-- period's close and their own), and never before they submitted. Only
-- what private.results_released already shows them; no scores here.
create function public.my_new_results()
returns table (assessment_assignment_id uuid, released_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.id, x.released_at
    from (
      select aa.id,
             greatest(at.submitted_at, least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end
             )) as released_at
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active'
         and private.results_released(cnt.id)
    ) x
   where x.released_at > now() - interval '3 days' and x.released_at <= now()
   order by x.released_at desc, x.id
   limit 20;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. The private calendar feed
-- -----------------------------------------------------------------------------

-- One link per student. token_hash: SHA-256 of the token (never the token).
-- "Make a new link" replaces the row; "Turn off" sets revoked_at.
create table public.calendar_feeds (
  student_id       uuid primary key references public.profiles (id) on delete cascade,
  token_hash       bytea not null unique check (octet_length(token_hash) = 32),
  created_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  last_fetched_at  timestamptz
);
alter table public.calendar_feeds enable row level security;

-- Nobody reads the table directly (my_calendar_feed says whether one is on).
create policy calendar_feeds_none on public.calendar_feeds
  for select to authenticated
  using (false);

create function private.calendar_token_hash(p_token text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
$$;

-- A new link: 32 random bytes, base64url (43 characters). Revokes the old
-- one (its hash is replaced). The token is returned only here.
create function public.make_calendar_feed()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('student');
  v_token text;
begin
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.calendar_feeds (student_id, token_hash)
  values (v_uid, private.calendar_token_hash(v_token))
  on conflict (student_id) do update
    set token_hash = excluded.token_hash, created_at = now(), revoked_at = null, last_fetched_at = null;
  return v_token;
end;
$$;

-- "Turn off calendar link": the link stops working.
create function public.turn_off_calendar_feed()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  update public.calendar_feeds f set revoked_at = coalesce(f.revoked_at, now()) where f.student_id = v_uid;
end;
$$;

-- Whether the student has a link on, and when it was made and last read.
create function public.my_calendar_feed()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_feed public.calendar_feeds;
begin
  select * into v_feed from public.calendar_feeds f where f.student_id = v_uid;
  return jsonb_build_object('on', v_feed.student_id is not null and v_feed.revoked_at is null,
                            'created_at', v_feed.created_at, 'last_fetched_at', v_feed.last_fetched_at);
end;
$$;

-- The feed: for a live link, that student's quizzes and tests (opens to
-- closes) and homework with a due time (practice and labs), in their active
-- periods, from 14 days ago to 60 days ahead, nothing archived, only what
-- they can already see (opened). Never scores, proficiency, notes, extra-time
-- multipliers, time limits (a time limit would show extra time if the
-- calendar is shared) or other students. Null for an unknown or revoked link.
-- last_fetched_at is written at most once every 5 minutes.
create function public.calendar_feed(p_token text)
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
    ) x), '[]'::jsonb));
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.student_hidden_items, public.calendar_feeds from anon, authenticated, service_role;
grant select on public.student_hidden_items to authenticated;

revoke all on function
  private.course_colors(),
  private.tg_courses_color(),
  private.my_item_due_at(text, uuid, uuid),
  private.calendar_token_hash(text),
  public.set_course_color(uuid, text),
  public.hide_past_due_items(text, uuid[]),
  public.show_hidden_item(text, uuid),
  public.my_test_skills(uuid[]),
  public.my_new_results(),
  public.make_calendar_feed(),
  public.turn_off_calendar_feed(),
  public.my_calendar_feed(),
  public.calendar_feed(text)
from public, anon, authenticated, service_role;

grant execute on function
  public.set_course_color(uuid, text),
  public.hide_past_due_items(text, uuid[]),
  public.show_hidden_item(text, uuid),
  public.my_test_skills(uuid[]),
  public.my_new_results(),
  public.make_calendar_feed(),
  public.turn_off_calendar_feed(),
  public.my_calendar_feed(),
  public.calendar_feed(text)
to authenticated;

-- The feed link works without signing in (a calendar app fetches it).
grant execute on function public.calendar_feed(text) to anon;
