# Review: `units-visibility` (U1)

Show and hide from the Units list, clearer rows, and Select
(`docs/units-page-design.md` §1, §2 "Rows", §7). Branch from
`canvas-pages` (R5), so it goes live after R1–R5.

## What's built

- **The eye** at the end of every row (practice, lab, assessment, video,
  resource): an eye (shown), an eye with a line (hidden) or a clock (shows
  on a date). Its accessible name and tooltip say the state in words, then
  what a click does: "Hidden from students. Click to show.", "Shown to
  only P2 · P3. Click to hide.", "Shows Mon, Jan 12, 7:00 AM. Click to
  hide."
- **Exception words** start the detail line under the title: "Hidden from
  students", "Only P2 · P3", "Shows Jan 12, 2027, 7:00 AM". Visible to
  every period adds no words. Hidden rows fade (grey title, faded kind
  tag) and stay fully editable.
- **Bigger rows**: titles 17px semibold (the whole title is the link); the
  open unit's title 22px; the date in its own column; the eye; a **⋯**
  menu (Show to students… / Hide from students, Show to other periods…,
  Select). The separate **"Draft" tag and the "Not assigned yet" column
  are gone** (decision 1 in the design).
- **Showing graded work** (practice, assessment, lab, a video with
  questions) opens a small panel under the row: "All 3 periods, now"
  (default), "Only some periods…", "On a date…", and Due (optional). One
  button: "Show to 3 periods". Under the hood it's today's assign to
  periods, and a period that had it before gets the same row back with its
  old dates.
- **Can't show yet**: the panel says why and links to the fix: a practice
  with no skills ("Add skills"), a practice skill short of 10 questions
  ("Molar mass has 6 of the 10 questions it needs. Add questions"), an
  assessment with no questions ("Add questions").
- **Resources and videos with no questions** show at once (toast "Shown to
  students · Undo").
- **Hiding** archives the period rows (students' work and grades are
  kept). If students have started, it asks first ("12 students have
  started this. Hide it anyway? Their work and grades are kept."). Toast
  "Hidden from students · Undo"; Undo gives each period back its row.
- **Units**: an eye on each unit's header: shown, hidden, or shows on a
  date. A hidden unit's eye opens "Now / On a date…" and "Show unit". The
  unit's ⋯ menu adds **Show the unit and everything in it** (asks first)
  and Hide / Show unit.
- **Select**: the **Select** button in the toolbar, or Space on a focused
  row, or ⋯ → Select. Tick boxes appear; Shift-click ticks a range. The
  bar: Show, Hide, Set dates, Move to…, Done.
- **See as a student** (toolbar): the class page as a period's students
  see it, period chips to switch, read-only (links and buttons are off;
  nothing is saved). Built from the teacher's own view of the class, so no
  student account is involved.
- **Students** never receive anything in a hidden unit (or one whose date
  hasn't come): the database's read rules leave it out, so it never
  reaches the browser, the calendar feed leaves it out, and starting work
  in it is refused.

## Migration

`20270130120000_mastery_lab_units_visibility.sql` (adds only; undoable by
dropping the two columns, the functions and triggers it adds, and
restoring the two read rules, `can_read_resource`, `my_assignments` and
`calendar_feed` from their earlier migrations):

- `units.hidden` (default false) and `units.shows_at` (default null):
  **existing units stay shown** (today's behavior).
- `private.unit_shown(unit)`: not hidden and its date has come; No unit
  always; a unit that can't be found is not shown (fails closed).
  `private.practice_unit_shown(class, review)`: the same for a practice.
- Read rules: students read a unit, an item (`activities`) and a resource
  only when its unit is shown. `my_tests`, `my_lab_assignments` and
  `my_video_assignments` follow through `activities`; `my_assignments`
  (practice) checks it directly.
- `calendar_feed`: a student's feed leaves out work in units that aren't
  shown.
- Triggers on `practice_attempts`, `assessment_attempts`, `lab_attempts`
  and `video_progress`: a student can't start work in a unit that isn't
  shown, whichever function writes it ("Your teacher hasn't opened this
  yet. Check back later."). The class's teacher is let through.
- `set_unit_visibility(unit, hidden, shows_at)`: the unit's own teacher
  only; a date already past means now.

Items need nothing new: show and hide use the existing per-kind functions
(`create_assignment`, `unarchive_assignment`, `archive_assignment`,
`assign_assessment`, `set_test_period_archived`, `create_lab_assignment`,
`set_lab_assignment_archived`, `assign_video`,
`set_video_assignment_archived`, `set_resource_visible`,
`publish_review`), so every existing rule still applies.

**Stored scores, grades and attempts:** nothing is changed or read
differently. Hiding archives period rows the same way Close / Archive
always has; students' work stays and comes back when shown.

**Can the database go first?** Yes. Units default to shown, so the old app
shows exactly what it shows today; the new read rules only differ for a
hidden unit, which only the new app can make.

## Decisions

1. **Graded practice can't be hidden before its due date** once it's
   assigned (a database rule that keeps grades fair: "a graded assignment
   can be archived only after every effective deadline has passed"). The
   eye says so in plain words. I didn't loosen that rule (see Waiting for
   you).
2. **Due starts blank.** Class defaults have no due time, so the panel's
   Due is empty. With no Due, practice is ungraded ("formative") and a lab
   ungraded; with a Due, both are graded. Assessments are always graded.
   The panel says "With no Due, practice isn't graded."
3. **New units start shown**; their items start hidden. A hidden unit
   would hide everything in it, which surprised me more than it helped.
4. **"Only some periods"** means: hiding hides from every period; ⋯ →
   "Show to other periods…" adds the rest. Changing one period's dates is
   on the item's own page, as before.
5. **Set dates** (Select) applies to the hidden items ticked: it opens the
   panel on "On a date…". Items already shown keep their dates, and the
   panel says so; their dates are changed on their own pages (each kind
   has its own date rules).
6. **Show the unit and everything in it** shows every item to every live
   period now; work never shown gets no Due. Items that can't be shown are
   named in the message, the rest are shown.
7. **↑ / ↓ and Move to… stay on the row** (the keyboard way to move), next
   to the eye and ⋯, so existing habits and tests keep working.
8. **See as a student** is read-only by making the student part `inert`
   (no clicks, no focus), and builds the page from the teacher's data with
   the students' own rules (unit shown, row open, assessments a week
   ahead), with everything "Not started".
9. **Copy to next school year** isn't built yet (noted in R2's review too),
   so there's nothing to reset; when it is, it must start everything
   hidden.
10. **Select's Move to…** moves each ticked item to the end of the chosen
    unit, in the order they were ticked.

## Existing browser tests changed

Each asserted the removed "Draft" tag or "Not assigned yet" column on the
Units board; each now reads the eye's words:

- `e2e/02-units.spec.ts` (17–18. rows): "Not assigned yet" and "Draft" →
  "Hidden from students" and the eye button "Hidden from students. Click
  to show."
- `e2e/12-labs-in-units.spec.ts`: a newly added lab, "Not assigned yet" →
  "Hidden from students".
- `e2e/15-test-builder.spec.ts` (Units tab row): "Not assigned yet" →
  "Hidden from students".
- `e2e/45-course-import.both.spec.ts`: 3 "Draft" tags in the imported
  unit → 4 hidden eyes. The imported page (a resource) now counts too:
  everything imported starts hidden.

## Waiting for you

- **Hiding graded practice before its due date.** Today a database rule
  refuses it (so a grade can't vanish while students are earning it). For
  practice nobody has started, it could be allowed safely. Say if you want
  that; for now the eye explains and nothing changes.

## Checks

- **Typecheck:** passes.
- **Lint:** 2 errors, 2 warnings, all in `app/ui/course-import-files.tsx`
  and `app/ui/course-import-pictures.tsx` (setState in an effect), from R5
  (`canvas-pages`, commit 1f8c074). U1 doesn't touch those files; they
  need fixing on `canvas-pages`. Every U1 file lints clean.
- **Build:** passes. (This worktree has no `.env.local`, so the build ran
  with placeholder local Supabase values. The browser runs below build
  too.)
- **Unit tests:** 623 tests, 622 pass. The 1 failure is from before U1:
  `lib/test/student-text.test.ts` says `course_syllabi.body_html` (R4) is
  missing from `lib/student-text.ts`. Needs fixing on `syllabus` /
  `canvas-pages`. New: `lib/test/visibility.test.ts` (5 tests).
- **DB suite:** 495 tests, 493 pass. The 2 failures were both in
  `question-pictures.test.mjs` (the order two pictures came back in) and
  happened once, under load. That file passed twice on its own. New:
  `units-visibility.test.mjs` (10 tests, run as the student in the period,
  a student in another period, and one in another class), plus the two
  new functions in `catalog.test.mjs`.
- **Browser (targeted):** spec 70 passes in Chromium and WebKit. 02, 12,
  15–22 and 45 pass. In one run, 02's "14b. Move to…" failed once: the
  select's change landed before the page finished loading, so it sent an
  empty unit. It passed on the rerun, in the same order. 65 (tests 1 and 2)
  and 66 (test 1) fail exactly as they did in R3's and R4's full runs
  before U1: 65 reads the student's "Read →" link inside the closed "Other
  assignments" group. Those are left for the R branches.
- **Full browser suite:** pending (run by the main session).

## Hand test

On a class with a few units and two or more periods, signed in as the
teacher, with a student account in one period in another browser.

1. Open **Units**. Rows have bigger titles; each ends with a grey eye and
   ⋯. There's no "Draft" tag and no "Not assigned yet" column. A draft or
   unassigned item reads **Hidden from students** in grey, its title and
   tag faded. Hover an eye: the tooltip says the state and what a click
   does. Does it read clearly?
2. Click the eye on a hidden **resource**. It shows at once; a dark toast
   says "Shown to students · Undo". Press **Undo**: hidden again.
3. Click the eye on a hidden **practice**. The panel opens under it: "All N
   periods, now", "Only some periods…", "On a date…", Due. Choose **On a
   date…**, pick tomorrow 7:00 AM, press **Show to N periods**. The row
   now has a clock and "Shows …" in grey. Does the panel feel small and
   clear?
4. On a practice whose skill has fewer than 10 questions (or a new
   assessment with no questions), click the eye: the panel says why it
   can't be shown and links to the fix. Follow the link.
5. Hide something students have started: it asks "N students have started
   this. Hide it anyway?" Cancel leaves it shown.
6. Click a **unit's** eye: its title greys and reads "Hidden from
   students". In the student browser, reload the class: that unit and
   everything in it are gone. Click the eye again → **Show unit**: it's
   back.
7. Press **Select**, tick two rows (Shift-click a third for a range),
   press **Hide**, then **Done**. Then Tab to a row and press Space: Select
   starts with that row ticked. Is the bar easy to find at the top while
   scrolling?
8. **See as a student**: the yellow banner names the period; switch
   periods with the chips. It matches what the student browser shows, and
   nothing can be clicked.
9. Narrow the window to phone width: each row stacks (tag, title, eye
   and ⋯ on top; due and arrows below), and the panel still fits.
