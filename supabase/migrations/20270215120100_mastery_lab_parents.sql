-- =============================================================================
-- STEMwise: parents (docs/roles-design.md §3–4), part 2 of 2.
--
-- A parent is linked to a student with a one-use family code the student
-- makes (as Canvas's observer pairing codes). A parent sees only their
-- linked students, read-only, and only what those students can see
-- themselves: classes, what's due, and skill levels. Parents get no table
-- access to students' data: everything comes from the security definer
-- functions below, which first check "is the caller a parent linked to
-- this student?" and return nothing if not (fail closed).
--
--   1. parent_links and parent_family_codes (RLS; codes stored hashed)
--   2. Student: make_family_code, my_family
--   3. Parent: link_family_code, my_linked_students, parent_student_view
--      Teacher: student_parents (who is linked); admin: remove_parent_link
--   4. Privileges
--
-- New tables only; nothing existing changes. Can go live before the code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.parent_links (
  parent_id   uuid not null references public.profiles (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (parent_id, student_id),
  constraint parent_links_not_self check (parent_id <> student_id)
);
create index parent_links_student_idx on public.parent_links (student_id);
alter table public.parent_links enable row level security;

-- A parent sees their own links; a student sees who is linked to them; admins see all.
create policy parent_links_select on public.parent_links
  for select to authenticated
  using (parent_id = (select auth.uid()) or student_id = (select auth.uid()) or (select private.is_admin()));

-- A student's family code: 6 characters, one use, 7 days. Only its hash is kept.
create table public.parent_family_codes (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles (id) on delete cascade,
  code_hash   text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  used_by     uuid references public.profiles (id) on delete set null,
  constraint parent_family_codes_expiry check (expires_at > created_at)
);
create index parent_family_codes_student_idx on public.parent_family_codes (student_id);
alter table public.parent_family_codes enable row level security;

-- Nobody reads the table directly (my_family says whether a code is waiting).
create policy parent_family_codes_none on public.parent_family_codes
  for select to authenticated
  using (false);

-- -----------------------------------------------------------------------------
-- 2. The student's side
-- -----------------------------------------------------------------------------

-- 6 characters without look-alikes (no I, O, 0 or 1): about a billion codes.
create function private.generate_family_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(6);
  v_code text := '';
  i int;
begin
  for i in 0..5 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- A student makes a family code for a parent. Any code still waiting stops
-- working (one at a time). Returns the code once; only its hash is stored.
create function public.make_family_code()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_code text;
  v_expires timestamptz := now() + interval '7 days';
begin
  perform private.lock_user(v_uid);
  update public.parent_family_codes f
     set expires_at = greatest(f.created_at + interval '1 microsecond', now())
   where f.student_id = v_uid and f.used_at is null and f.expires_at > now();
  loop
    v_code := private.generate_family_code();
    exit when not exists (select 1 from public.parent_family_codes f where f.code_hash = private.hash_code(v_code));
  end loop;
  insert into public.parent_family_codes (student_id, code_hash, expires_at)
  values (v_uid, private.hash_code(v_code), v_expires);
  return jsonb_build_object('code', v_code, 'expires_at', v_expires);
end;
$$;

-- The student's Family access: who is linked, and whether a code is waiting
-- (its expiry, never the code).
create function public.my_family()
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
    'code_expires_at', (
      select max(f.expires_at) from public.parent_family_codes f
       where f.student_id = v_uid and f.used_at is null and f.expires_at > now()));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. The parent's side
-- -----------------------------------------------------------------------------

-- Anyone signed in can enter a family code; a right one makes them a parent
-- of that student. Rate-limited like class codes (5 wrong in 15 minutes, 20
-- a day). Failures are returned, not raised, so the attempt log row stays:
-- {"status": "linked" | "already_linked" | "invalid" | "rate_limited", "name"}.
create function public.link_family_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_user();
  v_code public.parent_family_codes;
  v_name text;
begin
  perform private.lock_user(v_uid);
  if private.is_rate_limited(v_uid, 'parent_link') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select f.* into v_code
    from public.parent_family_codes f
   where f.code_hash = private.hash_code(upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')))
   for no key update;

  -- Unknown, used, expired, or the student's own code: all the same answer.
  if v_code.id is null or v_code.used_at is not null or v_code.expires_at <= now() or v_code.student_id = v_uid then
    insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'parent_link', false);
    return jsonb_build_object('status', 'invalid');
  end if;

  select p.display_name into v_name from public.profiles p where p.id = v_code.student_id;
  update public.parent_family_codes f set used_at = now(), used_by = v_uid where f.id = v_code.id;
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'parent_link', true);
  if exists (select 1 from public.parent_links l where l.parent_id = v_uid and l.student_id = v_code.student_id) then
    return jsonb_build_object('status', 'already_linked', 'name', v_name);
  end if;
  insert into public.user_roles (user_id, role) values (v_uid, 'parent') on conflict do nothing;
  insert into public.parent_links (parent_id, student_id) values (v_uid, v_code.student_id);
  return jsonb_build_object('status', 'linked', 'name', v_name);
end;
$$;

-- The caller's linked students (empty for anyone who isn't a parent).
create function public.my_linked_students()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.student_id, 'name', p.display_name) order by p.display_name, l.student_id), '[]'::jsonb)
    from public.parent_links l
    join public.profiles p on p.id = l.student_id
   where l.parent_id = (select auth.uid());
$$;

-- What's due for one student, in their active periods, between two times:
-- the same items and dates as their private calendar feed (calendar_feed),
-- so only what they can already see (opened, not hidden, not archived).
-- Never scores, extra time or other students.
create function private.student_due_events(p_student_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(e order by e->>'starts_at', e->>'id'), '[]'::jsonb) from (
    select jsonb_build_object(
             'kind', t.kind, 'id', aa.id, 'title', t.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
             'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
     where ce.student_id = p_student_id and ce.status = 'active'
       and private.test_student_opens_at(aa.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'practice', 'id', a.id, 'title', r.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assignments a on a.class_id = c.id and a.archived_at is null and a.opens_at <= now()
      join public.reviews r on r.id = a.review_id
      left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between p_from and p_to
       and private.practice_unit_shown(c.course_id, a.review_id)
    union all
    select jsonb_build_object(
             'kind', 'lab', 'id', la.id, 'title', null, 'lab_id', la.lab_id, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and la.opens_at <= now()
      join public.activities act on act.id = la.activity_id and act.archived_at is null
      left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between p_from and p_to
       and private.unit_shown(act.unit_id)
    union all
    select jsonb_build_object(
             'kind', 'video', 'id', va.id, 'title', v.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.video_assignments va on va.class_id = c.id and va.archived_at is null and va.opens_at <= now()
      join public.videos v on v.id = va.video_id and v.archived_at is null
      left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'handin', 'id', ha.id, 'title', h.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and ha.opens_at <= now()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ce.student_id = p_student_id and ce.status = 'active'
       and private.hand_in_due_at(ha.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
  ) x;
$$;

-- One linked student, read-only: their classes (active periods, nothing
-- archived), what's due from 7 days ago to 21 days ahead, and their skill
-- levels in those classes. Null unless the caller is a parent linked to
-- this student (fail closed: no link, no data).
create function public.parent_student_view(p_student_id uuid)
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
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'period', c.section, 'teacher', tp.display_name)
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
-- 3b. Teachers and admins
-- -----------------------------------------------------------------------------

-- A teacher sees who is linked to a student in one of their classes (names
-- and since when, nothing else). Null for any other student.
create function public.student_parents(p_student_id uuid)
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
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', p.display_name, 'linked_at', l.created_at) order by l.created_at)
      from public.parent_links l
      join public.profiles p on p.id = l.parent_id
     where l.student_id = p_student_id), '[]'::jsonb);
end;
$$;

-- Only an admin removes a link (as in Canvas). The parent role stays (roles
-- are append-only); with no links it shows nothing.
create function public.remove_parent_link(p_parent_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.lock_user(p_parent_id);
  delete from public.parent_links l where l.parent_id = p_parent_id and l.student_id = p_student_id;
  if not found then
    raise exception 'mastery_lab: that family link is already gone' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.parent_links, public.parent_family_codes from anon, authenticated, service_role;
grant select on public.parent_links to authenticated;

revoke all on function
  private.generate_family_code(),
  private.student_due_events(uuid, timestamptz, timestamptz),
  public.make_family_code(),
  public.my_family(),
  public.link_family_code(text),
  public.my_linked_students(),
  public.parent_student_view(uuid),
  public.student_parents(uuid),
  public.remove_parent_link(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.make_family_code(),
  public.my_family(),
  public.link_family_code(text),
  public.my_linked_students(),
  public.parent_student_view(uuid),
  public.student_parents(uuid),
  public.remove_parent_link(uuid, uuid)
to authenticated;
