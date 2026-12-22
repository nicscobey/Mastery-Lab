-- =============================================================================
-- STEMwise: points or percent on the Grades page (docs/class-grade-design.md,
-- "Points or percent").
--
-- Two columns that only say how a score is written. No score, grade or view
-- changes, and both start as today's behavior, so the database can (and must)
-- go live before the code.
--
--   courses.grade_view            the class's default: 'mixed' (assessments in
--                                 points, everything else in percent, as
--                                 before), 'percent' or 'points'
--   activities.grade_view         one item's own choice; null follows the class
--   public.set_course_grade_view  the class's default (its teacher)
--   public.set_item_grade_view    an item's choice (its teacher). Choosing what
--                                 the class already does clears it, so the item
--                                 follows the class again
-- =============================================================================

alter table public.courses
  add column grade_view text not null default 'mixed'
    constraint courses_grade_view_check check (grade_view in ('mixed', 'percent', 'points'));
comment on column public.courses.grade_view is
  'How the Grades page writes scores: mixed = assessments in points, the rest in percent.';

alter table public.activities
  add column grade_view text
    constraint activities_grade_view_check check (grade_view in ('percent', 'points'));
comment on column public.activities.grade_view is
  'How the Grades page writes this item''s scores; null follows courses.grade_view.';

create function public.set_course_grade_view(p_course_id uuid, p_view text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_view is null or p_view not in ('mixed', 'percent', 'points') then
    raise exception 'mastery_lab: choose points, percent or both' using errcode = '22023';
  end if;
  update public.courses c set grade_view = p_view where c.id = p_course_id;
  return p_view;
end;
$$;

create function public.set_item_grade_view(p_activity_id uuid, p_view text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_kind    text;
  v_default text;
begin
  select a.kind, case co.grade_view
           when 'mixed' then case when a.kind = 'test' then 'points' else 'percent' end
           else co.grade_view end
    into v_kind, v_default
    from public.activities a join public.courses co on co.id = a.course_id
   where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_kind is null or v_kind not in ('practice', 'lab', 'test', 'video', 'handin') then
    perform private.deny();
  end if;
  if p_view is null or p_view not in ('percent', 'points') then
    raise exception 'mastery_lab: choose points or percent' using errcode = '22023';
  end if;
  update public.activities a set grade_view = nullif(p_view, v_default) where a.id = p_activity_id;
end;
$$;

revoke all on function public.set_course_grade_view(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.set_item_grade_view(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_course_grade_view(uuid, text) to authenticated;
grant execute on function public.set_item_grade_view(uuid, text) to authenticated;
