# Navigation redesign: technical design

Status: **approved 2026-12-06** (§6 lists the decisions; 4 and 9 were
changed or extended). Nothing built; no migration written yet. Product design: `docs/navigation-redesign.md` (the model, the names
on screen, the navigation). Wireframes: https://claude.ai/artifact/BtExPR4E9EKNMqrKKNqPZF,
page "Redesign: classes & units" (13 screens).

This document says how to get there from today's database and app: tables
(§1), moving existing data (§2), routes (§3), how labs and tests fit (§4),
and build phases (§5). §6 lists the decisions I need.

Names: this document uses database names in `code` (`classes`,
`learning_objectives`, `reviews`, `assignments`) and screen names in plain
text (class, period, skill, practice). The glossary is the table in
`docs/navigation-redesign.md`. In short:

| Database | Screen |
|---|---|
| `courses` (new) | Class |
| `classes` | Period |
| `units` (new) | Unit |
| `learning_objectives` | Skill |
| `reviews` | Practice |
| `assessments` (planned) | Test |
| `assignments` | "assigned to Period 3" (teachers), Assignment (students) |

## Ground rules

- **Practice, grading and integrity don't change.** Dealing cards, the
  proficiency rule, deadlines, finalizing grades, the watch list and the
  response-order checks all work per `assignments` row (one practice in one
  period). Every change below sits *above* that: it groups and labels rows,
  it doesn't rewrite them.
- **Additive migrations.** New tables and new nullable columns first, filled
  by a backfill, then made `not null` in a later migration once the app
  writes them everywhere. No table is renamed or dropped.
- **Every new table has RLS on**, `SELECT` policies only, and is written only
  by RPCs, as today. The app keeps using the signed-in user's session; never
  the service-role key.

---

## 1. Database changes

### 1.1 Class above periods: new `courses` table

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `teacher_id`, `teacher_role` | | Same pattern and FK to `user_roles` as `classes` |
| `name` | text, 1–120 | "Honors Chemistry" |
| `subject` | text, check in a fixed list | `chemistry`, `physics`, `biology`, `earth-science`, `math`, `other`. Filters the lab catalog (§4.1) |
| `school_year` | text, `^[0-9]{4}-[0-9]{2}$` | "2026-27". See §1.5 |
| `current_unit_id` | uuid, nullable | "Now teaching Unit 3". FK to `units (id, course_id)` |
| `copied_from_id` | uuid, nullable | Set by "Copy this class for next year" |
| `archived_at`, `created_at` | timestamptz | |
| | | `unique (id, teacher_id)` for composite FKs, as elsewhere |

`classes` (periods) gains **`course_id uuid`**: nullable in migration 1,
filled by the backfill (§2), `not null` in migration 2. FK
`(course_id, teacher_id) → courses (id, teacher_id)`.

What stays on `classes`: roster (`class_enrollments`), join code
(`class_join_codes`), `archived_at`. On screen a period is called by its
**label**: `classes.section` when set ("Period 3"), else `classes.name`
(decision 2). `classes.name` and `classes.school_year` stay for history but
the app reads the course's.

### 1.2 Units: new `units` table

| Column | Notes |
|---|---|
| `id`, `course_id`, `teacher_id` | `unique (id, course_id)` so other tables can require "same class" |
| `title` | 1–120, "Unit 3: Stoichiometry" |
| `position` | ≥ 1, `unique (course_id, position)` deferrable (drag to reorder) |
| `created_at`, `archived_at` | |

"No unit" is `unit_id is null` everywhere, not a row. "Current" is
`courses.current_unit_id`. "Done" and "not started" in the wireframe are
shown from position relative to the current unit; no column.

### 1.3 Skills and activities in a class and unit

**Skills** (`learning_objectives`) gain `course_id` (nullable → not null)
and `unit_id` (nullable = No unit), with `(unit_id, course_id) → units`
so a skill's unit is always in its own class. `course_id` is the skill's
**home class**. Questions don't change: they already belong to exactly one
skill. Sharing and copying a skill: §1.3.1.

**Activities: one new table, `activities`.** The Units tab lists practice,
tests and labs together in the teacher's order, and the Grades tab uses
that order for its columns. Those three live in three tables, so their
order needs one place:

| Column | Notes |
|---|---|
| `id`, `teacher_id`, `course_id` | |
| `unit_id` | nullable = No unit; same-class FK as above |
| `position` | order inside the unit (or inside No unit) |
| `kind` | `practice`, `test`, `lab` |
| `review_id` | unique, set when `kind = 'practice'` |
| `assessment_id` | unique, set when `kind = 'test'` (phase 8) |
| `lab_id` | text, a catalog id, set when `kind = 'lab'` |
| | check: exactly the column for its kind is set |

`reviews` keep their content (title, description, skills, status). The RPCs
that create one now create its `activities` row in the same transaction.
`review_objectives` gains a check (trigger) that the skill is in the
practice's class: its home class, or shared with it (§1.3.1).

`assignments` (a practice given to one period) gain nothing. A trigger on
insert checks that the period's class is the practice's class.

Rejected: putting `course_id`, `unit_id`, `position` on `reviews`,
`assessments` and a lab table separately. It works, but the order across
the three tables can't be enforced, and every list would be a three-way
union. (Decision 3.)

### 1.3.1 Sharing and copying a skill between a teacher's own classes

Decision 4: a teacher can **share** a skill with another of their classes,
or **copy** it there.

**Share.** One skill, one set of questions, used by two (or more) of the
teacher's classes. New table:

`course_shared_skills (course_id, objective_id, teacher_id, unit_id, position, shared_at)`,
primary key `(course_id, objective_id)`. `course_id` is the class it's
shared *with* (never the home class, checked by trigger); `unit_id` and
`position` place it in *that* class's units, so it can sit in Unit 3 in
one class and Unit 5 in another. Both teacher ids must match (composite
FKs), so a skill can only be shared between one teacher's own classes.

- On screen, in every class that has it, the skill shows **"Shared with
  Chemistry"** (the other class or classes). The skill page, its questions,
  and adding or editing a question are the same from either class: a
  question edited in one class is edited in both, which is the point.
- **Archive** and **delete** stay with the home class. **Stop sharing**
  removes it from the other class, refused while that class's practice or
  tests use it (the same check as removing a skill from a practice today).
- New RPCs: `share_skill(objective, course, unit)`, `unshare_skill`,
  `move_shared_skill` (unit and position in the other class).

**Copy to another class.** A separate skill in the other class:
`copy_skill(objective, course, unit)` creates a new `learning_objectives`
row there and copies its active and draft questions (prompt, choices,
answer keys, explanations; not archived ones) as new rows, never issued.
New column `copied_from_id` on `learning_objectives` and `questions`
(nullable, for Analytics later). From then on the two are independent:
edits, statistics and proficiency start fresh. "Copy a unit" and "Copy this
class for next year" (phase 9) use the same copy.

**What stays separate when a skill is shared (confirmed):**

- **Student proficiency is separate per period, and so per class.** It's
  stored per practice-in-a-period (`assignments` row) and student, as
  today; a shared skill doesn't create any link between those rows. A
  student's status for a skill in a class (`student_skill_status`, §1.6)
  reads only that class's practice. A student in both classes (rare) has
  two separate statuses.
- **Question statistics can be shown per class.** Every answer is tied to
  an `assignments` row, which belongs to one period and so one class. The
  statistics views (§1.6) are grouped by class and period; the skill page
  shows the class you opened it from by default, with "All classes" and
  per-period choices. The school-year rule (§1.5) applies to each.
- Readiness ("10 active questions") is a property of the skill, so it's the
  same in both classes.

### 1.4 Extra time: per student, per class

Change to the planned `student_accommodations` (assessments design §8,
§9.1): key it by **class, not period**, so it follows a student who moves
period:

`student_accommodations (course_id, student_id, teacher_id, time_multiplier numeric(3,2), updated_at)`,
check 1.00–3.00 in steps of 0.25, 1.00 = none. The screen offers None,
1.5×, 2×. A per-test override stays in `assessment_student_settings`
(unchanged). The table is created in phase 4 (the Students tab, where it's
set) and first used by tests in phase 8.

### 1.5 School year and the statistics rule

- A class has one `school_year`. **Current school year** = the school year
  containing today, with the year starting **July 1** (decision 6), so
  "2026-27" runs 2026-07-01 to 2027-06-30. One SQL function,
  `private.current_school_year()`, used by every statistic.
- **The rule:** question and skill statistics count only responses whose
  `assignment → period → class` has `school_year = current_school_year()`
  and neither the period nor the class is archived. Grades and the Grades
  tab show the current school year only.
- Where it applies: "Correct this year" and the most-picked wrong answer on
  the skill page, "Proficient this year" by period, "Correct in practice"
  in the test builder, skill proficiency on class Overview. Each is one
  view (`skill_question_stats`, `skill_proficiency_by_period`) with the rule
  inside it, so no page can forget it.
- Comparing years is Analytics, on the roadmap; nothing here blocks it.

### 1.6 Views

- `assignment_summary`: add `course_id`, `course_name`, `unit_id`.
- New `course_summary` (class cards: periods, students, current unit,
  needs-attention count).
- New `student_skill_status` (course, student, skill): **Proficient** if
  proficient in any of the student's practice in that class, **Developing**
  if they've answered any of its questions, else **Not started**; plus the
  last 10 answers across that class. This feeds My skills, the student
  detail and the roster's "Unit 3 skills". It reads existing rows only.
- `skill_question_stats` (per question, per class and per period: answers,
  share correct, most-picked wrong answer) and `skill_proficiency_by_period`,
  both under the school-year rule (§1.5) and grouped by class, so shared
  skills can be shown per class (§1.3.1).

### 1.7 What's new, in one list

New tables: `courses`, `units`, `activities`, `course_shared_skills`,
`student_accommodations` (already planned, re-keyed). New columns:
`classes.course_id`, `learning_objectives.course_id`,
`learning_objectives.unit_id`, `learning_objectives.copied_from_id`,
`questions.copied_from_id`. New RPCs:
`create_course`, `update_course`, `archive_course`, `add_period`,
`move_period` (between classes, §2.3), `create_unit`, `update_unit`,
`reorder_units`, `move_activity`, `move_skill`, `set_current_unit`,
`merge_courses` (§2.3), `move_student_period`, `share_skill`,
`unshare_skill`, `move_shared_skill`, `copy_skill` (§1.3.1). Changed RPCs: `create_class`
(now "add a period to a class"), `create_objective` and `create_review`
(take `course_id`, `unit_id`), `create_assignment` (same-class check).
Everything else is reused as is.

---

## 2. Moving existing data

One migration, one transaction, written so it can run twice safely. It's
shown to you and run locally before anything touches the hosted database.

### 2.1 Grouping periods into classes

For each teacher, today's `classes` rows are grouped into one class per
subject. The rule I propose (decision 1):

1. Group rows with the same **name** (trimmed, case-insensitive, runs of
   spaces collapsed) and the same **school year** (null counts as the
   current one).
2. Each group becomes one `courses` row: that name, that school year,
   subject `chemistry` (decision 5). Its rows become its periods.
3. Archived rows join their group. A group whose rows are *all* archived
   becomes an archived class.

Where this goes wrong: names that carry the period ("Chem P1", "Chem P4")
become separate classes; different names for one course ("Chemistry",
"Chem") don't merge. I can't see your hosted data, so before writing the
migration I'll give you a **read-only query** that prints the proposed
grouping for every teacher (class names, sections, counts, no student
data) for you to run and check. Teachers can also fix it afterwards
(§2.3).

### 2.2 Skills, practice and units

- Every class starts with **no units**. Everything lands in "No unit" and
  the teacher creates units and drags things in.
- A **practice** (`reviews` row) goes to the class whose periods it's
  assigned to. A practice with no assignments goes to the teacher's class
  with the most periods (ties: most recently created). Each gets an
  `activities` row, kind `practice`, ordered by title.
- A practice assigned to periods in **two or more classes** (say Honors
  Chemistry and Chemistry) is **split**: the original stays with the class
  that has the most of its periods; each other class gets a copy (title,
  description, skills, status), and that class's `assignments` rows are
  repointed to the copy. `assignments.review_id` is a label for the
  practice: students' work hangs off the `assignments` row and its own
  `assignment_objectives`, which don't change. (Decision 4.)
- A **skill** goes to the class whose practice uses it most (its home);
  unused skills go where unassigned practice goes. A skill used by practice
  in two or more classes becomes **shared** (§1.3.1): a
  `course_shared_skills` row for each other class, in No unit. Nothing is
  copied: questions, answers and progress all point at the skill's id, and
  sharing keeps them as they are. The teacher can later stop sharing (once
  nothing uses it there) or copy it instead. (Decision 4.)

### 2.3 Fixing a wrong grouping

- **Merge two classes** (`merge_courses`): moves every period, unit, skill
  and activity of one class into another and archives the empty one. Safe
  at any time; nothing in practice or grading refers to the class.
- **Move a period to another class** (`move_period`): only for a period
  with no assignments yet (otherwise its practice would sit in the wrong
  class).

Both are in "Manage periods" on the Students tab (phase 4).

### 2.4 What the migration doesn't touch

Questions, answers, attempts, progress, results, deadlines, grades,
overrides, watch flags, lab attempts, join codes, rosters. The
response-order and practice tests must pass unchanged before and after.

---

## 3. Routes and pages

The teacher's `classId` in the new routes is a **`courses` id**. Today's
`/classes/[id]` takes a `classes` (period) id; the page tells which it got
and redirects a period id to its class (§3.3).

### 3.1 Teacher

| Route | Page | Replaces |
|---|---|---|
| `/` | Home: needs attention, due this week, live now, class cards | Dashboard |
| `/classes` | My Classes (class cards) | Same route, lists classes, not periods |
| `/classes/new` | New class: name, subject, school year, periods | Same route |
| `/classes/[classId]` | Overview tab | `/classes/[id]` (period page) |
| `/classes/[classId]/units` | Units tab, **+ New** | `/reviews`, `/question-bank` |
| `/classes/[classId]/students` | Students tab: per-period codes, roster, Manage periods, Import from Canvas | Roster on `/classes/[id]` |
| `/classes/[classId]/students/[studentId]` | One student | (new) |
| `/classes/[classId]/grades` | Grades tab, CSV | Per-practice gradebooks only |
| `/classes/[classId]/practice/new`, `…/practice/[practiceId]` (and `/edit`, `/preview`) | A practice with its period rows | `/reviews/new`, `/reviews/[reviewId]` |
| `…/practice/[practiceId]/periods/[periodId]` | One practice in one period | `/reviews/[r]/classes/[c]` (built last week) |
| `…/practice/[practiceId]/periods/[periodId]/students/[studentId]` | Activity log | `/reviews/[r]/classes/[c]/students/[s]` |
| `/classes/[classId]/skills/new`, `…/skills/[skillId]` (and `/edit`, `/questions/new`, `/questions/[q]/edit`, `/import`) | Skill page and its questions | `/question-bank/*` |
| `/classes/[classId]/tests/…` | Test builder, results, live view | Planned `/assessments` (phase 8) |
| `/classes/[classId]/labs/[labId]` | A lab in this class, its periods | (phase 7) |

The period filter on Overview, Students and Grades is a search param
(`?period=<periodId>`), so it survives reloads and links.

The sidebar becomes **Home · My Classes** (with each class listed under it) ·
**Reports** (shown, not built, as today). Reviews, Labs and Question Bank
leave the teacher sidebar.

### 3.2 Student

| Route | Page | Notes |
|---|---|---|
| `/` | Home: Continue, Assignments (soonest first, all classes), class cards, Join a class | Redesigned |
| `/classes` | Classes list | Same |
| `/classes/[classId]` | Class page, **Unit work** tab | Today's student `/classes/[id]` takes a period id; redirect as §3.3 |
| `/classes/[classId]/skills` | **My skills** tab | New |
| `/assignments/[assignmentId]`, `/attempts/[attemptId]` | Practice overview and practice | **Unchanged** |
| `/labs`, `/labs/[labId]…` | Lab catalog and running a lab | Unchanged; reached from "Practice on your own" |

Students see the class name with their period ("Honors Chemistry · Period
3"). They keep the word "assignment".

### 3.3 Redirects for old links

As with `/assignments/[id]` last week, each old page becomes a small server
page that looks the id up as the signed-in teacher and calls `redirect()`.
Next's static `redirects` can't map ids.

| Old | New |
|---|---|
| `/classes/[periodId]` (teacher) | `/classes/[classId]?period=[periodId]` |
| `/classes/[periodId]` (student) | `/classes/[classId]` |
| `/reviews` | `/classes` |
| `/reviews/[reviewId]` (and `/edit`, `/preview`) | `/classes/[classId]/practice/[reviewId]…` |
| `/reviews/[r]/classes/[c]` (and `/students/[s]`) | `…/practice/[r]/periods/[c]…` |
| `/assignments/[id]` (teacher) | `…/practice/[r]/periods/[c]` (today it goes to `/reviews/…`) |
| `/question-bank` | `/classes` (one class: that class's Units tab, Skills filter) |
| `/question-bank/[objectiveId]…` | `/classes/[classId]/skills/[objectiveId]…` |
| `/question-bank/new`, `/question-bank/import` | `/classes` with a note to pick a class |

`revalidatePath` calls in the server actions move to the new paths (one
helper in `lib/paths.ts`, as last week). The old routes stay as redirect
stubs for at least one school year.

### 3.4 Pages that are retired

The Reviews list, the Question Bank list and the teacher Labs dashboard.
The Labs dashboard's "needs attention" and per-lab data move to class
Overview, Home and the lab's page in a class (phase 7).

---

## 4. Labs and tests in the model

### 4.1 Labs

- The catalog stays in code (`lib/labs/registry.ts`). Each lab gains
  `subjects: ["chemistry"]`. **+ New → Lab** shows the catalog filtered to
  the class's subject (a toggle shows all).
- Adding a lab to a unit creates an `activities` row (kind `lab`,
  `lab_id`). The same lab can be in two units (an intro and a review).
- **Assigning a lab to periods** is labs phase 3 ("lab assignments", already
  reserved: `lab_attempts.assignment_id` and `class_id` exist with a check
  that they're null). It becomes a new `lab_assignments` table
  (`id`, `activity_id`, `class_id` (period), `opens_at`, `due_at`,
  `counts_for_grade`, `mode`, `archived_at`), one row per period, the same
  "rows per period" pattern as practice. Then the check on `lab_attempts`
  is dropped and the FK added. The score shown in Grades is the best
  `lab_attempt_scores.total` among the student's attempts for that lab
  assignment.
- **Free play** ("Practice on your own"): today's unassigned lab attempts,
  unchanged, never graded.

### 4.2 Tests (assessments design, phase 2 onward)

The assessments design holds; the changes are about where things live:

- `assessments` gets an `activities` row (kind `test`) and lives in a class
  and unit, built at `/classes/[classId]/tests/…`, not `/assessments`.
- `assessment_assignments.class_id` is a **period**. Unchanged otherwise:
  one row per period, opens/closes, time limit, sheets, results release.
- Extra time: `student_accommodations` keyed by class (§1.4), per-test
  override unchanged.
- **Questions from skills in the same class**, picked one by one (as
  designed). **Random from a skill** (in the wireframe) is the "question
  pools" item of assessments phase 5; it needs
  `assessment_sections (assessment_id, objective_id, count, points, position)`
  and a draw at start (stored in `assessment_attempt_items`, as the
  shuffle already is). I suggest keeping it in phase 5.
- **"Only on this test" questions.** Questions require a skill today
  (`questions.objective_id not null`, and the answer-key and response FKs
  rely on it). Recommendation: each test gets one hidden skill
  (`learning_objectives.kind = 'test_only'`, new column, default `skill`)
  that holds its own questions. It never appears in skill lists, practice
  or statistics. Every existing FK keeps working. (Decision 7.)
- **"Practice won't use it until the test has closed in every period."**
  A question added to a test while the test is assigned and not yet closed
  in some period is held out of practice dealing: the dealing function
  skips questions on an unclosed test. That changes one SQL function used
  by practice, so it gets its own DB tests, and the "10 active questions"
  readiness count must agree with it (a held question doesn't count).
  (Decision 8.)

---

## 5. Build phases

Each phase ships on its own, behind no flag, and leaves the app working.
Database changes are shown before they're applied anywhere.

| # | What | Database | Visible change |
|---|---|---|---|
| 0 | Wording (`wording-proficient`, done on its branch): merge first | — | "proficient" everywhere |
| 1 | **Done, live 2026-12-07** (migration `20261207120000_mastery_lab_courses.sql` applied to hosted; app merged into main). **Classes above periods.** `courses`, `classes.course_id`, backfill (§2.1) after you check the grouping query. My Classes shows classes with their periods; New class creates a class with periods; Merge classes | Migration 1 | My Classes groups periods |
| 2 | **Done, live 2026-12-06** (migration `20261208120000_mastery_lab_units.sql` applied to hosted; app merged into main). **Units and placement.** `units`, `activities`, skill `course_id`/`unit_id`, `course_shared_skills`, backfill (§2.2: practice split, skills shared). Class page with Overview (basic) and Units tabs (shared skills labeled); + New for Practice, Skill, Unit; drag to reorder; old `/classes/[periodId]` redirect | Migration 2 | Class page with units |
| 3 | **Done, live 2026-12-07** (app merged into main first, then migration `20261209120000_mastery_lab_drop_old_create.sql` applied to hosted; plan and decisions in `docs/redesign-phase-3-plan.md`). Migration 3 only drops the two old signatures and `private.default_course`. **Practice and skills move into the class.** Activity page with period rows (the review-classes page, moved); skill page with per-class stats under the school-year rule; Share with / Stop sharing / Copy to another class; question pages moved; Reviews and Question Bank retired with redirects; sidebar Home · My Classes. Then `not null` on the new columns. **Drop the old `create_objective(text, text, text)` and `create_review(text, text)`** once nothing in the app calls them (migration 2 keeps them as wrappers that put the new skill or practice in the teacher's default class, under No unit, so the live app keeps working between the migration push and the app deploy) | Migration 3 (views, `copied_from_id`, `not null`, drop the two old signatures) | New navigation |
| 4 | **Done, live 2026-12-08** (migration `20261210120000_mastery_lab_students.sql` applied to hosted first, then the app merged into main; plan and decisions in `docs/redesign-phase-4-plan.md`). **Students tab and one student.** Per-period class codes, roster, Manage periods (add, rename, archive, reopen; merge stays on My Classes; moving a period to another class is later), move a student between periods, extra time stored | Migration 4 (`student_accommodations`, `set_extra_time`, `move_student_period`, `student_skill_status`; `join_class` and `restore_student` refuse a second period) | Students tab |
| 5 | **Done, live 2026-12-08** (migration `20261211120000_mastery_lab_grades.sql` applied to hosted first, then the app merged into main; plan and decisions in `docs/redesign-phase-5-plan.md`). Also missing and inactive in Needs attention. **Grades tab.** Practice columns (share of skills proficient), unit and period averages, missing/late in words, CSV | Views only | Grades tab |
| 6 | **Done, live 2026-12-08** (migration `20261212120000_mastery_lab_student_pages.sql` applied to hosted first, then the app merged into main; plan and decisions in `docs/redesign-phase-6-plan.md`). **Student side.** Home, class page (Unit work), My skills | `student_skill_status` (created in phase 4; students may need their own read access) | New student pages |
| 7 | **Done, live 2026-12-09** (migrations `20261213120000_mastery_lab_labs_in_units.sql` and `20261214120000_mastery_lab_lab_score_pending.sql` applied to hosted first, then the app merged into main; plan and decisions in `docs/redesign-phase-7-plan.md`). **Labs in units** (labs phase 3). Labs join units as activities, are assigned to periods (Graded or not, due dates, extensions) and show in Grades, Overview, Home, Unit work and one student's page; the lab picker; "Assign now" when adding a lab or publishing practice; a hand-in whose score isn't stored yet shows "score pending", never Missing; the teacher Labs page is retired (students keep `/labs`) | `lab_assignments`, `lab_student_deadlines`, FK on `lab_attempts`, `lab_gradebook_cells`, `my_lab_assignments` | Labs assigned to periods, in Grades |
| 8 | **Tests** (assessments phases 2–4) on this model | As in the assessments design, adjusted per §4.2 | Tests |
| 9 | Later (after the redesign, first): carry practice progress over when a student moves period (roadmap). Then: Copy a unit to another class; Copy a practice to another class (phase 3 plan, decision 9); Copy this class for next year; Random from a skill; Practice on your own for skills; Home "live now" for tests | — | — |

Phases 1–3 are the core and touch the most code; 4–6 are mostly new pages
on existing data. Assessments phase 2 starts after phase 3 (the navigation
doc asks for that order), and can run alongside 4–6.

Testing per phase: DB tests for every new RPC and trigger (same-class
checks, merge, move period, practice split), a migration test that runs
the backfill on a seeded copy and checks every period, practice and skill
landed once, the existing 81 DB tests and unit tests unchanged, and a
browser list per phase.

---

## 6. Decisions (2026-12-06)

All approved as recommended, except 4 (changed) and 9 (approved, with a
follow-up on the roadmap).

| # | Question | Decision |
|---|---|---|
| 1 | **How to group today's classes into classes with periods.** | Same name (ignoring case and spacing) and same school year = one class; each row becomes a period. Before the migration you run a read-only query I write, which lists the proposed grouping per teacher, and tell me about any you want grouped differently. Teachers can merge classes afterwards. |
| 2 | What a period is called on screen | Its section ("Period 3") when set, else its old name. A period can be renamed on Manage periods. |
| 3 | One `activities` table for the order of practice, tests and labs in a unit | **Yes** (§1.3). The alternative (columns on each table) can't keep one order across three tables. |
| 4 | Practice and skills used by two classes | **Changed.** **Split practice** into one copy per class (assignments repointed; no student work changes), as recommended. **Skills: a teacher can share a skill between their own classes** (labeled "Shared with Chemistry" in each class that has it) **or copy it to another class** (§1.3.1). Existing skills used in two classes become shared. Student proficiency stays separate per period and class; question statistics can be shown per class. |
| 5 | Subject of existing classes | `chemistry` for all (every current lab is chemistry); the teacher can change it. |
| 6 | When the school year starts | **July 1**, for everyone. A per-teacher setting can come later if a school needs another date. |
| 7 | Where "Only on this test" questions live | A **hidden skill per test** (`kind = 'test_only'`); no change to the question tables' keys. |
| 8 | Holding a test's new skill questions out of practice until the test closes in every period | **Yes**, in the dealing function, with its own tests, and held questions don't count toward the 10 needed. |
| 9 | Moving a student to another period "keeping work" | **Approved for v1:** their old period's work stays theirs and shows on their student page, My skills and Grades (a Grades cell uses their row in whichever period they were in). A practice in the new period starts from that period's own progress. **Follow-up:** "carry practice progress over when a student moves period" is on `docs/roadmap.md` as the next item after the redesign. |
| 10 | Extra time stored per class or per period | **Per class** (§1.4), so it follows a period move. |
| 11 | Old addresses | Keep redirect pages for **at least one school year**. |
| 12 | Teacher Labs dashboard | **Retire it** in phase 7; its parts move to Home, class Overview and the lab's page. Students keep `/labs` for free play. |
