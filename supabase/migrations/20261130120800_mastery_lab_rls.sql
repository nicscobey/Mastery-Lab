-- =============================================================================
-- Mastery Lab — 09: Row Level Security (all 29 tables, SELECT policies only)
--
-- There are deliberately NO insert/update/delete policies: API roles have no
-- write privileges at all (migration 11). All writes go through the RPCs.
-- Students can never read questions, choices, answer keys, internal override
-- notes, deadline-change reasons, discrepancies or join codes.
-- =============================================================================

alter table public.profiles                        enable row level security;
alter table public.user_roles                      enable row level security;
alter table public.teacher_invitations             enable row level security;
alter table public.classes                         enable row level security;
alter table public.class_join_codes                enable row level security;
alter table public.class_enrollments               enable row level security;
alter table public.class_enrollment_events         enable row level security;
alter table public.enrollment_code_attempts        enable row level security;
alter table public.learning_objectives             enable row level security;
alter table public.questions                       enable row level security;
alter table public.question_choices                enable row level security;
alter table public.question_answer_keys            enable row level security;
alter table public.reviews                         enable row level security;
alter table public.review_objectives               enable row level security;
alter table public.assignments                     enable row level security;
alter table public.assignment_objectives           enable row level security;
alter table public.assignment_student_deadlines    enable row level security;
alter table public.assignment_deadline_changes     enable row level security;
alter table public.assignment_progress             enable row level security;
alter table public.practice_attempts               enable row level security;
alter table public.attempt_items                   enable row level security;
alter table public.question_responses              enable row level security;
alter table public.objective_mastery               enable row level security;
alter table public.mastery_snapshots               enable row level security;
alter table public.assignment_results              enable row level security;
alter table public.assignment_result_discrepancies enable row level security;
alter table public.result_discrepancy_reviews      enable row level security;
alter table public.grade_overrides                 enable row level security;
alter table public.grade_override_internal_notes   enable row level security;

-- Accounts -------------------------------------------------------------------

create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
    -- Teachers: every student ever enrolled in their classes.
    or exists (select 1 from public.class_enrollments e
               join public.classes c on c.id = e.class_id
               where e.student_id = profiles.id and c.teacher_id = (select auth.uid()))
    -- Students: teachers of classes where they have any enrollment.
    or exists (select 1 from public.classes c
               where c.teacher_id = profiles.id and private.has_enrollment(c.id))
  );

create policy user_roles_select on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy teacher_invitations_select on public.teacher_invitations
  for select to authenticated
  using ((select private.is_admin()));

-- Classes and enrollment -------------------------------------------------------

create policy classes_select on public.classes
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.has_enrollment(id));

create policy class_join_codes_select on public.class_join_codes
  for select to authenticated
  using (private.is_class_teacher(class_id));

create policy class_enrollments_select on public.class_enrollments
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy class_enrollment_events_select on public.class_enrollment_events
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- enrollment_code_attempts: RLS enabled, no policy, no grant -> no client access.

-- Content ----------------------------------------------------------------------

create policy learning_objectives_select on public.learning_objectives
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_objective(id));

-- Questions, choices and answer keys: owning teacher only. Students receive
-- question content exclusively through start_attempt / get_attempt.
create policy questions_select on public.questions
  for select to authenticated
  using (teacher_id = (select auth.uid()));

create policy question_choices_select on public.question_choices
  for select to authenticated
  using (exists (select 1 from public.questions q
                 where q.id = question_choices.question_id and q.teacher_id = (select auth.uid())));

create policy question_answer_keys_select on public.question_answer_keys
  for select to authenticated
  using (exists (select 1 from public.questions q
                 where q.id = question_answer_keys.question_id and q.teacher_id = (select auth.uid())));

create policy reviews_select on public.reviews
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_review(id));

create policy review_objectives_select on public.review_objectives
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_review(review_id));

-- Assignments and deadlines -------------------------------------------------

create policy assignments_select on public.assignments
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_assignment(id));

create policy assignment_objectives_select on public.assignment_objectives
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_assignment(assignment_id));

create policy assignment_student_deadlines_select on public.assignment_student_deadlines
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- Reasons may describe accommodations: class teacher only.
create policy assignment_deadline_changes_select on public.assignment_deadline_changes
  for select to authenticated
  using (private.is_class_teacher(class_id));

-- Practice and performance: own rows regardless of enrollment or archive
-- state (historical access); class teacher for everything in their classes.

create policy assignment_progress_select on public.assignment_progress
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy practice_attempts_select on public.practice_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy attempt_items_select on public.attempt_items
  for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                    where a.id = attempt_items.assignment_id and a.teacher_id = (select auth.uid())));

create policy question_responses_select on public.question_responses
  for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                    where a.id = question_responses.assignment_id and a.teacher_id = (select auth.uid())));

create policy objective_mastery_select on public.objective_mastery
  for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                    where a.id = objective_mastery.assignment_id and a.teacher_id = (select auth.uid())));

create policy mastery_snapshots_select on public.mastery_snapshots
  for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                    where a.id = mastery_snapshots.assignment_id and a.teacher_id = (select auth.uid())));

create policy assignment_results_select on public.assignment_results
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- Students see their adjusted grade and student_explanation, never the
-- internal reason (separate table below).
create policy grade_overrides_select on public.grade_overrides
  for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                    where a.id = grade_overrides.assignment_id and a.teacher_id = (select auth.uid())));

-- Teacher-only tables.

create policy grade_override_internal_notes_select on public.grade_override_internal_notes
  for select to authenticated
  using (exists (select 1 from public.grade_overrides go
                 join public.assignments a on a.id = go.assignment_id
                 where go.id = grade_override_internal_notes.override_id
                   and a.teacher_id = (select auth.uid())));

create policy assignment_result_discrepancies_select on public.assignment_result_discrepancies
  for select to authenticated
  using (exists (select 1 from public.assignments a
                 where a.id = assignment_result_discrepancies.assignment_id and a.teacher_id = (select auth.uid())));

create policy result_discrepancy_reviews_select on public.result_discrepancy_reviews
  for select to authenticated
  using (exists (select 1 from public.assignments a
                 where a.id = result_discrepancy_reviews.assignment_id and a.teacher_id = (select auth.uid())));
