-- =============================================================================
-- Mastery Lab — 02: tables, keys, checks and indexes (29 tables)
--
-- Conventions (docs/database-design.md §4):
--   * Every foreign key is ON DELETE RESTRICT / ON UPDATE NO ACTION. No cascades.
--   * Composite foreign keys carry teacher_id / class_id / mode / student_id so
--     that rows can never point across teachers, classes, modes or students.
--   * Nullable composite foreign keys use MATCH SIMPLE (the default). Every one
--     is listed in the N1–N8 inventory with a check that defines when null is
--     allowed.
--   * Unique constraints that include "id" exist only as composite-FK targets.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Accounts
-- -----------------------------------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete restrict,
  display_name  text not null
                check (char_length(btrim(display_name)) between 1 and 80),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.teacher_invitations (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  -- Only a SHA-256 hash of the one-time code is stored; the code itself is
  -- returned once by create_teacher_invite().
  code_hash    text not null unique,
  created_by   uuid not null references public.profiles (id) on delete restrict,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references public.profiles (id) on delete restrict,
  revoked_at   timestamptz,
  constraint teacher_invitations_expiry check (expires_at > created_at),
  constraint teacher_invitations_accepted_pair check ((accepted_at is null) = (accepted_by is null)),
  constraint teacher_invitations_not_accepted_and_revoked
    check (not (accepted_at is not null and revoked_at is not null))
);
create unique index teacher_invitations_one_open_per_email
  on public.teacher_invitations (email)
  where accepted_at is null and revoked_at is null;
create index teacher_invitations_created_by_idx on public.teacher_invitations (created_by);
create index teacher_invitations_accepted_by_idx on public.teacher_invitations (accepted_by);

-- Role memberships. Rows are permanent (append-only trigger), so the composite
-- foreign keys from historical classes, objectives, reviews and enrollments to
-- (user_id, role) can never be invalidated.
create table public.user_roles (
  user_id        uuid not null references public.profiles (id) on delete restrict,
  role           public.app_role not null,
  granted_at     timestamptz not null default now(),
  granted_by     uuid references public.profiles (id) on delete restrict,
  invitation_id  uuid unique references public.teacher_invitations (id) on delete restrict,
  primary key (user_id, role),
  constraint user_roles_teacher_requires_invitation
    check ((role = 'teacher') = (invitation_id is not null))
);
create index user_roles_granted_by_idx on public.user_roles (granted_by);

-- -----------------------------------------------------------------------------
-- Classes and enrollment
-- -----------------------------------------------------------------------------

create table public.classes (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null,
  teacher_role  public.app_role not null default 'teacher' check (teacher_role = 'teacher'),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  section       text check (section is null or char_length(section) <= 60),
  school_year   text check (school_year is null or char_length(school_year) <= 20),
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint classes_id_teacher_key unique (id, teacher_id),
  constraint classes_teacher_role_fk foreign key (teacher_id, teacher_role)
    references public.user_roles (user_id, role) on delete restrict
);
create index classes_teacher_idx on public.classes (teacher_id, teacher_role);

create table public.class_join_codes (
  class_id    uuid primary key references public.classes (id) on delete restrict,
  -- 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  enabled     boolean not null default true,
  expires_at  timestamptz,
  rotated_at  timestamptz
);

create table public.class_enrollments (
  class_id      uuid not null references public.classes (id) on delete restrict,
  student_id    uuid not null,
  student_role  public.app_role not null default 'student' check (student_role = 'student'),
  status        public.enrollment_status not null default 'active',
  joined_at     timestamptz not null default now(),
  removed_at    timestamptz,
  primary key (class_id, student_id),
  constraint class_enrollments_student_role_fk foreign key (student_id, student_role)
    references public.user_roles (user_id, role) on delete restrict,
  constraint class_enrollments_removed_pair check ((status = 'removed') = (removed_at is not null))
);
create index class_enrollments_student_idx on public.class_enrollments (student_id, student_role);

-- Append-only enrollment history; the source of truth for result eligibility.
create table public.class_enrollment_events (
  id           bigint generated always as identity primary key,
  class_id     uuid not null,
  student_id   uuid not null,
  event        public.enrollment_event not null,
  occurred_at  timestamptz not null default clock_timestamp(),
  actor_id     uuid not null references public.profiles (id) on delete restrict,
  constraint class_enrollment_events_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index class_enrollment_events_pair_idx on public.class_enrollment_events (class_id, student_id, id);
create index class_enrollment_events_actor_idx on public.class_enrollment_events (actor_id);

-- Rate-limit log for class join codes and teacher-invitation redemptions.
-- No client access (RLS enabled with no policy, no grants).
create table public.enrollment_code_attempts (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles (id) on delete restrict,
  kind          public.code_attempt_kind not null,
  attempted_at  timestamptz not null default clock_timestamp(),
  succeeded     boolean not null
);
create index enrollment_code_attempts_user_idx
  on public.enrollment_code_attempts (user_id, kind, attempted_at);

-- -----------------------------------------------------------------------------
-- Content
-- -----------------------------------------------------------------------------

create table public.learning_objectives (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null,
  teacher_role  public.app_role not null default 'teacher' check (teacher_role = 'teacher'),
  code          text check (code is null or char_length(btrim(code)) between 1 and 40),
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  description   text check (description is null or char_length(description) <= 2000),
  archived_at   timestamptz,
  constraint learning_objectives_id_teacher_key unique (id, teacher_id),
  constraint learning_objectives_teacher_role_fk foreign key (teacher_id, teacher_role)
    references public.user_roles (user_id, role) on delete restrict
);
create index learning_objectives_teacher_idx on public.learning_objectives (teacher_id, teacher_role);

create table public.questions (
  id               uuid primary key default gen_random_uuid(),
  teacher_id       uuid not null,
  objective_id     uuid not null,
  prompt           text not null check (char_length(btrim(prompt)) between 1 and 5000),
  status           public.question_status not null default 'draft',
  revised_from_id  uuid,
  first_issued_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint questions_id_teacher_key unique (id, teacher_id),
  constraint questions_id_objective_key unique (id, objective_id),
  constraint questions_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict,
  -- N1: null = original question; when set, the revision stays within one teacher.
  constraint questions_revised_from_fk foreign key (revised_from_id, teacher_id)
    references public.questions (id, teacher_id) on delete restrict,
  constraint questions_not_self_revision check (revised_from_id is null or revised_from_id <> id),
  constraint questions_draft_never_issued check (not (status = 'draft' and first_issued_at is not null))
);
create index questions_objective_idx on public.questions (objective_id, teacher_id);
create index questions_objective_status_idx on public.questions (objective_id, status);
create index questions_revised_from_idx on public.questions (revised_from_id, teacher_id);

create table public.question_choices (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.questions (id) on delete restrict,
  body         text not null check (char_length(btrim(body)) between 1 and 1000),
  position     integer not null check (position >= 1),
  constraint question_choices_question_id_key unique (question_id, id),
  constraint question_choices_question_position_key unique (question_id, position)
);

-- Answer keys live in their own table so that RLS (row-level, not
-- column-level) can hide them from students entirely.
create table public.question_answer_keys (
  question_id        uuid primary key,
  correct_choice_id  uuid not null,
  explanation        text check (explanation is null or char_length(explanation) <= 5000),
  constraint question_answer_keys_choice_fk foreign key (question_id, correct_choice_id)
    references public.question_choices (question_id, id) on delete restrict
);

create table public.reviews (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null,
  teacher_role  public.app_role not null default 'teacher' check (teacher_role = 'teacher'),
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  description   text check (description is null or char_length(description) <= 2000),
  status        public.review_status not null default 'draft',
  published_at  timestamptz,
  archived_at   timestamptz,
  constraint reviews_id_teacher_key unique (id, teacher_id),
  constraint reviews_teacher_role_fk foreign key (teacher_id, teacher_role)
    references public.user_roles (user_id, role) on delete restrict,
  constraint reviews_published_pair check ((status = 'published') = (published_at is not null))
);
create index reviews_teacher_idx on public.reviews (teacher_id, teacher_role);

create table public.review_objectives (
  review_id     uuid not null,
  objective_id  uuid not null,
  teacher_id    uuid not null,
  position      integer not null check (position >= 1),
  primary key (review_id, objective_id),
  constraint review_objectives_review_position_key unique (review_id, position),
  constraint review_objectives_review_fk foreign key (review_id, teacher_id)
    references public.reviews (id, teacher_id) on delete restrict,
  constraint review_objectives_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict
);
create index review_objectives_objective_idx on public.review_objectives (objective_id, teacher_id);

-- -----------------------------------------------------------------------------
-- Assignments and deadlines
-- -----------------------------------------------------------------------------

create table public.assignments (
  id                       uuid primary key default gen_random_uuid(),
  teacher_id               uuid not null,
  review_id                uuid not null,
  class_id                 uuid not null,
  -- Decision (implementation round): mode is fixed at creation.
  mode                     public.assignment_mode not null,
  opens_at                 timestamptz not null,
  -- Graded only: the deadline at creation; never changes.
  original_due_at          timestamptz,
  -- Graded: current class deadline (moves later only, via extend_deadline).
  -- Formative: optional, informational, freely editable.
  due_at                   timestamptz,
  -- Mastery method v1 settings, check-limited to the approved values.
  mastery_window           smallint not null default 10 check (mastery_window = 10),
  mastery_window_required  smallint not null default 9 check (mastery_window_required = 9),
  consistency_window       smallint not null default 5 check (consistency_window = 5),
  consistency_required     smallint not null default 4 check (consistency_required = 4),
  min_distinct_questions   smallint not null default 10 check (min_distinct_questions = 10),
  mastery_method_version   smallint not null default 1 check (mastery_method_version = 1),
  questions_per_attempt    smallint not null check (questions_per_attempt between 1 and 50),
  first_finalized_at       timestamptz,
  archived_at              timestamptz,
  created_at               timestamptz not null default now(),
  constraint assignments_id_teacher_key unique (id, teacher_id),
  constraint assignments_id_class_key unique (id, class_id),
  constraint assignments_id_class_mode_key unique (id, class_id, mode),
  -- Retakes use duplicate_review(); a review is assigned to a class at most once.
  constraint assignments_review_class_key unique (review_id, class_id),
  constraint assignments_review_fk foreign key (review_id, teacher_id)
    references public.reviews (id, teacher_id) on delete restrict,
  constraint assignments_class_fk foreign key (class_id, teacher_id)
    references public.classes (id, teacher_id) on delete restrict,
  constraint assignments_mode_deadlines check (
    (mode = 'graded' and original_due_at is not null and due_at is not null and due_at >= original_due_at)
    or (mode = 'formative' and original_due_at is null)
  ),
  constraint assignments_due_after_open check (due_at is null or due_at > opens_at)
);
create index assignments_class_idx on public.assignments (class_id, teacher_id);

-- The assigned objective list: copied from the review at creation, immutable
-- afterwards; the fixed denominator for overall mastery.
create table public.assignment_objectives (
  assignment_id  uuid not null,
  objective_id   uuid not null,
  teacher_id     uuid not null,
  position       integer not null check (position >= 1),
  primary key (assignment_id, objective_id),
  constraint assignment_objectives_assignment_position_key unique (assignment_id, position),
  constraint assignment_objectives_assignment_fk foreign key (assignment_id, teacher_id)
    references public.assignments (id, teacher_id) on delete restrict,
  constraint assignment_objectives_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict
);
create index assignment_objectives_objective_idx on public.assignment_objectives (objective_id, teacher_id);

-- Current individual deadline per student (graded only).
create table public.assignment_student_deadlines (
  assignment_id    uuid not null,
  student_id       uuid not null,
  class_id         uuid not null,
  assignment_mode  public.assignment_mode not null default 'graded' check (assignment_mode = 'graded'),
  due_at           timestamptz not null,
  updated_at       timestamptz not null default now(),
  primary key (assignment_id, student_id),
  constraint assignment_student_deadlines_assignment_fk foreign key (assignment_id, class_id, assignment_mode)
    references public.assignments (id, class_id, mode) on delete restrict,
  constraint assignment_student_deadlines_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index assignment_student_deadlines_enrollment_idx on public.assignment_student_deadlines (class_id, student_id);

-- Append-only audit trail of deadline extensions (class-wide and individual).
create table public.assignment_deadline_changes (
  id               bigint generated always as identity primary key,
  assignment_id    uuid not null,
  class_id         uuid not null,
  assignment_mode  public.assignment_mode not null default 'graded' check (assignment_mode = 'graded'),
  -- N2 (intentional exception): student_id NULL means a CLASS-WIDE change, and
  -- the enrollment foreign key below is then deliberately not checked (MATCH
  -- SIMPLE). class_id is never null, so the assignment/class/mode foreign key
  -- is always checked. The BEFORE INSERT trigger branches on student_id.
  student_id       uuid,
  previous_due_at  timestamptz not null,
  new_due_at       timestamptz not null,
  -- Teacher-only: may describe accommodations; never visible to students.
  reason           text not null check (char_length(btrim(reason)) between 1 and 1000),
  changed_by       uuid not null references public.profiles (id) on delete restrict,
  changed_at       timestamptz not null default clock_timestamp(),
  constraint assignment_deadline_changes_assignment_fk foreign key (assignment_id, class_id, assignment_mode)
    references public.assignments (id, class_id, mode) on delete restrict,
  constraint assignment_deadline_changes_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict,
  constraint assignment_deadline_changes_later check (new_due_at > previous_due_at)
);
create index assignment_deadline_changes_class_wide_idx
  on public.assignment_deadline_changes (assignment_id, changed_at) where student_id is null;
create index assignment_deadline_changes_individual_idx
  on public.assignment_deadline_changes (assignment_id, student_id, changed_at) where student_id is not null;
create index assignment_deadline_changes_enrollment_idx
  on public.assignment_deadline_changes (class_id, student_id) where student_id is not null;
create index assignment_deadline_changes_changed_by_idx on public.assignment_deadline_changes (changed_by);

-- -----------------------------------------------------------------------------
-- Progress, practice and responses
-- -----------------------------------------------------------------------------

-- Created by start_attempt before the first attempt, so every attempt has one.
-- The best-response foreign key (N3) is added after question_responses exists.
create table public.assignment_progress (
  assignment_id        uuid not null,
  student_id           uuid not null,
  class_id             uuid not null,
  assignment_mode      public.assignment_mode not null,
  current_pct          numeric(5,2) not null default 0 check (current_pct between 0 and 100),
  best_pct_before_due  numeric(5,2) check (best_pct_before_due between 0 and 100),
  best_response_id     bigint,
  best_response_seq    integer,
  best_achieved_at     timestamptz,
  effective_due_at     timestamptz,
  last_activity_at     timestamptz,
  primary key (assignment_id, student_id),
  constraint assignment_progress_assignment_fk foreign key (assignment_id, class_id, assignment_mode)
    references public.assignments (id, class_id, mode) on delete restrict,
  constraint assignment_progress_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict,
  -- N3: the best_* columns are null or set together.
  constraint assignment_progress_best_together check (
    num_nulls(best_pct_before_due, best_response_id, best_response_seq, best_achieved_at) in (0, 4)
  ),
  constraint assignment_progress_formative check (
    assignment_mode = 'graded'
    or (best_pct_before_due is null and best_response_id is null and effective_due_at is null)
  ),
  constraint assignment_progress_graded_due check (assignment_mode = 'formative' or effective_due_at is not null),
  constraint assignment_progress_best_before_due check (best_achieved_at is null or best_achieved_at <= effective_due_at)
);
create index assignment_progress_enrollment_idx on public.assignment_progress (class_id, student_id);

create table public.practice_attempts (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  class_id       uuid not null,
  student_id     uuid not null,
  status         public.attempt_status not null default 'in_progress',
  ended_reason   public.attempt_end_reason,
  started_at     timestamptz not null default clock_timestamp(),
  ended_at       timestamptz,
  constraint practice_attempts_identity_key unique (id, assignment_id, student_id),
  constraint practice_attempts_assignment_fk foreign key (assignment_id, class_id)
    references public.assignments (id, class_id) on delete restrict,
  constraint practice_attempts_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict,
  constraint practice_attempts_progress_fk foreign key (assignment_id, student_id)
    references public.assignment_progress (assignment_id, student_id) on delete restrict,
  constraint practice_attempts_status_reason check (
    (status = 'in_progress' and ended_reason is null and ended_at is null)
    or (status = 'completed' and ended_reason = 'completed_by_student' and ended_at is not null)
    or (status = 'abandoned'
        and ended_reason in ('student_removed', 'assignment_archived', 'class_archived')
        and ended_at is not null)
  )
);
create unique index practice_attempts_one_in_progress
  on public.practice_attempts (assignment_id, student_id) where status = 'in_progress';
create index practice_attempts_assignment_student_idx on public.practice_attempts (assignment_id, student_id);
create index practice_attempts_assignment_class_idx on public.practice_attempts (assignment_id, class_id);
create index practice_attempts_enrollment_idx on public.practice_attempts (class_id, student_id);

create table public.attempt_items (
  id             uuid primary key default gen_random_uuid(),
  attempt_id     uuid not null,
  student_id     uuid not null,
  assignment_id  uuid not null,
  objective_id   uuid not null,
  question_id    uuid not null,
  position       integer not null check (position >= 1),
  choice_order   uuid[] not null check (cardinality(choice_order) between 2 and 6),
  issued_at      timestamptz not null default clock_timestamp(),
  constraint attempt_items_attempt_position_key unique (attempt_id, position),
  constraint attempt_items_attempt_question_key unique (attempt_id, question_id),
  constraint attempt_items_identity_key
    unique (id, attempt_id, assignment_id, student_id, objective_id, question_id),
  -- Same attempt, assignment and student as the parent attempt.
  constraint attempt_items_attempt_fk foreign key (attempt_id, assignment_id, student_id)
    references public.practice_attempts (id, assignment_id, student_id) on delete restrict,
  -- The question belongs to this objective ...
  constraint attempt_items_question_fk foreign key (question_id, objective_id)
    references public.questions (id, objective_id) on delete restrict,
  -- ... and the objective is assigned to this assignment.
  constraint attempt_items_assignment_objective_fk foreign key (assignment_id, objective_id)
    references public.assignment_objectives (assignment_id, objective_id) on delete restrict
);
create index attempt_items_question_idx on public.attempt_items (question_id, objective_id);
create index attempt_items_assignment_objective_idx on public.attempt_items (assignment_id, objective_id);
create index attempt_items_rotation_idx on public.attempt_items (assignment_id, student_id, objective_id, question_id);

create table public.question_responses (
  -- Surrogate key only. Ordering NEVER depends on id; it depends on response_seq.
  id                  bigint generated always as identity primary key,
  attempt_item_id     uuid not null unique,
  attempt_id          uuid not null,
  assignment_id       uuid not null,
  student_id          uuid not null,
  objective_id        uuid not null,
  question_id         uuid not null,
  selected_choice_id  uuid not null,
  is_correct          boolean not null,
  -- greatest(clock_timestamp(), previous answered_at), set under the L5 lock.
  answered_at         timestamptz not null,
  -- 1, 2, 3, ... with no gaps per (assignment, student); the replay order.
  response_seq        integer not null check (response_seq >= 1),
  constraint question_responses_seq_key unique (assignment_id, student_id, response_seq),
  constraint question_responses_identity_key unique (id, assignment_id, student_id),
  constraint question_responses_identity_seq_key unique (id, assignment_id, student_id, response_seq),
  constraint question_responses_identity_seq_time_key
    unique (id, assignment_id, student_id, response_seq, answered_at),
  constraint question_responses_item_fk
    foreign key (attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id)
    references public.attempt_items (id, attempt_id, assignment_id, student_id, objective_id, question_id)
    on delete restrict,
  constraint question_responses_choice_fk foreign key (question_id, selected_choice_id)
    references public.question_choices (question_id, id) on delete restrict
);
create index question_responses_choice_idx on public.question_responses (question_id, selected_choice_id);
create index question_responses_objective_idx
  on public.question_responses (assignment_id, student_id, objective_id, response_seq);

-- N3: progress best-response reference (added now that question_responses exists).
alter table public.assignment_progress
  add constraint assignment_progress_best_response_fk
  foreign key (best_response_id, assignment_id, student_id, best_response_seq, best_achieved_at)
  references public.question_responses (id, assignment_id, student_id, response_seq, answered_at)
  on delete restrict;
create index assignment_progress_best_response_idx on public.assignment_progress (best_response_id);

-- -----------------------------------------------------------------------------
-- Mastery, results and verification
-- -----------------------------------------------------------------------------

create table public.objective_mastery (
  assignment_id      uuid not null,
  student_id         uuid not null,
  objective_id       uuid not null,
  distinct_answered  integer not null default 0 check (distinct_answered >= 0),
  window_correct     integer not null default 0,
  recent5_correct    integer not null default 0,
  is_mastered        boolean not null default false,
  updated_at         timestamptz not null default now(),
  primary key (assignment_id, student_id, objective_id),
  constraint objective_mastery_progress_fk foreign key (assignment_id, student_id)
    references public.assignment_progress (assignment_id, student_id) on delete restrict,
  constraint objective_mastery_objective_fk foreign key (assignment_id, objective_id)
    references public.assignment_objectives (assignment_id, objective_id) on delete restrict,
  constraint objective_mastery_window_bounds check (window_correct between 0 and least(distinct_answered, 10)),
  constraint objective_mastery_recent5_bounds check (recent5_correct between 0 and least(distinct_answered, 5)),
  -- Mastery rule v1 (all three checks evaluated explicitly).
  constraint objective_mastery_rule check (
    is_mastered = (distinct_answered >= 10 and window_correct >= 9 and recent5_correct >= 4)
  )
);
create index objective_mastery_objective_idx on public.objective_mastery (assignment_id, objective_id);

create table public.mastery_snapshots (
  response_id             bigint primary key,
  assignment_id           uuid not null,
  student_id              uuid not null,
  response_seq            integer not null,
  objectives_mastered     integer not null,
  objectives_total        integer not null check (objectives_total > 0),
  overall_pct             numeric(5,2) not null,
  mastered_objective_ids  uuid[] not null,
  answered_at             timestamptz not null,
  constraint mastery_snapshots_identity_key unique (response_id, assignment_id, student_id),
  constraint mastery_snapshots_response_fk
    foreign key (response_id, assignment_id, student_id, response_seq, answered_at)
    references public.question_responses (id, assignment_id, student_id, response_seq, answered_at)
    on delete restrict,
  constraint mastery_snapshots_progress_fk foreign key (assignment_id, student_id)
    references public.assignment_progress (assignment_id, student_id) on delete restrict,
  constraint mastery_snapshots_count check (objectives_mastered = cardinality(mastered_objective_ids)),
  constraint mastery_snapshots_bounds check (objectives_mastered between 0 and objectives_total),
  constraint mastery_snapshots_pct check (overall_pct = round(100.0 * objectives_mastered / objectives_total, 2))
);
create index mastery_snapshots_student_idx on public.mastery_snapshots (assignment_id, student_id, answered_at);

create table public.assignment_results (
  assignment_id                      uuid not null,
  student_id                         uuid not null,
  class_id                           uuid not null,
  assignment_mode                    public.assignment_mode not null default 'graded'
                                     check (assignment_mode = 'graded'),
  final_pct                          numeric(5,2) not null check (final_pct between 0 and 100),
  objectives_mastered                integer not null,
  objectives_total                   integer not null check (objectives_total > 0),
  best_response_id                   bigint,
  best_response_seq                  integer,
  best_achieved_at                   timestamptz,
  effective_due_at_used              timestamptz not null,
  eligible_response_count            integer not null check (eligible_response_count >= 0),
  last_eligible_response_id          bigint,
  last_eligible_response_seq         integer,
  enrollment_status_at_finalization  public.enrollment_status not null,
  snapshot_best_pct                  numeric(5,2),
  snapshot_best_response_id          bigint,
  verification_mismatch              boolean not null,
  discrepancy_count                  integer not null check (discrepancy_count >= 0),
  mastery_method_version             smallint not null,
  finalized_at                       timestamptz not null,
  finalized_by                       uuid references public.profiles (id) on delete restrict,
  finalization_method                public.finalization_method not null,
  primary key (assignment_id, student_id),
  constraint assignment_results_assignment_fk foreign key (assignment_id, class_id, assignment_mode)
    references public.assignments (id, class_id, mode) on delete restrict,
  constraint assignment_results_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict,
  -- N4
  constraint assignment_results_best_response_fk
    foreign key (best_response_id, assignment_id, student_id, best_response_seq, best_achieved_at)
    references public.question_responses (id, assignment_id, student_id, response_seq, answered_at)
    on delete restrict,
  -- N5
  constraint assignment_results_last_eligible_fk
    foreign key (last_eligible_response_id, assignment_id, student_id, last_eligible_response_seq)
    references public.question_responses (id, assignment_id, student_id, response_seq)
    on delete restrict,
  -- N6
  constraint assignment_results_snapshot_best_fk
    foreign key (snapshot_best_response_id, assignment_id, student_id)
    references public.mastery_snapshots (response_id, assignment_id, student_id)
    on delete restrict,
  constraint assignment_results_mastered_bounds check (objectives_mastered between 0 and objectives_total),
  constraint assignment_results_pct check (final_pct = round(100.0 * objectives_mastered / objectives_total, 2)),
  constraint assignment_results_best_together check (num_nulls(best_response_id, best_response_seq, best_achieved_at) in (0, 3)),
  constraint assignment_results_best_iff_eligible check ((best_response_id is null) = (eligible_response_count = 0)),
  constraint assignment_results_last_together check (num_nulls(last_eligible_response_id, last_eligible_response_seq) in (0, 2)),
  constraint assignment_results_last_iff_eligible check ((last_eligible_response_id is null) = (eligible_response_count = 0)),
  -- Eligible responses are a gap-free prefix of response_seq.
  constraint assignment_results_last_seq_is_count check (coalesce(last_eligible_response_seq, 0) = eligible_response_count),
  constraint assignment_results_best_not_after_last check (best_response_seq is null or best_response_seq <= last_eligible_response_seq),
  constraint assignment_results_no_responses_zero check (eligible_response_count > 0 or (final_pct = 0 and objectives_mastered = 0)),
  constraint assignment_results_best_before_due check (best_achieved_at is null or best_achieved_at <= effective_due_at_used),
  constraint assignment_results_mismatch check (verification_mismatch = (discrepancy_count > 0)),
  constraint assignment_results_finalizer check ((finalization_method = 'teacher') = (finalized_by is not null)),
  constraint assignment_results_snapshot_together check ((snapshot_best_pct is null) = (snapshot_best_response_id is null))
);
create index assignment_results_enrollment_idx on public.assignment_results (class_id, student_id);
create index assignment_results_best_response_idx on public.assignment_results (best_response_id);
create index assignment_results_last_eligible_idx on public.assignment_results (last_eligible_response_id);
create index assignment_results_snapshot_best_idx on public.assignment_results (snapshot_best_response_id);
create index assignment_results_finalized_by_idx on public.assignment_results (finalized_by);

create table public.assignment_result_discrepancies (
  id                  bigint generated always as identity primary key,
  assignment_id       uuid not null,
  student_id          uuid not null,
  kind                public.discrepancy_kind not null,
  response_id         bigint,
  objective_id        uuid,
  stored_value        jsonb,
  recalculated_value  jsonb,
  detected_at         timestamptz not null default clock_timestamp(),
  constraint assignment_result_discrepancies_result_fk foreign key (assignment_id, student_id)
    references public.assignment_results (assignment_id, student_id) on delete restrict,
  -- N7
  constraint assignment_result_discrepancies_response_fk foreign key (response_id, assignment_id, student_id)
    references public.question_responses (id, assignment_id, student_id) on delete restrict,
  -- N8
  constraint assignment_result_discrepancies_objective_fk foreign key (assignment_id, objective_id)
    references public.assignment_objectives (assignment_id, objective_id) on delete restrict,
  constraint assignment_result_discrepancies_kind_columns check (
    (kind in ('regrade', 'missing_snapshot', 'snapshot_overall', 'response_order')
       and response_id is not null and objective_id is null)
    or (kind = 'snapshot_objectives' and response_id is not null and objective_id is not null)
    or (kind in ('best_score', 'progress_best') and response_id is null and objective_id is null)
  )
);
create index assignment_result_discrepancies_result_idx on public.assignment_result_discrepancies (assignment_id, student_id);
create index assignment_result_discrepancies_response_idx on public.assignment_result_discrepancies (response_id);
create index assignment_result_discrepancies_objective_idx on public.assignment_result_discrepancies (assignment_id, objective_id);

create table public.result_discrepancy_reviews (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  student_id     uuid not null,
  reviewed_by    uuid not null references public.profiles (id) on delete restrict,
  note           text not null check (char_length(btrim(note)) between 1 and 2000),
  reviewed_at    timestamptz not null default clock_timestamp(),
  constraint result_discrepancy_reviews_result_fk foreign key (assignment_id, student_id)
    references public.assignment_results (assignment_id, student_id) on delete restrict
);
create index result_discrepancy_reviews_result_idx on public.result_discrepancy_reviews (assignment_id, student_id);
create index result_discrepancy_reviews_reviewer_idx on public.result_discrepancy_reviews (reviewed_by);

create table public.grade_overrides (
  id                   bigint generated always as identity primary key,
  assignment_id        uuid not null,
  student_id           uuid not null,
  -- NULL clears any earlier override (the finalized grade applies again).
  override_pct         numeric(5,2) check (override_pct is null or override_pct between 0 and 100),
  -- Optional, visible to the student.
  student_explanation  text check (student_explanation is null or char_length(student_explanation) <= 2000),
  created_by           uuid not null references public.profiles (id) on delete restrict,
  created_at           timestamptz not null default clock_timestamp(),
  constraint grade_overrides_result_fk foreign key (assignment_id, student_id)
    references public.assignment_results (assignment_id, student_id) on delete restrict
);
create index grade_overrides_result_idx on public.grade_overrides (assignment_id, student_id, created_at desc, id desc);
create index grade_overrides_created_by_idx on public.grade_overrides (created_by);

-- Teacher-only internal reason, split out so RLS can hide it from students.
create table public.grade_override_internal_notes (
  override_id      bigint primary key references public.grade_overrides (id) on delete restrict,
  internal_reason  text not null check (char_length(btrim(internal_reason)) between 1 and 2000)
);
