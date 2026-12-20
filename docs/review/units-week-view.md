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

- Typecheck: pass. Lint: (see below).
- Unit tests (full, `lib/*.test.ts`): 636 pass, 0 fail (4 new in
  `lib/test/unit-weeks.test.ts`).
- DB tests: `units-week-view.test.mjs` (3 new) + catalog: 15 pass.
  Full DB suite: (see below).
- Browser: spec 77 (new, lane b) in Chromium and WebKit: (see below).
- Full browser suite: **pending (run by the main session)**.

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
