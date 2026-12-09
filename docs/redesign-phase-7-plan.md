# Navigation redesign, phase 7: labs in units

Status: **approved 2026-12-08**, on branch `redesign-phase-7`: all 12
decisions as recommended. Migration 7 approved and applied to the **local**
database only. **Built 2026-12-08; live 2026-12-09** (both migrations applied to hosted,
then the app merged into main).

Follow-up (approved 2026-12-08, applied locally): migration
`20261214120000_mastery_lab_lab_score_pending.sql`. A guided attempt
handed in without a stored score (signing failed) is never Missing: it
shows **Handed in · score pending** (by the deadline) or **Handed in late ·
score pending** (after it, nothing scored by it), stays out of averages
and Needs attention, and "View report" opens it, which stores the score.
Once scored it shows as before (graded, or Missing with Late).

**Assign now** (added 2026-12-08, at your request): adding a lab from the
picker (+ New → Lab, + Add to unit → Lab here) and publishing a practice
(its Publish card, since a new practice needs skills before it can be
assigned) offer an optional "Assign now" section: periods (all ticked),
opens, due, and Graded (on). Filled in, it adds (or publishes) and assigns
in one step; left off, it only adds or publishes (planning). One set of
dates for the ticked periods; a period's own dates stay on the activity's
page (a better per-period flow is on the roadmap). If a period can't have
it, the message names the period and the reason, and the lab or practice
stays in its unit. The same database rules apply as on the activity's page.

Background: `docs/navigation-redesign-tech.md` §1.3 (activities), §3.1 (the
lab route), §3.4 (the Labs dashboard is retired), §4.1 (labs), decision 12;
`docs/lab-attempts-design.md` §7 (the reserved assignment link);
`docs/labs-dashboard-design.md` (phase 3, lab assignments); the wireframes
"Class — Units", "Class — Overview", "Class — Grades", "Home", "Student —
Home", "Student — Class page", "Student detail" and "Lab assignment
results".

Students keep the word **assignment**; teacher screens don't use it. Nobody
sees "master": skills stay **Not started → Developing → Proficient**, and a
lab shows a **score** (a percent), not proficiency.

## What exists today

- **The catalog** is code (`lib/labs/registry.ts`): the titration lab
  (available) and two coming-soon labs. No subjects yet.
- **Lab attempts are saved** (`lab_attempts`, events, secrets, scores).
  Guided attempts are scored out of 100 when handed in; free play isn't
  scored. At most one attempt in progress per student, lab and mode.
  `lab_attempts.assignment_id` and `class_id` exist but must be null (a
  check), and `start_lab_attempt` refuses an assignment: both reserved for
  this phase.
- **Teachers** see a Labs page (`/labs`): the lab library with **Preview**,
  and "Recent student attempts" from every class. They can't assign a lab.
- **Students** see `/labs` (Continue, the catalog) and each lab's page with
  Guided / Free play and "Your attempts".
- **Classes** hold practice in units through `activities` (kind `practice`
  only). Grades, Overview, Home and the student pages know practice only.

## What phase 7 builds

### 1. Labs in units (teacher, Units tab)

- **+ New → Lab** and **+ Add to unit → Lab** open the **lab picker**: the
  catalog filtered to the class's subject, with **Show all labs**
  (decision 9). Each lab card: name, minutes, what's randomized and how
  it's scored, **Preview** (as today, nothing saved) and **Add**. Coming-soon
  labs are shown greyed out and can't be added.
- Adding creates an `activities` row (kind `lab`, the catalog id). It sits
  in the unit's one order with practice: drag to reorder or move between
  units, as practice does today. The same lab can be in two units (an intro
  and a review).
- The Units tab row: **Lab** label, the lab's name, "From STEMwise · 40
  min", the periods it's assigned to and the due date ("Not assigned yet"
  otherwise), as in the wireframe. The **Labs** filter chip is shown.
- **Remove from unit** for a lab nobody has started yet; once a student has
  an attempt on it, **Archive** instead (decision 10).

### 2. The lab's page in a class: `/classes/[class]/labs/[activityId]`

Addressed by the activity (decision 8), because the same lab can be in two
units. Like a practice's page:

- Header: lab name, unit, "From STEMwise · 40 min", **Preview**.
- **One row per period**: Assign (open date, due date, Graded or not
  graded; decision 3), or the assignment's dates, **Edit**, **Archive**, and
  progress: done · in progress · not started, and the average score.
- **One period's results** (from the "Lab assignment results" wireframe,
  without the live flags, which are labs phase 4): Student, Status (Not
  started / In progress / Handed in / Missing), Best score, Late, Last
  activity, **View report** (today's report page). Summary strip: done x of
  N, in progress, not started, average score.

### 3. Grades, Overview, Home, the student page (teacher)

- **Grades** (decision 5): a lab is a column in the unit's order, showing
  the **best score** as a percent; "Missing" in words after the deadline
  with nothing handed in (counts as 0, like practice); late work shown as
  for practice. Unit and period averages include lab columns like any
  other column. Labs that aren't graded are hidden while **Only what
  counts for a grade** is checked (the existing checkbox, unchanged). The
  CSV follows.
- **Needs attention** (decision 6): missing graded labs are listed with
  missing practice ("Missing: Titration lab"), with Mark as helped. Saving
  lab work counts as activity, so the inactive reason reads **"no work in
  N days"** (was "no practice in N days"; approved).
- **Overview**: labs in **Coming up** (Lab label, periods, due date); the
  per-lab numbers are on the lab's page.
- **Home**: labs in the week's list, as in the wireframe.
- **One student** (Students tab): labs in the work list with status and
  best score.

### 4. Student side

- **Home**: lab assignments in **Assignments** with the **Lab** label (the
  space left in phase 6), "Trial 2 of 3" or the best score, the due date,
  **Start / Resume → / Done · 86%**. **Continue** shows whichever practice
  or lab the student was in most recently.
- **Unit work**: labs in the unit's order with the same row. "N of M done"
  counts labs (done = handed in; graded: by the deadline).
- **Starting an assigned lab** goes to the lab's page with the assignment
  (`/labs/titration?assignment=…`): the start panel shows the class and
  due date, and the attempt is **Guided** (decision 2). Free play stays
  available there and on `/labs`, never graded.
- **Removed students**: unchanged (their old work isn't shown).

### 5. The teacher Labs page is retired (decision 12, tech doc decision 12)

- **Labs** leaves the teacher sidebar. A teacher opening `/labs` goes to My
  Classes with a note: "Labs are in each class now: + New → Lab."
  (decision 11).
- Its parts move: the **library and Preview** into the lab picker;
  **recent attempts** into each lab's page (per period) and the one-student
  page. The report page (`/labs/[lab]/attempts/[attempt]`) and Preview
  (`/labs/[lab]/lab?preview=1`) stay.
- Students keep `/labs` for free play, plus their assigned labs in Continue
  and the catalog's status line.

## Migration 7 (shown to you before it's applied anywhere)

Order: **migration first, then the app** (the live app ignores the new
kind and table; nothing it reads changes shape). Contents:

1. **`activities`**: kind may be `lab`; new column `lab_id` (the catalog
   id, same format as `lab_attempts.lab_id`); the "exactly one column for
   its kind" check covers it. RPCs `add_lab_activity(course, unit, lab_id)`
   (end of the unit's order), `remove_lab_activity` (nobody has started it)
   and `set_lab_activity_archived` (new `archived_at`, labs only).
   `move_activity` already works for any activity.
2. **`lab_assignments`**: `id`, `teacher_id`, `activity_id`, `class_id`
   (period), `lab_id` (copied from the activity, for the attempt link),
   `opens_at`, `due_at` (nullable), `graded` boolean, `archived_at`,
   `created_at`. One row per period and activity (unique). Same-class check
   (the period's class is the activity's class). RPCs
   `create_lab_assignment`, `update_lab_assignment` (dates; graded locked
   after the first attempt), `set_lab_assignment_archived`.
   Per-student extensions reuse the idea of `assignment_student_deadlines`
   in a small `lab_student_deadlines`, set by `set_lab_student_deadline`
   (decision 4).
3. **`lab_attempts`**: drop the "no assignment yet" check; add the foreign
   key `(assignment_id, class_id) → lab_assignments (id, class_id)`; the
   one-in-progress rule becomes per student, lab, mode **and assignment**
   (so an assigned attempt never abandons free play or another class's
   attempt). `start_lab_attempt` accepts an assignment the student is
   active in, open, not archived, guided only, for that lab.
4. **Read rules**: teachers read their own lab assignments; students read
   the ones in their active periods once open (like practice). An attempt
   on an assignment is readable by that assignment's teacher, as the lab
   attempts design §3.5 promised.
5. **Views** (security invoker; teacher views with the explicit teacher
   condition, as migration 6 taught us):
   - `lab_gradebook_cells`: per lab assignment and student, status, best
     score by the deadline, late best, Missing; same school-year and
     enrollment rules as `gradebook_cells`.
   - `my_lab_assignments`: the student's open lab assignments with their
     effective due date, status, attempt in progress (trial) and best score.
   - `student_missing_work` gains missing graded labs (a `kind` column);
     `student_inactive` counts lab saves as activity.
6. Catalog test: one new table (+ deadlines table), new RPCs and views, the
   changed check and index.

## Testing

- **DB tests** (`labs-in-units.test.mjs`): adding, moving and removing a
  lab activity; one lab twice in a class; assigning to a period of another
  class is refused; a student starts an assigned attempt only when active,
  open, guided and for that lab; assigned and free attempts don't abandon
  each other; another teacher can't read the attempts; best score by the
  deadline, late, Missing; students see no teacher views; the catalog.
- **Unit tests**: lab status and grade rules (`lib/lab-grades.ts`), the
  subject filter, row text.
- **Browser tests** (new `12-labs-in-units.spec.ts`, with screenshots): the
  lab picker (subject filter, Show all, Preview), adding to a unit and
  reordering, assigning to periods, the lab's page, Grades with a lab
  column, Overview's Coming up, the student's Home and Unit work with a lab,
  starting an assigned lab, teacher `/labs` going to My Classes, students
  keeping `/labs`. The seed hands in a guided attempt without a score; the
  test opens its report, which signs and stores the score through the
  app's real path (the local key), so Grades has a number.
- A wording check: no "master"; teachers don't see "assignment".

## Suggested order of work (commits)

1. Migration 7 and its DB tests (shown to you before applying).
2. Registry subjects, data layer, unit tests.
3. Units tab: lab picker, lab rows, remove/archive.
4. The lab's page with period rows and results; assigning.
5. Grades, Overview, Home, one student, Needs attention.
6. Student Home, Unit work, Continue, the start panel with an assignment.
7. Retire the teacher Labs page; sidebar; browser tests, screenshots, docs.

## Not in phase 7

"In the lab right now", "Might need help" and Common mistakes (labs phase
4); Canvas passback for labs; attempt limits (decision 7); tests (phase 8);
Copy a unit or class (phase 9).

## Decisions for you

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Where lab assignments live** | a) a new `lab_assignments` table, one row per period (tech doc §4.1). b) reuse `assignments` (built around practice and skills) | **a.** As the tech doc planned; `assignments` carries skills, pools and the proficiency rule that don't apply to labs. |
| 2 | **Mode of an assigned lab** | a) always **Guided** (scored); free play stays separate and never graded. b) the teacher picks Guided, Free play or Student chooses | **a.** Only guided attempts have a score; an assigned free-play lab would have nothing to show in Grades. |
| 3 | **Graded or not** | a) per period, **Graded** or **Not graded** (like practice); not-graded labs show their score but don't count in averages. b) always graded | **a.** Same idea as practice, so teachers can assign a lab as a warm-up. |
| 4 | **Extensions** | a) per-student deadlines for labs, like practice (a small table, set from the lab's period results). b) none for now | **a.** Missing and late depend on the deadline; without extensions a teacher can't excuse an absent student. |
| 5 | **Which attempt counts** | a) the **best** score among guided attempts handed in by the student's deadline; after it, a better late score shows as "late" (like practice). b) the latest. c) the first | **a.** Matches practice ("best before the deadline"), and the dashboard design's "best counts". |
| 6 | **Needs attention for labs** | a) missing graded labs join "missing", and lab work counts as activity for "inactive". b) leave labs out | **a.** Otherwise a student doing only labs would show as inactive, and missing labs would go unnoticed. |
| 7 | **Attempts allowed** | a) unlimited, best counts (decision 5). b) 1 / 2 / unlimited per assignment | **a** now; a limit is easy to add later (one column) if you want it. **Approved; "attempt limit per period for graded labs" is on the roadmap as an early follow-up.** |
| 8 | **The lab's address in a class** | a) `/classes/[class]/labs/[activityId]`. b) `/classes/[class]/labs/[labId]` (tech doc) | **a.** The same lab can be in two units; the catalog id alone can't tell them apart. |
| 9 | **Lab picker filter** | a) the class's subject, with **Show all labs**; coming-soon labs greyed. b) everything, grouped by subject | **a.** As the tech doc says; today every lab is chemistry. |
| 10 | **Removing a lab from a unit** | a) Remove while nobody has started it; Archive once anyone has (hidden from students, kept in Grades history). b) always Archive | **a.** Same as practice: no history, no reason to keep it. |
| 11 | **Teacher `/labs`** | a) goes to My Classes with a note; Preview and reports keep working. b) keep a read-only catalog page | **a.** Decision 12 retires the dashboard; the picker has the catalog and Preview. |
| 12 | **Lab attempts started before an assignment existed** | a) they stay free (not linked); the assigned attempt starts fresh. b) link an in-progress guided attempt to the new assignment | **a.** Linking would change an attempt's meaning after the fact (its start date, unknown and score may predate the assignment). |
