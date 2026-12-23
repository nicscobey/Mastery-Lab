# Navigation redesign, phase 5: Grades tab, missing and inactive

Status: **live 2026-12-08** (migration applied to hosted first, then the
app merged into main). Approved 2026-12-08. All 14
decisions as recommended, except 5 (changed: averages count only work
that's past due); the table at the end has the final wording.

Background: `docs/navigation-redesign-tech.md` (phase 5 row, §1.5 school
year, §6 decision 9 on moved students), `docs/redesign-phase-4-plan.md`
(decision 2: "missing" and "inactive" wait for Grades), and the wireframe
"Teacher — Class: Grades" on the "Redesign: classes & units" page.

## What exists today

- **Two kinds of practice.** Each practice is assigned per period
  (`assignments`) as **formative** (no grade; optional due date) or
  **graded** (required due date that only moves later, extensions per
  student, a grade finalized after the deadline, teacher adjustments).
- **Per student, per assignment** (`assignment_progress` and the
  `student_assignment_grades` view): the current share of skills
  proficient (`current_pct`), the best share **before** their deadline
  (`best_pct_before_due`, empty if they answered nothing before it), the
  finalized grade, the teacher's adjusted grade, and the last activity.
  Practice after the deadline is allowed but never raises the grade.
- **Grades today** live on each practice's period page, one practice at a
  time. There is no class gradebook and no CSV.
- **Needs attention** has: struggling, left mid-question, copy attempts,
  possible browser extension, consistently fast. "Mark as helped" writes a
  dismissal per student and practice (or none, for the speed flag).
- **School year**: each class has one; `private.current_school_year()`
  (July 1 start) exists.

## What phase 5 builds

### 1. Grades tab: `/classes/[class]/grades`

Tabs become **Overview · Units · Students · Grades**.

- **Filters** (all in the address, so a link reopens the same view):
  - **Period chips** (All periods, P2, P3, …), as on Overview and Students.
  - **Unit**: each unit, No unit, All units. Default: the current unit.
  - **Only what counts for a grade** (checkbox): graded practice only.
- **Buttons**: **Export CSV**. **Send to Canvas** is hidden until Canvas
  sync is built (like Import from Canvas in phase 4).
- **The table**:
  - One row per student in the chosen period(s); student name opens their
    page. Sorted by name; with All periods, grouped by period.
  - Columns in the unit's order (the Units tab's order). Each header: a
    small "Practice" label, the title, and the due date ("due Dec 12";
    with All periods and different dates per period, "due dates vary";
    formative ones say "No grade" when shown).
  - **Tests** and **Labs** columns appear here once they exist (phases 7
    and 8); nothing to build now beyond leaving room for the label.
  - A **unit average** column per student at the end, with the help text
    "Averages work that's past due." (decision 5).
  - A **period average** row at the bottom (decision 6), same rule.
  - Clicking a cell opens that student's log for that practice (today's
    page).
- **Cells for practice** (decisions 1, 3, 4): words first, so nothing is
  told by color alone.
  - Not due yet or formative: **Proficient**, **2 of 3 skills**, or
    **Not started**.
  - Graded and past the student's deadline: the **grade** (adjusted if the
    teacher adjusted it, else finalized, else best before the deadline),
    for example **67%**.
  - **Missing**: graded, past their deadline, and they answered nothing
    before it. Shown as the word "Missing" (also tinted).
  - **Late**: graded, and work after their deadline raised their share,
    for example **67% · Late: 100%**, or **Missing · Late: 100%**. The
    grade doesn't change; the teacher can adjust it on the practice page.
  - **—**: wasn't in that period when it was due, or not assigned to the
    student's period.
- A line under the table: "Click a cell to open that student's work. "—"
  means not assigned or not in the period then. Columns follow the order
  of the unit. Only this school year is shown."
- **School year**: a class from a past school year shows "Grades show the
  current school year only. This class is from 2025-26." and no table
  (decision 9).

### 2. Export CSV

What's on screen, with the same filters (decision 7): one row per student
(Student, Period), then one column per practice with the number (0–100),
then the unit average (past-due work only, as on screen), then counts of
Missing and Late. A file name like
`Chemistry - Period 3 - Unit 2 Moles - grades 2026-12-08.csv`. Served by a
route handler under the Grades tab, teacher only.

### 3. Needs attention: missing and inactive

Both use the same rules as Grades, so they can't disagree.

- **Missing** (decision 10): one reason per graded practice that is
  Missing for the student: "Missing: Moles practice (due Dec 3)". It stays
  until Mark as helped, the teacher adjusts that grade, or the practice is
  archived.
- **Inactive** (decision 11): the student is in a period that has practice
  open now, and hasn't answered anything in this class for **7 days**
  (or since they joined, if that was 7+ days ago): "Inactive: no practice
  in 9 days". It clears by itself when they practice again; Mark as
  helped hides it until they practice and then go quiet again.
- **Where they show** (decision 12): class Overview, the Students roster
  and the student page, like the others. Home's list keeps today's flags
  and gets one line per class instead ("Chemistry: 3 missing, 2
  inactive"), linking to the Students tab, so Home isn't flooded.
- **Mark as helped** clears these too, only the ones showing now (phase 4
  decision 3).

## Migration 5 (shown to you before it's applied anywhere)

Only additions and two view fixes, so the order is **migration first,
then the app**.

1. **`attention_dismissals`**, a new table for Mark as helped on missing
   and inactive: kind (`missing` with a practice, `inactive` with a
   period), teacher, student, time. Today's dismissals
   (`watch_dismissals`) are keyed only by student and practice (or none,
   for the speed flag), so sharing them would let "missing" hide a later
   "struggling" on the same practice, and "inactive" hide the speed flag.
   A separate table keeps `watch_dismissals` and the three views that read
   it exactly as they are. (Changed while writing the migration: the plan
   first proposed a `kind` column on `watch_dismissals` and re-creating
   those three views; this does the same with nothing existing touched.)
2. **`dismiss_attention(student, kind, practice, period)`**: new RPC, same
   checks as `dismiss_watch` (the teacher's own student and practice or
   period). `dismiss_watch` stays as it is.
3. **`gradebook_cells`** view (security invoker): one row per assignment
   and student who was in the period when it was open (removed students
   included, flagged), with course, unit, activity, mode, due dates, the
   student's effective deadline, current share, best before deadline,
   finalized and adjusted grade, **status** (`not_started`, `in_progress`,
   `proficient`, `graded`, `missing`), **late** (true/false), the late
   share, and last activity. Only classes in the current school year
   (§1.5), so no page can forget the rule. The page, the CSV and the
   missing flag all read it.
4. **`student_missing_work`** and **`student_inactive`** views: the two
   new needs-attention reasons, with dismissals applied (same pattern as
   `student_struggling`).
5. Catalog test: one new table, one new RPC, three new views.

## Testing

- **DB tests**: gradebook statuses (not started, in progress, proficient,
  graded, missing, late; an extension moves the deadline; an adjusted
  grade wins; a student who joined after the deadline gets no row; a moved
  student's old-period row); the school-year rule (a past-year class has
  no rows); another teacher sees nothing; a student sees nothing.
  Missing: appears after the deadline, gone after Mark as helped, an
  adjusted grade, or archive. Inactive: appears after 7 quiet days with
  open practice, not without open practice, clears on a new answer, comes
  back after a dismissal only after new activity and 7 more quiet days.
  Dismissing missing or inactive leaves struggling and speed flags alone.
- **Browser tests** (new `09-grades.spec.ts`): the tab, chips, unit
  picker, Only what counts, columns in unit order, cells in words
  (Proficient, 2 of 3 skills, Missing, Late), unit average, period
  average, a cell opens the log, CSV download contents, no Send to
  Canvas; missing and inactive on Overview, Students and the student page,
  Mark as helped clears them; Home's summary line. The seed gains a graded
  practice past its deadline (one missing, one late, one graded with an
  adjustment) and a quiet student.
- **Unit tests** for the cell wording, averages and CSV building.
- A wording check: no "master", no teacher-facing "assignment".

## Built

- **Migration 5** (`20261211120000_mastery_lab_grades.sql`), applied to
  hosted 2026-12-08: `attention_dismissals`, `dismiss_attention`,
  `gradebook_cells`, `student_missing_work`, `student_inactive`.
- **Pages**: `/classes/[class]/grades` (`?period=`, `?unit=` a unit id,
  `none` or `all`, `?all=1` turns off "Only what counts for a grade") and
  `/classes/[class]/grades/export` (the CSV, teacher only; 404 for anyone
  else and for a past-year class). The class header has a Grades tab.
- **Needs attention**: missing and inactive on Overview (with Mark as
  helped, and "N more on the Students tab" past 8), the roster and the
  student page (Mark as helped clears every reason shown, of any kind).
  "Mark as helped" is the one name for this action everywhere, Home and
  Overview included (it was "Dismiss" there). The student page's Work list
  says "Missing" for missing practice, as Grades does.
- **Grades with All periods**: each period's average row closes its group;
  the All periods row is last. Home's card gets
  one line per class ("Earth Science: 1 missing, 1 inactive"; counts are
  students) linking to the Students tab.
- **Rules worth knowing**:
  - Averages: a student's average is the mean of their past-due cells
    (Missing as 0); the period row averages each column the same way, and
    its average column is the mean of the students' averages.
  - In the CSV, a cell that isn't past due has the current share of skills
    proficient (0–100); only the average column is limited to past-due work.
    Names starting with `=`, `+`, `-` or `@` are escaped so spreadsheets
    don't run them as formulas.
  - "Inactive: no practice in N days" counts whole days since the latest of
    the student's last answer, joining, and the earliest open practice
    opening.
- **Tests**: 14 new DB tests (`supabase/tests/grades.test.mjs`) and the
  catalog (43 tables, 77 RPCs, 17 views); unit tests for cells, averages and
  the CSV (`lib/test/grades.test.ts`); `e2e/09-grades.spec.ts` (9 tests)
  and screenshots 13–14c. The seed adds an Earth Science class. In
  `e2e/03-skill.spec.ts`, the share helper now uses only visible controls:
  with a third class the previous page's hidden Share form matched too.

## Suggested order of work (commits)

1. Migration 5 and its DB tests (shown to you before applying).
2. Grades data layer (cells, averages, CSV) and unit tests.
3. Grades tab page and filters.
4. Export CSV.
5. Missing and inactive in Needs attention; Home summary line.
6. Browser tests, screenshots, wording pass, docs.

## Not in phase 5

Send to Canvas (Canvas sync); tests and labs columns (phases 7, 8);
changing a grade from the Grades tab (the practice page already does it;
decision 8); past school years (Analytics, roadmap); per-teacher
inactivity threshold; weights or categories for averages.

## Decisions (approved)

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **What a practice cell shows** | a) words before the deadline ("Proficient", "2 of 3 skills", "Not started"), the grade as a % after it (graded only). b) always a % | **a.** Matches the wireframe and the proficiency idea; the % appears once it is a grade. The CSV always has numbers. (Dec 23, 2026, with part credit: under way it shows the score too, "15% so far", with "0 of 2 skills" under it.) |
| 2 | **"Only what counts for a grade"** default | a) on, kept in the address; with nothing graded in the unit, a note says so and offers to show all practice. b) off | **a.** It's the gradebook; the wireframe has it on. |
| 3 | **Missing** | a) graded, past the student's own deadline (with extensions), was in the period then, and answered nothing before it. b) also formative practice past its due date and not started | **a.** Formative practice has no grade, so "missing" would be a second meaning. Formative past due just stays "Not started". |
| 4 | **Late** | a) graded, and work after the deadline raised their share; the cell shows both ("67% · Late: 100%"), the grade doesn't change. b) late work replaces the grade | **a.** That's today's grading rule; the teacher can adjust the grade on the practice page if they accept late work. |
| 5 | **Unit average** | a) the average of the cells shown that are graded or Missing (0), plus started work not yet due at its current share; not started and not due is skipped. b) only graded cells past due | **Approved: b (changed).** The average counts only work that's past due: graded cells, with Missing as 0. Work not yet due is shown in its column but left out of the average, even if started; formative practice is never in it. Help text under the column: "Averages work that's past due." The same rule applies to the CSV's average column and the period average row (a column with nothing past due says "Not due yet" there). |
| 6 | **Period average row** with All periods | a) one row per period, then "All periods". b) only one class-wide row | **Approved: a.** Due dates differ by period, so a per-period row is what teachers compare. Practice columns also say "12 of 29 proficient". |
| 7 | **CSV contents** | a) exactly what's on screen (filters applied), numbers 0–100, Missing as 0, empty for "—", plus Missing and Late counts. b) everything in the class regardless of filters | **a.** Predictable; teachers can pick All periods and All units for everything. |
| 8 | **Editing grades on the Grades tab** | a) not in phase 5; the cell opens the log, and the practice page already adjusts grades. b) adjust in place | **a.** Keeps one place where grades change, with its audit trail. |
| 9 | **Past school years** | a) a past-year class's Grades tab says "Grades show the current school year only" with no table. b) show its grades anyway | **a.** It's the approved rule (tech doc §1.5); comparing years is Analytics. |
| 10 | **Missing in Needs attention** | a) one reason per missing graded practice, until Mark as helped, an adjusted grade, or archive. b) only the most recent one | **a.** Each is a separate thing to follow up on. |
| 11 | **Inactive** | a) 7 days with no answers in the class while practice is open in their period; fixed for now. b) a per-teacher setting now | **a.** A setting can come later (listed in "Not in phase 5"). |
| 12 | **Home's Needs attention** | a) today's flags plus one summary line per class for missing and inactive. b) every missing and inactive student listed on Home | **a.** A whole period missing one practice would push the urgent flags off Home. |
| 13 | **Removed and moved students** | a) removed students hidden (CSV too); a moved student shows once, in their current period, with each cell from whichever period they were in when it was assigned (tech doc decision 9). b) show removed students greyed out | **a.** Matches the Students tab; their work is still on their student page. |
| 14 | **Sort order** | a) by name (grouped by period with All periods). b) needs attention first, like the roster | **a.** A gradebook is scanned by name; Students already sorts by need. |
