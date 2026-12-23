# Units page: teachers coming from Canvas, and students (design)

Status: settled 2026-12-19. Nic approved all 5 decisions in §6 and status
style A (eye icon). Wireframes (7 screens, the first is clickable): https://claude.ai/artifact/XiKmzhtqpGuxRymAg9n55M
Follows `docs/ux-principles.md`. Builds on `resources/resources-design.md`
(Resource items, the full editor, files) and `canvas-import/`.
Subject-neutral; never "master/mastery" on screen.

## What Nic asked for (Dec 19)

- Item names and links bigger and clearer.
- Show / hide (publish / unpublish) right from the Units page, like Canvas.
- Headings and text inside a unit, like Canvas text headers.
- Some teachers never used Canvas modules: they built a table on the
  course home page (date | topic | homework). The move must be easy for
  them too.
- An exceptional experience for teachers AND students.

## What Canvas teachers rely on today (and what we do with it)

| Canvas habit | In STEMwise |
|---|---|
| Module = unit | Unit (already) |
| Cloud icon to publish/unpublish each item and module | An **eye button** on every row and unit to show or hide (§1) |
| "Publish all items" on a module | Unit ⋯ menu: "Show the unit and everything in it" |
| Text header | **Heading** item, with optional dates (§2) |
| Indent levels | Dropped. Headings group things; indents are hard on phones and screen readers |
| Page / File / External URL items | Resource / File / Link items (§2) |
| Student View | **See as a student** button (every class page, `docs/student-view-design.md`) |
| Next / Previous buttons at the bottom of every item | Same, on every student item page (§4) |
| Home-page table instead of modules | **Week by week** view built from dated headings, plus import that turns the table into units (§3, §5) |
| Module requirements and prerequisites (locks) | Not now (see decision 5) |

## 1. Show / hide from the list

**Status style (Nic, Dec 19): option A, the eye icon** (wireframe 7).
Coloured pills were too loud for teachers.
- Each row ends with a small grey icon button: an eye (visible), an eye
  with a line through it (hidden), or a clock (shows on a date). Its
  accessible name and tooltip say the state in words ("Hidden from
  students. Click to show.").
- Visible is the normal state, so it adds no words. Only exceptions get a
  small grey word at the start of the detail line under the title:
  "Hidden from students", "Only Periods 2 and 3", "Shows Mon Jan 12,
  7:00 AM". Hidden rows also fade (grey title and kind tag).
- **Row tick boxes appear only after pressing "Select"** in the toolbar
  (or Space on a focused row). Then the bar offers Show, Hide, Set dates,
  Move to…, and Done.

- The eye button is both the status and the control. It replaces today's separate "Draft" tag and "Not assigned yet" column,
  which mean the same thing to a teacher.
- Clicking the eye of a hidden resource, heading, text, link or file shows it at
  once (toast: "Shown to students · Undo").
- Clicking the eye of hidden graded work (practice, assessment, lab, video
  with questions, hand-in) opens a small panel: "All 3 periods, now"
  (default), "Only some periods…", "On a date…", and Due (filled from
  class defaults, can be blank). One button: "Show to 3 periods". Under the
  hood this is today's "assign to periods"; no second screen.
- Clicking the eye of a visible item hides it again. Students' work and grades are kept;
  the panel says so. Hiding graded work that students already started asks
  first ("12 students have started this. Hide it anyway?").
- If something can't be shown yet (a practice skill with fewer than 10
  questions, an assessment with no questions), the panel says why and links
  straight to the fix.
- **Unit level:** a unit can be Hidden, Visible or "Shows on a date". The
  unit's ⋯ menu also has "Show the unit and everything in it".
- **Bulk:** press Select, tick rows (or shift-click a range), then Show,
  Hide, Set dates or Move to another unit in one go.
- New items start **Hidden**. Copy to next school year: everything Hidden,
  heading dates move with the calendar.
- Hidden items look quieter for the teacher (grey title) but stay fully
  editable.

## 2. Clearer rows, and new kinds of item

- **Rows:** title 17px semibold, the whole title is the link; a word tag
  for the kind (Practice, Lab, Resource…); one detail line (exception word
  first, then skills, length, points); the date in its own column; eye
  button; ⋯ menu. Unit titles 22px for the open unit. The open, current
  unit gets a tinted header with its dates and item count.
- **"+ Add" menu** in three groups: Organize (Heading, Text), Things to
  read or watch (Resource, File, Link, Video), Work students do
  (Practice, Assessment, Lab, Hand-in). A "+" appears between rows on
  hover/focus to insert at that spot.
- **Heading:** typed in place in the list (no new page). Optional start
  and end dates ("Week 1 · Mon Jan 5 – Fri Jan 9"). Dates feed the Week by
  week view and students' "This week".
- **Text:** a short note shown in the list itself ("Bring a calculator
  every day"). Uses the shared rich-text editor at the **Short** level
  (`resources/resources-design.md` §1a: bold, italic, underline,
  sub/superscript, math, links, bulleted lists). Longer content belongs in
  a Resource.
- **Heading** titles stay plain text like other titles (§1a), with the
  "x₂ / x²" helper.
- **Unit overview** (optional text under a unit's title, where Canvas
  module text lands on import) uses the editor at the **Full** level, per
  §1a.
- **Link:** a web address with a title; opens in a new tab; shows the
  site name. (Allowed sites can still be embedded inside a Resource.)
- **File:** one uploaded file shown as its own row; opens in the viewer.
  Uses the Resources storage plan (`resources/` §3).
- Skills stay at the bottom of each unit as a compact strip, with the
  "7 of 10 questions" warning.
- Toolbar: Find in this class, **List | Week by week**, Select, Collapse all,
  period filter, **See as a student**, + New.

## 3. Week by week view (for teachers who used tables)

- A second view of the same unit, not a separate place. Rows come from
  the unit's dated headings (a day or a range of days); each row shows:
  In class (the heading's first text item), Homework and work due (graded
  items), Read, watch, use (resources, files, links, ungraded videos).
- Show/hide, drag and "+ Add a day" work here too. A changed due date or
  title updates everywhere, which a Canvas table never did.
- Units with no dated headings show one row per heading, or one row for
  the unit, so nothing disappears.
- Class settings: "Students see units as: List / Week by week" (default
  List). **The teacher's choice is the only view students get** (Nic,
  Dec 22), unless the class turns on "Let students switch views" (default
  off). The teacher's own Units tab keeps both views.

## 4. Students

- **Up next** strip at the top of the class page: the 3 nearest things,
  each with its due time, status and one button (Start, Keep going, Open
  study guide). Meets the "find what's due tomorrow in 10 seconds" target.
- Same unit structure as the teacher's (headings, text, items), so "See as
  a student" is honest.
- Each row is one big link (whole row tappable), with kind, title, due,
  and a status in words: Not started, 1 of 2 skills, Done, Late, Missing,
  ✓ Opened (resources; never graded).
- Hidden items never appear. Scheduled items show as "Opens Mon Jan 12"
  so students can plan (decision 2).
- "My skills here" strip per unit; past units collapsed with "All 9 done".
- **Next / Previous** at the bottom of every item page, in the unit's
  order, skipping headings and text, and crossing into the next or
  previous unit. A "‹ Unit 4" link at the top returns to the list.
- Phone first: rows stack (title, then "Practice · Due Wed · 1 of 2
  skills"), the Up next card leads.

## 5. Canvas import additions

- Modules' text headers become Headings; indents are dropped; external
  URLs become Link items; module item order is kept.
- **Home-page tables:** if the front page holds a table whose rows link to
  course items, the review step offers "Turn it into units" (recommended),
  "Keep it as a page" (a pinned Resource) or "Both". Each row becomes a
  dated Heading with its text and the linked items under it. Dates like
  "1/5" are read in the export's school year and can be moved to this
  year's calendar. Bold or full-width rows and module names decide which
  unit a row goes in; any row can "Start a new unit here".
- Links to Google Docs and similar are flagged: students must be able to
  open them without Canvas.
- Visibility on import: "Everything starts Hidden" (default) or "Keep what
  was published in Canvas".
- Must work for any teacher's course: tables with other column orders,
  week-level rows, merged cells and several tables per page are all read;
  anything not understood stays as a Resource page and is listed in the
  report.

## 6. Decisions (settled: Nic said yes to all 5, Dec 19)

1. Merge "Draft" and "assigned to periods" into one show/hide control: **yes**.
2. Scheduled items for students: **show "Opens Mon"**.
3. Week by week: **a view any class can switch on**.
4. Import visibility default: **everything Hidden** (with the option to
   keep Canvas's published state).
5. "Finish in order" locks (Canvas prerequisites): **later**, added to
   the roadmap.

## 7. Under the hood (for Claude Code)

- One ordered list per unit holding every kind of entry (today practice,
  labs and tests share an order; skills are separate). Headings, text,
  links and files are new entry kinds; resources and videos join the same
  list. One query loads a unit's whole list.
- Visibility: per entry, per period (`visible_from`, null = hidden); a
  unit-level setting on top. Graded items keep their per-period
  assignment rows; "Visible" writes those rows.
- Students' list is filtered on the server; hidden entries never reach
  the browser.
- Keyboard: every row action is a real button; drag has ↑/↓ and
  "Move to…"; ticking rows works with Space; the status button announces
  its new state.
- Empty states: new unit ("Add a heading, or add work from + Add"),
  student unit with nothing visible ("Nothing here yet").

## 8. Suggested build order

U1 status button + bigger rows + bulk actions · U2 headings and text (needs the shared editor from R1/R1b) ·
U3 link and file items (file needs Resources storage, R batches) ·
U4 student page: Up next, rows, Next / Previous · U5 Week by week ·
U6 import: text headers, links, home-page tables (after K batches).
