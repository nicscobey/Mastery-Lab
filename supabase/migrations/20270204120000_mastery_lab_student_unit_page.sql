-- U4: the student's class page (docs/units-page-design.md §4).
--
-- 1. Scheduled work: practice and labs a period's students will get on a
--    date show as "Opens Mon Jan 12" (decision 2), with only their kind,
--    title, place in the unit and that date. Nothing else about them, and
--    nothing in a hidden unit (or one whose date hasn't come).
-- 2. "✓ Opened" on resources: a student's own record of having opened a
--    resource. Never graded, never shown to anyone else.
--
-- Adds only. Undo: drop the function, the table and its function.

-- ---------------------------------------------------------------------------
-- 1. Scheduled work
-- ---------------------------------------------------------------------------

create function public.my_upcoming_work()
returns table (
  kind        text,
  course_id   uuid,
  unit_id     uuid,
  activity_id uuid,
  item_position integer,
  title       text,
  lab_id      text,
  opens_at    timestamptz
)
language sql
stable security definer
set search_path = ''
as $$
  -- Practice the student's active period gets later.
  select 'practice', c.course_id, act.unit_id, act.id, act.position, r.title, null::text, a.opens_at
    from public.class_enrollments ce
    join public.assignments a on a.class_id = ce.class_id
    join public.classes c on c.id = a.class_id
    join public.reviews r on r.id = a.review_id
    join public.activities act on act.course_id = c.course_id and act.review_id = a.review_id and act.archived_at is null
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and a.archived_at is null
     and c.archived_at is null
     and a.opens_at > now()
     and private.unit_shown(act.unit_id)
  union all
  -- Labs the student's active period gets later.
  select 'lab', c.course_id, act.unit_id, act.id, act.position, null::text, la.lab_id, la.opens_at
    from public.class_enrollments ce
    join public.lab_assignments la on la.class_id = ce.class_id
    join public.classes c on c.id = la.class_id
    join public.activities act on act.id = la.activity_id
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and la.archived_at is null
     and act.archived_at is null
     and c.archived_at is null
     and la.opens_at > now()
     and private.unit_shown(act.unit_id);
$$;

revoke all on function public.my_upcoming_work() from public, anon, authenticated, service_role;
grant execute on function public.my_upcoming_work() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Resources a student has opened
-- ---------------------------------------------------------------------------

create table public.resource_opens (
  student_id  uuid not null references public.profiles (id) on delete cascade,
  resource_id uuid not null references public.resources (id) on delete cascade,
  opened_at   timestamptz not null default now(),
  primary key (student_id, resource_id)
);

alter table public.resource_opens enable row level security;

-- A student reads only their own; nobody writes but the function below.
create policy resource_opens_own on public.resource_opens for select to authenticated
  using (student_id = (select auth.uid()));

revoke all on public.resource_opens from public, anon, authenticated, service_role;
grant select on public.resource_opens to authenticated;

-- Called when a student opens a resource they can read. The resource's own
-- teacher (who can read it too) isn't recorded. Opening twice keeps the first.
create function public.mark_resource_opened(p_resource_id uuid)
returns void
language plpgsql
volatile security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'mastery_lab: not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.resources r where r.id = p_resource_id and r.teacher_id = (select auth.uid())) then
    return;
  end if;
  if not private.can_read_resource(p_resource_id) then
    raise exception 'mastery_lab: that resource isn''t open to you' using errcode = '42501';
  end if;
  insert into public.resource_opens (student_id, resource_id)
  values ((select auth.uid()), p_resource_id)
  on conflict (student_id, resource_id) do nothing;
end;
$$;

revoke all on function public.mark_resource_opened(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mark_resource_opened(uuid) to authenticated;
