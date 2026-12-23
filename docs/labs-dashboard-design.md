# Labs dashboard: design

**Retired (Dec 22, 2026):** there is no Labs page. Teachers add labs from a
class, and students do only the labs they're assigned, with no free play
(`docs/review/units-drag-labs.md`). What follows is the earlier design.

Status: **phase 1 and the parts of phase 2 that saved attempts allow are
built** (2026-12-05; see "Built (2026-12-05)" at the end). Phases 3–4 aren't.
Mockups: https://claude.ai/artifact/BtExPR4E9EKNMqrKKNqPZF (4 screens).

## Goal

One **Labs** page (`/labs`) where students and teachers find, open and keep
track of labs. Same URL for both roles; the page shows a different layout
for each, like the existing Dashboard (`StudentHome` / `TeacherDashboard`).

## Design principles

- **The next action comes first.** A student who opens Labs most often
  wants to get back into a lab, so "Continue" sits at the top. A teacher most
  often wants to know who's stuck, so "Needs attention" sits at the top.
- **The catalog is second.** Today there is one lab. The layout has to work
  for 1 lab and for 20, so the catalog is a filterable grid under the
  personal sections, not the whole page.
- **Look like the rest of STEMwise.** Reuse `Card`, `StatCard`,
  `ProgressBar`, the sidebar, brand-* and accent-* colors and Geist type. No new
  visual style.
- **Before full screen, show a lab page.** The lab opens full screen, so a
  student never lands in it from a single click on a card. The lab
  page sets expectations (time, mode, device) and has the Enter button.
- **Works at 1280×800, keyboard-usable**, like the lab itself. Real
  `<a>`/`<button>` elements, visible focus, filter chips with `aria-pressed`.

## Navigation

- Add **Labs** to `navItems` in `app/ui/nav-link.tsx` for **everyone**
  (not `teacherOnly`), after My Classes. Teachers: Dashboard, My Classes,
  Reviews, **Labs**, Question Bank, Reports. Students: Dashboard, My
  Classes, **Labs**. Needs a new `LabsIcon` (a flask) in `app/ui/icons.tsx`.

## Student: Labs home (`/labs`)

From top to bottom:

1. **Header**: "Labs", one line of copy, search box (filters the catalog
   as you type; matches lab name, unit and keywords).
2. **Continue card**: only if the student has an in-progress attempt. Shows the lab picture, lab name, mode,
   where they are ("Trial 2 of 3"), due date, a step progress bar, and
   **Resume lab** (primary) + **Lab details**. If several are in progress,
   show the one opened most recently.
3. **Assigned to you**: lab assignments for this student's classes,
   soonest due first. Each row: lab, class, due date and time, Graded or
   Practice badge, status, and an action (Start / Resume / View report).
   Rows go to the lab page. Hidden when there are none.
4. **All labs**: unit filter chips (All, Acids & bases, Solutions, Gases,
   Energy, …; built from the labs that exist) and a card grid
   (`repeat(auto-fill, minmax(280px, 1fr))`). Card: picture, unit tag,
   name, one-sentence description, "About 40 min · Guided + free play", and
   the student's own status (Assigned · In progress / Best score 86% /
   nothing). **Coming soon** labs show greyed out with no link (see open
   question 3).

Empty state (no labs assigned, nothing in progress): skip sections 2–3;
the catalog moves up.

## Student: Lab page (`/labs/[labId]`)

Two columns (stack below ~700 px):

- **Left, about the lab**: picture with Salty, unit tag, name, a short
  story-style intro ("a bottle of HCl lost its label…"), time and number of
  trials, and **What you'll do** (5 numbered steps).
- **Right, start panel**:
  - Assignment line, if assigned: class, due date, Graded or Practice.
  - **Mode choice** as two large radio cards: **Guided** (marked "Counts
    for your grade" when the assignment is graded) and **Free play**
    ("Practice, not graded").
  - Primary button: **Enter the lab**, or **Resume attempt N · Trial 2 of 3**
    when there is one in progress, with "Start a new attempt instead"
    as a small link under it.
  - **Before you start** box: laptop or desktop with Chrome, Safari or Edge;
    opens full screen, Esc to leave; progress saves when you leave.
    On a screen narrower than 1024 px, show a warning instead of the button.
- **Your attempts**: list of this student's attempts, newest first
  (mode, date, In progress / score) with **View report** for finished ones.

**Built differently:** the lab page is `/labs/titration`, and the lab
itself moved to `/labs/titration/lab?mode=guided|free` (the old
`/labs/titration/prototype` redirects there).

## Teacher: Labs home (`/labs`)

1. **Header**: "Labs", one line of copy, search (labs or standards), and
   **+ Assign a lab** (primary).
2. **Class filter chips**: All classes, then each of the teacher's
   classes. They filter everything below.
3. **Needs attention**, three stat tiles (`StatCard`):
   - **In the lab right now**: count of students with an attempt active in
     the last ~2 minutes.
   - **Might need help** (amber tile): students stuck on one step 10+
     minutes, or with several rejected readings. Clicking it opens the
     results page sorted "Needs help first".
   - **Due this week**: count of lab assignments, and the next due date.
4. **Active lab assignments**: table (scrolls sideways on narrow screens).
   Columns: Lab · class (with mode and Graded/Practice), Due, Progress (one
   stacked bar: done green, in progress light blue, not started grey,
   with the counts written under it and "N need help" in amber), Average
   score, **View results →**. Whole row is a link. "Past assignments" link
   in the header.
5. **Lab library**: unit chips and card grid like the student catalog,
   but each card shows standards/level tags, a teacher-facing description
   (what's randomized, how it's scored), "Assigned to Period 3, Period 5",
   and two buttons: **Preview** (opens the lab as a student, attempt not
   recorded, banner "Preview, not saved") and **Assign**.

**Assign** (dialog, no mockup yet): lab (preset if opened from a card),
class(es), mode (Guided / Free play / Student chooses), Graded or Practice,
open date, due date and time, attempts allowed (1 / 2 / unlimited, best
counts). Match the existing review assignment form (`assignment-forms.tsx`)
where it makes sense.

## Teacher: Assignment results (`/labs/assignments/[id]`)

1. Breadcrumb, title "Lab · Class", details line with **Edit assignment**,
   buttons **Preview as student** and **Send grades to Canvas** (disabled,
   tooltip "Coming with Canvas sync", until that exists).
2. **Summary strip**: Done (x of N), In progress, Not started, Average
   score, Typical time (median).
3. **Students** table (spans 2/3): Student, Status (In the lab / Paused /
   Done / Not started), Score, Time, Flags, action (Watch / Report /
   Remind). Sort toggle: **Needs help first** (default) or A–Z. Flagged rows
   have a light amber background, and the flag text says exactly what
   happened ("Stuck on 'fill the burette' for 12 min", "5 burette readings
   rejected").
4. **Common mistakes** panel (1/3): counts of the most frequent problems
   across the class, from attempt event logs (for example
   `reading_rejected` reasons, endpoint overshoots, indicator before
   sample, no swirling near the endpoint), with a small bar each. Link
   "See score by step →" (later).
5. **Report** opens one student's attempt record: answers, readings,
   score breakdown, and the event log as a timeline.

## Data this needs

The page can ship in phases, because the lab doesn't save attempts to the
database yet (`docs/titration-lab.md`: "v1 does NOT save to the database").

| Phase | Works without DB changes? | What |
|---|---|---|
| 1 | Yes | Labs nav item; catalog and lab pages from a **lab registry in code** (`lib/labs/registry.ts`: id, name, unit, description, minutes, modes, route, picture, status `available`/`coming_soon`, standards). Enter the lab. Teacher Preview. |
| 2 | No: new tables | Save attempt records (header, event log, data, answers, score) to Supabase. Unlocks Continue, Your attempts, View report. |
| 3 | No: new tables | Lab assignments (class, lab, mode, graded, dates, attempts allowed). Unlocks Assigned to you, Active lab assignments, Assign dialog, results page. |
| 4 | Uses phase 2–3 data | "In the lab now", "Might need help" flags, Common mistakes. Then Canvas grade passback. |

**Ask before any database or migration change** (same rule as the
titration lab). For phase 3, decide whether lab assignments reuse the
existing `assignments` table (built around reviews and objectives) or get
their own `lab_assignments` table.

## Open questions

1. **Can students open any lab, or only labs their teacher turned on?**
   **Decided 2026-12-05: students can open every available lab** (no
   per-class switch yet).
2. **Must students finish Guided before Free play unlocks?** **Decided
   2026-12-05: no unlock;** students choose Guided or Free play freely.
3. **Show Coming soon labs to students?** **Decided 2026-12-05: teachers
   only.** Students never see them (their lab pages are a 404 for students).
4. **Which attempt counts for the grade**: best, latest, or first?
5. **"Watch"** on the results page: a live read-only view of a student's
   bench, or just their live event log? (Live log is much simpler.)

## Built (2026-12-05)

- **Phase 1:** Labs in the nav for everyone (flask icon); the lab registry
  `lib/labs/registry.ts` (the titration lab plus two coming-soon entries,
  Boyle's law and heat of neutralization); `/labs` for both roles; the lab
  page `/labs/[labId]`. Cards use a gradient and an emoji until labs have
  pictures.
- **Phase 2 parts:** the student Continue card (most recently saved attempt
  in progress), the card statuses (In progress, Best score), **Your
  attempts** on the lab page, and **View report**
  (`/labs/[labId]/attempts/[attemptId]`, through `getLabAttempt`, which also
  stores a score that wasn't stored at hand-in). Read directly from
  `lab_attempts` and `lab_attempt_scores` under their SELECT policies; no
  database change.
- **Lab page start panel:** attempts in progress are per mode, so the main
  button follows the selected mode: **Resume attempt N · Trial 2 of 3** if
  that mode has one in progress (with "Start a new attempt instead", which
  passes `&new=1`; the lab abandons the old attempt only when the student
  enters), otherwise **Enter the lab**. Below 1024 px a warning replaces
  the button.
- **Teachers:** the lab library with **Preview** (`?preview=1`, never saved)
  and a simple **Recent student attempts** list (student, class, lab, mode,
  status, score, View report), newest first, from the attempts teachers can
  already read. Phase 3 replaces it with the assignments table. Hidden until
  phase 3: Assign, class chips, Needs attention, Active lab assignments.
- **Not built:** everything that needs lab assignments (phase 3) or the
  live flags (phase 4).

