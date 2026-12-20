# Review: `units-week-view` (U5)

**Week by week**: a second view of the same units, for teachers and
students (`docs/units-page-design.md` §3). Branch from `student-unit-page`
(U4), so it goes live after R1–R5, U1–U4.

## What's built

- **Teacher, Units tab: "View: List | Week by week"** beside the Show
  chips. Week by week draws each unit as rows of days:
  - every **heading starts a row**, with its dates under its title
    ("Mon Feb 1");
  - three columns beside it: **In class** (the Text under the heading),
    **Homework and work due** (practice, labs, quizzes and tests, videos
    with questions) and **Read, watch, use** (resources, links, files,
    videos with no questions);
  - what comes before the first heading gets its own row, **"Before the
    first day"**; a unit with no headings is one row, **"The whole
    unit"**, so nothing ever disappears.
  - Same actions as List: the **eye** on each day and item, the **⋯ menu**
    (Change dates on a day, everything else as in List), **Select**
    (tick boxes), **drag** an item onto another day to move it there (it
    goes last in that day), and **"+ Add a day"** (a heading at the end).
  - The view is kept in the address (`?view=week`), so a reload or Back
    keeps it.
- **Class settings › Units: "Students see units as: List / Week by week"**
  (default List). Saves as you click, like the rest of the page.
- **Student class page: "View: List | Week by week"** above the units. A
  student starts in the class setting's view and can switch; the choice is
  kept in the address. Week by week uses the same rows and columns, each
  item a tap-to-open box with one short line (kind, due date, Done /
  Missing / Late, ✓ Opened; "Opens Mon" for work that opens later). At
  phone width the columns stack and each says what it is.
- Students only ever get what's shown to them: the week view is drawn from
  the same filtered lists as the List view (U1–U4), so a hidden day or
  item never reaches the page.

### Database (one migration, adds only)

`20270206120000_mastery_lab_units_week_view.sql`:

- `courses.student_unit_view text not null default 'list'`, checked to be
  `list` or `week`. Every class keeps today's behaviour (List).
- `set_student_unit_view(course, view)`: security definer, `search_path =
  ''`, teacher role required, locks the caller's own class
  (`private.lock_own_course`), refuses anything but List / Week by week.
  Execute revoked from public/anon/service_role, granted to authenticated.
  `courses` has no update grant, so this is the only way to change it.

**The database can go live before the code**: the column defaults to List
and nothing old reads it.

## Decisions (please look)

1. **Typing stays in List.** In Week by week you can show/hide, use ⋯,
   Select, drag and add a day, but you edit a Text's words, a heading's
   title, and link/file details in List (the week view shows them
   read-only, compact). Dates can be changed from a day's ⋯ menu.
2. **Keyboard moves stay in List.** Dragging works in Week by week; moving
   with the keyboard (↑ / ↓ and "Move to…") is in List, one click away.
   (UX principle "works by keyboard": everything in the week view can be
   reached and done by keyboard except the drag, which List covers.)
3. **A dropped item goes last in that day.** Precise order within a day is
   set in List.
4. **The student's choice isn't stored.** It lives in the address; the
   class setting is where they start each time. No new table, no new
   student data.
5. **The view toggle shows even without dated headings.** A unit with no
   headings is one row, so the view is still correct, just less useful.
6. **Empty unit in Week by week** shows the usual "Nothing here yet" (no
   empty grid).
7. **"Read, watch, use"** as the column label (design said "Read/watch/use").

## Checks

Run in this worktree, heavy jobs one at a time through the shared lock.

- Typecheck: pass (also after merging `student-unit-page` at 6d05300).
- Lint (whole repo): pass.
- Build: pass.
- Unit tests (full, `lib/*.test.ts`): 636 pass, 0 fail (4 new in
  `lib/test/unit-weeks.test.ts`).
- DB tests, full suite: **517 pass, 0 fail**. New in
  `units-week-view.test.mjs` (4): List by default and readable by the
  class's students only; the teacher sets Week by week and back, anything
  else refused; a student, an outsider or another teacher refused, and no
  direct updates; with the class set to Week by week, a hidden day and the
  text under it still never reach the student. Catalog updated.
- Browser, spec 77 (new, lane b), Chromium and WebKit:
  - run 1: test 1 passed every step in both browsers (the two views, the
    whole-unit row, columns, eyes, **drag to another day in both
    browsers**, + Add a day) up to the reload, where the view came back as
    List: a refresh after a save dropped `?view=week` from the address.
    Fixed (25a6fa2: `history.replaceState(null, …)`, as Next's docs say,
    so the router takes the new address) and the spec now checks the
    address just before the reload. Test 2 (students) didn't run (serial).
  - run 2 (after the fix): **9 passed, 0 failed** (both tests, Chromium and
    WebKit, with setup).
- Full browser suite (Chromium and WebKit, `npm run test:e2e`): 446
  passed, 2 failed, 18 skipped (the same 18 as every full run), 4 didn't
  run. Both failures were spec 75's test 1 (U4's student class page), in
  both browsers; the 4 that didn't run are the rest of that spec.
  - Cause: the new "View: List | Week by week" switch pushes the first
    unit row partly below the test window. The test clicks a fixed point
    near the row's bottom edge (to check that the whole row is a link),
    and that point was now off-screen. The page was right.
  - Fix (19db14f): scroll the row into view before that click. Same check.
  - Spec 75 rerun with the fix: **11 of 11 pass** in both browsers.

### Noticed, not changed

Students can read the `activities` rows of a shown unit even for hidden
headings and text: ids, kinds and order only, never titles or words
(`activities_select`, U1). Nothing new reaches the page: the week view
takes every title and word from the filtered lists. Worth a look if the
count of hidden items should be private too.

## Hand test

Sign in as a teacher with a class that has a unit with dated headings.

1. Units tab → **Week by week**. Each heading is a row with its dates;
   Text sits under **In class**, practice/tests under **Homework and work
   due**, links and resources under **Read, watch, use**. Does it read
   like a week plan?
2. Open a unit with no headings: one row, **The whole unit**, everything
   in it.
3. Click an eye on a day, then on an item: "Hidden from students"
   appears and goes. Open ⋯ on a day → **Change dates**.
4. Drag an item onto another day: it lands in that day's column.
5. **+ Add a day**: type a name, Enter. A new row at the bottom.
6. Make the window phone-narrow: the columns stack, each labeled; nothing
   runs off the side.
7. Class settings → **Units → Students see units as: Week by week**. The
   check shows ✓ Saved.
8. As a student in that class: the class page starts in **Week by week**;
   hidden days and items aren't there. Switch to **List** and back.
9. Set the class back to **List**; the student starts in List again.
