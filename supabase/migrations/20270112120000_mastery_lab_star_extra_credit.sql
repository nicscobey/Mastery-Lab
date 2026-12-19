-- Mastery Lab: Game mode step 3, part 3 (GS3): extra credit for stars.
-- Built on Nic's "go GS3" (2026-12-19), from the plan in docs/review/README.md.
--
--   * star_extra_credit: a teacher's extra-credit item for stars, for one
--     unit or one practice (off unless the teacher adds one): its points, its
--     gradebook category, a star target, whether stars after the due date
--     count, whether students see it before the due date, and whether they
--     see the target. Teachers read their own; writes go through the RPCs.
--   * save_star_extra_credit: add or change one (the class teacher only).
--   * star_extra_credit_grades(class): for its teacher, each student's stars
--     and points on each item.
--   * my_star_extra_credit(class): for a student, the items they may see
--     (after the due date, or before it when the teacher allows), with their
--     own points; the target only when the teacher shows it.
--
-- Additive. Nothing changes a stored score, an attempt, a level, a practice's
-- own grade or how any of them is read: the item is worked out from stars
-- when it's read, and it's its own item.

create table public.star_extra_credit (
  id                uuid primary key default gen_random_uuid(),
  teacher_id        uuid not null,
  course_id         uuid not null,
  -- Exactly one: a unit, or one practice (its review).
  unit_id           uuid,
  review_id         uuid references public.reviews (id) on delete restrict,
  category_id       uuid not null,
  points            numeric(5, 2) not null check (points > 0 and points <= 100),
  star_target       integer not null check (star_target between 1 and 10000),
  count_after_due   boolean not null default false,
  show_before_due   boolean not null default false,
  show_target       boolean not null default false,
  enabled           boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint star_extra_credit_one_scope check ((unit_id is null) <> (review_id is null)),
  constraint star_extra_credit_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict,
  constraint star_extra_credit_unit_fk foreign key (unit_id, course_id)
    references public.units (id, course_id) on delete restrict,
  constraint star_extra_credit_category_fk foreign key (category_id, course_id)
    references public.gradebook_categories (id, course_id) on delete restrict
);
create unique index star_extra_credit_unit_key on public.star_extra_credit (course_id, unit_id) where unit_id is not null;
create unique index star_extra_credit_review_key on public.star_extra_credit (course_id, review_id) where review_id is not null;

create trigger star_extra_credit_immutable
  before update on public.star_extra_credit
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'course_id', 'unit_id', 'review_id', 'created_at');

alter table public.star_extra_credit enable row level security;
create policy star_extra_credit_select on public.star_extra_credit
  for select to authenticated using (teacher_id = (select auth.uid()));
revoke all on public.star_extra_credit from public, anon, authenticated, service_role;
grant select on public.star_extra_credit to authenticated;

-- Add (p_id null) or change one item. Settings keys: unit_id or review_id
-- (adding only), category_id, points, star_target, count_after_due,
-- show_before_due, show_target, enabled. Returns the item's id.
create function public.save_star_extra_credit(p_course_id uuid, p_id uuid, p_settings jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id uuid := p_id;
  v_key text;
  v_val jsonb;
  v_unit uuid;
  v_review uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;

  if v_id is null then
    -- Adding: one unit or one practice of this class, a category of this
    -- class, points and a target.
    v_unit := nullif(p_settings ->> 'unit_id', '')::uuid;
    v_review := nullif(p_settings ->> 'review_id', '')::uuid;
    if (v_unit is null) = (v_review is null) then
      raise exception 'mastery_lab: choose a unit or one practice for the extra credit' using errcode = '22023';
    end if;
    if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = p_course_id) then
      perform private.deny();
    end if;
    if v_review is not null and not exists (
         select 1 from public.activities ac where ac.review_id = v_review and ac.course_id = p_course_id) then
      perform private.deny();
    end if;
    if exists (select 1 from public.star_extra_credit x
                where x.course_id = p_course_id
                  and (x.unit_id = v_unit or x.review_id = v_review)) then
      raise exception 'mastery_lab: that already has extra credit for stars; change the one there' using errcode = '22023';
    end if;
    if p_settings ->> 'category_id' is null or p_settings ->> 'points' is null or p_settings ->> 'star_target' is null then
      raise exception 'mastery_lab: extra credit needs points, a category and a star target' using errcode = '22023';
    end if;
    insert into public.star_extra_credit (teacher_id, course_id, unit_id, review_id, category_id, points, star_target)
    select v_uid, p_course_id, v_unit, v_review, gc.id, 1, 1
      from public.gradebook_categories gc
     where gc.id = (p_settings ->> 'category_id')::uuid and gc.course_id = p_course_id
    returning id into v_id;
    if v_id is null then
      perform private.deny();
    end if;
  elsif not exists (select 1 from public.star_extra_credit x where x.id = v_id and x.course_id = p_course_id) then
    perform private.deny();
  end if;

  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if v_key in ('unit_id', 'review_id') then
      if p_id is not null then
        raise exception 'mastery_lab: what extra credit is for can''t change; turn it off and add another' using errcode = '22023';
      end if;
    elsif v_key = 'category_id' then
      if not exists (select 1 from public.gradebook_categories gc
                      where gc.id = (v_val #>> '{}')::uuid and gc.course_id = p_course_id) then
        perform private.deny();
      end if;
      update public.star_extra_credit x set category_id = (v_val #>> '{}')::uuid where x.id = v_id;
    elsif v_key = 'points' then
      if jsonb_typeof(v_val) <> 'number' or v_val::numeric <= 0 or v_val::numeric > 100
         or v_val::numeric <> round(v_val::numeric, 2) then
        raise exception 'mastery_lab: extra credit points must be more than 0 and at most 100' using errcode = '22023';
      end if;
      update public.star_extra_credit x set points = v_val::numeric where x.id = v_id;
    elsif v_key = 'star_target' then
      if jsonb_typeof(v_val) <> 'number' or v_val::numeric <> trunc(v_val::numeric) or v_val::numeric not between 1 and 10000 then
        raise exception 'mastery_lab: the star target must be a whole number from 1 to 10000' using errcode = '22023';
      end if;
      update public.star_extra_credit x set star_target = v_val::int where x.id = v_id;
    elsif v_key in ('count_after_due', 'show_before_due', 'show_target', 'enabled') then
      if jsonb_typeof(v_val) <> 'boolean' then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      update public.star_extra_credit x
         set count_after_due = case when v_key = 'count_after_due' then v_val::boolean else x.count_after_due end,
             show_before_due = case when v_key = 'show_before_due' then v_val::boolean else x.show_before_due end,
             show_target = case when v_key = 'show_target' then v_val::boolean else x.show_target end,
             enabled = case when v_key = 'enabled' then v_val::boolean else x.enabled end
       where x.id = v_id;
    else
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  update public.star_extra_credit x set updated_at = now() where x.id = v_id;
  return v_id;
end;
$$;

-- Each student's stars and points on each switched-on item of a class.
-- Stars count when they came from a practice the item covers, in this
-- class, and (unless the item counts later ones) by that practice's due date
-- for that student, their own later Due included. A practice with no due
-- date counts all its stars. Due: the latest such due date across the
-- item's practices, for that student (null when none has one).
create function private.star_extra_credit_rows(p_course_id uuid, p_student_id uuid)
returns table (item_id uuid, student_id uuid, stars int, points numeric, due_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with items as (
    select x.* from public.star_extra_credit x where x.course_id = p_course_id and x.enabled
  ), covered as (
    -- The item's practices: their assignments in this class's periods.
    select i.id as item_id, a.id as assignment_id
      from items i
      join public.activities ac on ac.course_id = p_course_id and ac.review_id is not null
                               and (ac.review_id = i.review_id or ac.unit_id = i.unit_id)
      join public.assignments a on a.review_id = ac.review_id
      join public.classes c on c.id = a.class_id and c.course_id = p_course_id
  ), students as (
    select distinct e.student_id
      from public.class_enrollments e join public.classes c on c.id = e.class_id
     where c.course_id = p_course_id and (p_student_id is null or e.student_id = p_student_id)
  ), counted as (
    select cv.item_id, se.student_id, sum(se.stars)::int as stars
      from covered cv
      join items i on i.id = cv.item_id
      join public.star_events se on se.assignment_id = cv.assignment_id
     where (p_student_id is null or se.student_id = p_student_id)
       and (i.count_after_due
            or private.effective_due_at(cv.assignment_id, se.student_id) is null
            or se.created_at <= private.effective_due_at(cv.assignment_id, se.student_id))
     group by cv.item_id, se.student_id
  ), dues as (
    select cv.item_id, s.student_id, max(private.effective_due_at(cv.assignment_id, s.student_id)) as due_at
      from covered cv
      join public.assignments a on a.id = cv.assignment_id
      join public.class_enrollments e on e.class_id = a.class_id
      join students s on s.student_id = e.student_id
     group by cv.item_id, s.student_id
  )
  select i.id, s.student_id, coalesce(c.stars, 0),
         round(i.points * least(1, coalesce(c.stars, 0)::numeric / i.star_target), 2),
         d.due_at
    from items i
    cross join students s
    left join counted c on c.item_id = i.id and c.student_id = s.student_id
    left join dues d on d.item_id = i.id and d.student_id = s.student_id;
$$;
revoke all on function private.star_extra_credit_rows(uuid, uuid) from public, anon, authenticated, service_role;

create function public.star_extra_credit_grades(p_course_id uuid)
returns table (item_id uuid, student_id uuid, stars int, points numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return query select r.item_id, r.student_id, r.stars, r.points
                 from private.star_extra_credit_rows(p_course_id, null) r;
end;
$$;

-- A student's own extra credit: only items past their due date, or shown
-- before it by the teacher (an item with no due date shows only then).
create function public.my_star_extra_credit(p_course_id uuid)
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
     where x.show_before_due or (r.due_at is not null and r.due_at <= now());
end;
$$;

revoke all on function public.save_star_extra_credit(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.star_extra_credit_grades(uuid) from public, anon, authenticated, service_role;
revoke all on function public.my_star_extra_credit(uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_star_extra_credit(uuid, uuid, jsonb) to authenticated;
grant execute on function public.star_extra_credit_grades(uuid) to authenticated;
grant execute on function public.my_star_extra_credit(uuid) to authenticated;
