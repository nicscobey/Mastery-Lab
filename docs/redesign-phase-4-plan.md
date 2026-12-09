# Navigation redesign, phase 4: Students tab, one student, Manage periods

Status: **live 2026-12-08** (migration 4 applied to hosted, then the app
merged into main); built 2026-12-07, see "Built" below. Approved 2026-12-07: all 12 decisions as
recommended, except 1 (changed) and 3 and 7 (clarified); the table at the
end has the final wording.

Background: `docs/navigation-redesign.md` (what teachers see),
`docs/navigation-redesign-tech.md` (tables, routes, phases; phase 4 row and
§1.4, §1.6), and the wireframes "Teacher — Class: Students" and "Teacher —
One student" on the "Redesign: classes & units" page.

## What exists today

- **Periods** can be added (My Classes), renamed, archived and reopened
  (the period page). Each period has a class code that can be copied,
  renewed ("New code") and turned off or on.
- **Rosters** are per period, on the period page, with Remove and Restore.
- **Needs attention** (Home and the class Overview) lists students who are
  struggling on a practice (fewer than 10 of their last 20 answers right),
  who left questions mid-question, tried to copy, may be using a browser
  extension, or answer consistently fast. "Ignore" clears a flag until new
  evidence appears.
- **Skill progress** is stored per practice and period (proficient or not,
  plus the answers behind it).
- **Not there yet:** extra time (no table), moving a student to another
  period (only Remove, then joining with the other period's code), tests
  (phase 8), labs in units (phase 7), a Canvas roster import.
- **Found while planning:** a student can join two periods of the same
  class (the join code check predates classes). See decision 7.

## What phase 4 builds

### 1. Students tab: `/classes/[class]/students`

The class page gets a third tab: **Overview · Units · Students** (Grades
comes in phase 5).

- **Period chips** (All periods, P2, P3 …), as on Overview. `?period=`
  selects one, so links can open a period directly.
- **A card per period** (one card when a period is selected): "Period 3 ·
  29 students", its class code in large type, and **Copy code**, **New
  code** and **Turn off / Turn on**. **Manage periods** shows once, beside
  the Periods heading above the cards (changed 2026-12-08). No "Import from
  Canvas" until a roster import exists (decision 1).
- **Roster** with search. Columns:
  - **Student** (opens their page);
  - **Period** (short label, P3);
  - **Last active** ("Today", "Yesterday", "6 days ago", "Not yet");
  - **Skills in the current unit**: "3 of 5 proficient" with a bar (header
    names the unit, e.g. "Unit 2: Moles skills"). With no current unit:
    "No current unit" and a link to set one on Units;
  - **Extra time**: 1.5×, 2× or —;
  - **Needs attention**: the reason in words ("Struggling in Moles
    practice: 7 of the last 20 right"; "Left 2 questions mid-question").
    Rows that need attention are highlighted, and the words carry the
    meaning, not the color alone.
- Removed students are hidden behind **Show removed (N)**, with Restore
  (decision 8).
- Sorted: needs attention first, then by name.

### 2. One student: `/classes/[class]/students/[student]`

- **Breadcrumb**: Class / Students / Name. **Header**: name, period, "last
  active today, 2:41 PM". **← Previous / Next student →** (decision 11).
- **Needs-attention banner** when flagged: the reasons in words, and **Mark
  as helped**, which clears the flags showing now; a new flag later (on
  another practice, or new evidence) still appears (decision 3).
- **Work**, for one unit (the current unit by default) or **All units**:
  - each practice given to the student's period: "Practice · Moles
    practice · 2 of 3 skills proficient · due Fri · 67%", linking to the
    student's log for it;
  - practice from a period they were moved out of shows with that period
    ("in Period 2"), so nothing they did disappears;
  - tests and labs: a line saying they will show here once tests and labs
    are in units (decision 5).
- **Skills in the unit** (with "All units", every unit's skills grouped by
  unit): **Not started / Developing / Proficient** in words, and **Last 10**
  ("7 of 10"; — when none).
  - Proficient: proficient in any of their practice in this class.
  - Developing: has answered any question of the skill in this class.
  - Not started: no answers yet.
  - Last 10: their last 10 answers on the skill in this class.
- **Settings for (name)**:
  - **Extra time on tests**: None, 1.5×, 2×, for every test in this class
    (decision 4 on what it says before tests exist);
  - **Period**: change it (decision 6). The help text says: "Their work in
    Period 2 is kept. Progress doesn't carry over yet: in Period 3 they
    start each practice fresh.";
  - **Remove from class**: "Their work is kept. You can add them back from
    Show removed."

### 3. Manage periods: `/classes/[class]/periods`

One page (decision 10) listing every period, open first, then archived:

- **Add a period** (label, e.g. "Period 6"); it gets its own class code;
- **Rename**, **Archive** (with the existing warning), **Reopen**;
- each row shows its student count and links to the Students tab for that
  period.

My Classes keeps "New class" and "Merge"; its add-period form becomes a
link to Manage periods.

### 4. Old addresses and the Overview

- `/classes/[class]/periods/[period]` (the period page) redirects to
  `/classes/[class]/students?period=[period]` (phase 3 decision 3), and
  the very old `/classes/[period]` goes straight there too.
- The period page's practice list goes away (decision 9).
- Overview: the "Periods" card (join codes and rosters, "these move to the
  Students tab later") is replaced by a short link to Students. Names in
  "Needs your attention" open the student's page.
- The practice pages keep their period rows and each student's log; a
  student's log links to their page.

## Migration 4 (shown to you before it's applied anywhere)

Only additions, so the order is the same as phase 2: **migration first,
then the app**.

1. **`student_accommodations`** (tech doc §1.4): `course_id`,
   `student_id`, `teacher_id`, `time_multiplier` (1.00–3.00 in steps of
   0.25; the screen offers None, 1.5×, 2×), `updated_at`. Keyed by class,
   so it follows a period change. Teachers read their own rows; students
   read none yet. Written only through `set_extra_time(course, student,
   multiplier)`, which checks the student is (or was) in one of the class's
   periods; None deletes the row.
2. **`move_student_period(student, from period, to period)`**: same class,
   the teacher's own, target not archived, student active in the source.
   It works like Remove from the old period plus joining the new one, in
   one step, and writes both to the enrollment history. The old period's
   work stays exactly as Remove keeps it today. Moving back to a period
   they were in before reactivates that enrollment.
3. **`join_class`** (decision 7): a student already active in another
   period of the same class is refused: "You're already in Period 2 of
   this class. Ask your teacher if you need to switch periods." (with
   their actual period).

   **`restore_student`** is refused the same way while the student is
   active in another period of the class (use Change period instead), so
   Restore can't put a student in two periods either.
4. **`student_skill_status`** view (tech doc §1.6): per class, student and
   skill: status and last-10 counts, read-only, from existing rows. It
   feeds the roster column and the student page.
5. Catalog test: two new RPCs, two changed, one new table and view.

## Testing

- **DB tests**: extra time (values, who can set it, student not in the
  class refused); moving (same class only, archived target refused, work
  kept, moving back); joining a second period refused; the skill status
  view (Not started, Developing, Proficient, last 10; another teacher sees
  nothing).
- **Browser tests** (new `08-students.spec.ts`): the tab and chips; Copy
  code and New code; roster columns, search, needs attention text;
  Show removed and Restore; one student (banner, Mark as helped, unit and
  All units, skills table, extra time saves and shows on the roster,
  change period, remove); Previous/Next; Manage periods (add, rename,
  archive, reopen); the old period addresses redirect. The seed gains a
  struggling student and a student with extra time.
- **Unit tests** for the new label helpers (last active, extra time,
  skills count).
- A wording check: no "master", no teacher-facing "assignment", "period"
  for a period.

## Suggested order of work (commits)

1. Migration 4 and its DB tests (shown to you before applying).
2. Students tab (chips, period cards, roster).
3. One student page.
4. Manage periods; My Classes links to it.
5. Old period addresses redirect; Overview and other links updated.
6. Browser tests, wording pass, docs.

## Built

- **Migration 4** (`20261210120000_mastery_lab_students.sql`), applied to
  the local database only. How Change period may record a "joined" event
  for a student: `move_student_period` sets a transaction-local marker
  (`mastery_lab.moving_in = '<period>:<student>'`) just before that one
  insert and clears it right after; the enrollment-event trigger accepts a
  teacher-recorded "joined" only when the marker matches exactly. A DB test
  checks that no other function sets the marker.
- **Pages**: `/classes/[class]/students` (chips, a class code card per
  period, roster with search and Show removed), `/classes/[class]/students/[student]`
  (`?unit=` a unit, `none` or `all`; `?period=` keeps Previous / Next in that
  period), `/classes/[class]/periods` (Manage periods). The old
  `/classes/[class]/periods/[period]` and `/classes/[period]` addresses
  redirect to `students?period=`. My Classes' period rows go to Students;
  "Add a period" there became a Manage periods link.
- **Tests**: 15 new DB tests (`supabase/tests/students.test.mjs`) and the
  catalog; unit tests for the labels and paths; `e2e/08-students.spec.ts`
  (16 tests) and new screenshots (05–05e). The seed adds Lena (needs
  attention), Riley (to move), Casey (removed) and 1.5× extra time for the
  signed-in student.
- **Deploy order**: migration first, then the app (only additions; the live
  app doesn't call the new functions, and the changed `join_class` result
  is handled by the old app as a refusal).

## Not in phase 4

Grades tab (phase 5); student pages (6); labs in units (7); tests and the
per-test extra time override (8); moving a period to another class (later;
Merge on My Classes covers the common case); carrying practice progress
over when a student changes period (roadmap); "missing" and "inactive"
reasons in needs attention (with Grades in phase 5, decision 2).

## Decisions (approved)

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Import from Canvas** (in the wireframe; no roster import exists yet) | a) show it disabled with "Coming soon", like Reports in the sidebar. b) leave it out until Canvas sync is built | **Approved: b.** Hidden until a roster import exists, like Test and Lab in + New. |
| 2 | **Needs-attention reasons** | a) the ones we have now (struggling on a practice, left mid-question, copy attempts, possible extension, consistently fast); "2 missing" and "inactive 6 days" come with Grades in phase 5, which defines missing and late. b) add missing and inactive now | **a.** Missing needs the Grades rules (what counts, late vs. missing); doing it twice risks two meanings. |
| 3 | **Mark as helped** | a) clears all of this student's flags in this class (like Ignore on each); a flag comes back on new evidence. b) one flag at a time | **Approved: a, clarified.** It clears only the flags showing now. A new flag later (for example struggling in a different practice, or new evidence) still appears. |
| 4 | **Extra time before tests exist** | a) store and show it now, with the help text "Tests in this class will use it. Tests come in a later update." b) hide it until tests (phase 8) | **a.** Teachers can enter accommodations at the start of the year; the note keeps it honest. |
| 5 | **Tests and labs in Work** | a) practice only, with one line saying tests and labs will show here once they're in units. b) also list labs from the Labs dashboard now | **a.** Labs aren't tied to a class or unit until phase 7, so they can't be placed in a unit yet. |
| 6 | **Change period** | a) a new one-step move (`move_student_period`) that keeps old work and says progress starts fresh. b) Remove, then the student joins with the new code | **a.** As you asked; b) relies on the student and loses the history link. |
| 7 | **A student in two periods of one class** (allowed today) | a) refuse joining a second period of the same class; anyone already in two shows in both on the roster. b) keep allowing it | **Approved: a.** The message: "You're already in Period 3 of this class. Ask your teacher if you need to switch periods." (with their actual period). |
| 8 | **Removed students on the roster** | a) hidden, with "Show removed (N)" and Restore. b) listed with a Removed label (today) | **a.** Same pattern as Show archived on Units. |
| 9 | **The period page's practice list** (the page goes away) | a) drop it: each practice page has its period rows, and Units shows which periods have each practice. b) add a Practice section per period on Students | **a.** Students is about people; practice already has two homes. |
| 10 | **Manage periods** | a) its own page, `/classes/[class]/periods`. b) a panel that opens on the Students tab | **a.** Archived periods, forms and warnings fit better on a page, and it has an address to link to. |
| 11 | **Previous / Next student** | a) through the roster as you saw it (the period you picked, name order), disabled at the ends. b) through the whole class | **a.** Matches going down a period's list, which is how teachers check in. |
| 12 | **"Class code" or "join code"** (the app says join code; the wireframe says class code) | a) "Class code" on teacher screens now, student screens in phase 6. b) keep "join code" | **a.** It's what students are told to type ("the class code"), and the wireframes use it. |
