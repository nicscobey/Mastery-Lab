# Review: `canvas-units-import` (U6)

Canvas import additions for the Units page (`docs/units-page-design.md`
§5). Branch from `canvas-passages` (K6, not live yet), with
`units-hiding-rules` (U5, not live yet) merged in too. Its database
change goes live after K6's and U5's.

## Look at first

- **Units made by an import now start hidden.** Before U6 an imported
  unit showed to students straight away (only its practices, assessments
  and resources were hidden). Now the unit itself is hidden too, unless
  the teacher picks "Keep what was published in Canvas" and the module
  was published there. Units that were already in the class are never
  touched.
- **"Keep what was published in Canvas" doesn't show practice or
  assessments.** Showing those would put them in front of students before
  the teacher has set them up (the import never assigns anything), so they
  stay hidden and the report lists them: "N practice or assessments were
  published in Canvas". Pages, headings, text and links do follow Canvas.
- **Your course has no home-page table.** Its front page is links only,
  so the table choice doesn't appear for it. The table reader is tested
  on made-up pages (below).

## What's built

- **Module headers become Headings, external URLs become Links,** in the
  module's order, with indents dropped. They arrive as unit notes (U2/U3)
  and the review lists them in each unit under "Headings and links".
  - A link into Canvas (the course's own address, instructure.com,
    canvaslms.com, or a Canvas marker in the file) is never brought over.
    The review counts them on the unit: "N links into Canvas stay behind".
  - A link to Google Docs, Drive, Forms, Sites, Classroom, OneDrive,
    SharePoint, Dropbox or Box is flagged on its row and in the report:
    "Students must be able to open it without Canvas: check its sharing."
  - A module with only headers in it isn't ticked (it would be an empty
    unit). One with a link in it is.
- **Order kept.** When the import finishes, each unit it filled is put in
  Canvas's order. What was already in a unit stays first, in its own
  order.
- **Home-page tables.** When the front page has a table whose rows link
  to pages, assessments or quizzes in the course, the review shows "Your
  home page is a table" with three choices:
  - **Turn it into units (recommended):** each row becomes a Heading
    (its label and dates, for example "Week 1 · Dough", from Mon Jan 5 to
    Fri Jan 9), a Text note with the row's own words, then the row's
    linked items and web links, in the row's order.
  - **Keep it as a page:** the front page comes over as a pinned
    resource, as before, and the modules decide the units.
  - **Both:** units from the table, and the page too. This is picked for
    you when the page has more on it than the table (words outside it,
    another table without course links), so nothing is lost.
  - "See the rows" lists every row. Rows that start a unit have a name
    box; any other row has "Start a new unit here".
  - Which rows start a unit: the first row; a bold or full-width row with
    no date (its words name the unit); otherwise a row whose items are in
    a different Canvas module (the module's name names the unit).
- **The table reader works for any layout.** Tested with: date first or
  title first, header row or none, week rows ("Week of 1/5"), merged cells
  (colspan/rowspan: a merged date carries down), several tables on one
  page, a table with no course links (left as it is, and said so), a
  front page that only links to modules (no table choice; the page stays
  unticked as before), and tables inside tables. Rows it can't read are
  counted in the review and report: "N rows of the table couldn't be
  read, so they're only on the page", and the page is then kept too.
- **Dates.** Read as 1/5, 1/5/26, Jan 5, 5 January, 2026-01-05, ranges
  (1/5-1/9, Jan 5 – 9, Jan 5 to Jan 9) and "Week of 1/5" (Monday to
  Friday). A date without a year is read in the course's school year
  (August to July). The school year comes from the course's own dates
  (start, module unlocks, due dates); if it has none, from years written
  in the table; else this school year. When that's an earlier year, the
  review offers "Move the dates to this school year" (ticked), showing an
  example: "Mon, Jan 5 becomes Mon, Jan 4". Dates move by whole weeks, so
  a Monday stays a Monday.
- **Who sees it.** A new "Who sees it" card: "Everything starts hidden
  (recommended)" or "Keep what was published in Canvas". Saved with the
  other choices.

## Migration: `20270209120000_mastery_lab_canvas_units_import.sql`

- `course_import_items`: kind and result kind may be `note`; new columns
  `place` (order in the module), `table_place` (order in the table) and
  `published` (Canvas's state). All nullable; old rows untouched.
- `course_imports`: `keep_published` (default false) and
  `date_shift_days` (default 0, between −3660 and 3660). Defaults are
  today's behavior apart from the hidden units (above).
- `canvas_links` kinds may be `note`, so a re-import doesn't add a link or
  heading twice ("Already here").
- `stage_course_import` (redefined) stores the three new item fields and
  the suggested date shift. It accepts the old payload unchanged.
- `save_course_import_options` (new): the teacher of the import, while it
  is in review only; refuses others (42501), a started import (55000) and
  a shift out of range (22023).
- `import_course_note` (new): makes one heading, text or link, under the
  same job lease as the other import steps. It refuses an item that isn't
  a note of this import, a link that isn't http(s) or that points into
  Canvas (checked again here, not only in the browser), and skips a note
  whose unit wasn't imported.
- `finish_course_import` (redefined) now calls
  `private.arrange_course_import` first: Canvas order in each unit,
  imported units hidden (or as published), and published pages shown when
  the teacher chose that.
- All functions are security definer with `search_path = ''`; execute is
  revoked from public and anon, given to authenticated for the two new
  public ones.
- **Can the database go live before the code?** Yes, after K6's and U5's
  migrations. Old code never calls the new functions and stages with the
  old payload, which still works. The one change old code would see:
  units made by a new import arrive hidden.

## Decisions

- Default layout is "Turn it into units", except "Both" when the page
  holds more than the table can carry (words outside it, a table without
  course links, rows that couldn't be read).
- Practice and assessments stay hidden even with "Keep what was published
  in Canvas" (see Look at first).
- A row's text note is titled with its first words (up to 80 characters),
  since every unit note needs a title.
- A link's words are taken out of the row's text when the link becomes an
  item, so the text doesn't repeat it. Words of a link into Canvas stay in
  the text; the link itself doesn't.
- Links to files in the export stay on the kept page; they don't become
  unit links (files come over as R5 already does).
- "Week of 1/5" means Monday to Friday of that week.
- Dates move by whole weeks (364 days for one year), so weekdays match.
- Each unit made from the table is named from its bold row, else its
  table's caption or the words just above the table, else its module, else
  "Unit 1", "Unit 2"…
- A heading's date stays as Canvas wrote it if it can't be read; the row
  still comes over.
- The review only offers moving dates when the course's year is earlier
  than this school year.

## Waiting for you

Nothing.

## Checks

- Typecheck: pass. Lint: pass.
- Unit tests: 684 pass, 0 fail (17 new in
  `lib/canvas-course/test/units-import.test.ts`).
- DB suite (full): 547 pass, 0 fail (4 new in
  `supabase/tests/canvas-units-import.test.mjs`: as teacher, student and
  outsider).
- Build: pass.
- Browser specs: every import spec in lane c together (45, 59, 61, 64,
  67, 74, 78 and the new 79): 41 passed, 0 failed, 0 flaky.
  - 45 changed for the new behavior: the Bread unit now has 6 hidden eyes
    (the unit itself and its module's "Read first" heading, besides the
    4 before).
  - 79 imports as the main test teacher, not `oneTeacher`. Every other
    import spec uses `oneTeacher`, and with 79 too they went past the
    30-imports-a-day limit, so 67 failed in WebKit on that limit.
- Full browser suite (Chromium and WebKit): 458 passed, 2 failed, 0 flaky,
  18 skipped (the usual ones), in 2,134 s. Both failures were in Chromium
  lane b and have nothing to do with units: spec 18 (a student row showed
  "Away: left full screen" for a moment instead of "Working") and spec 21
  (a result row still "In progress" when "Submitted" was expected). Both
  have failed the same way under load before.
  - Rerun once: specs 18 and 21 (the whole lane b set, 33 tests), 33
    passed, 0 failed. A one-off.

## Your real course (counts only)

- 38 modules; school year 2026 (from module unlock dates), so no date
  move is offered.
- 80 module text headers → 80 headings.
- 8 external links → 8 links; 5 flagged (Google Docs and similar);
  0 links into Canvas dropped.
- Front page tables found: 0 (the front page is links only), so 0 rows
  read and 0 rows not understood. One other page in the course has a
  table (6 rows, all read); only the front page's tables are offered as
  units.
- Indents: 2 indented items, both dropped.

## Hand test

1. Import your course into a new class. In the review, open a unit: under
   "Headings and links" you see its module's headers and links. A Google
   Docs link has a note about sharing. Does that read clearly?
2. Find the "Who sees it" card. Leave "Everything starts hidden". The
   short line at the top says students see nothing until you show it.
3. Import. In the report, "Needs your attention" lists the links to
   Google Docs or similar. Do the words make sense?
4. Go to Units. Each new unit is hidden, and inside it the headings,
   pages, quizzes and links are in the same order as in your Canvas
   module. Does it look like your module?
5. Import your course again into another new class, this time with
   "Keep what was published in Canvas". Units, pages and headings that
   were published in Canvas show; practice and assessments are hidden, and
   the report says how many were published in Canvas.
6. To see the table choice, make a small test course in Canvas whose
   home page is a table (a date, a title and a link to a page in each
   row), export it and import it. Check "Your home page is a table": the
   three choices, "See the rows", and the date example. Is it clear which
   to pick?
7. Pick "Turn it into units", tick "Start a new unit here" on a later
   row and name it. Import. On Units, each row is a dated heading with its
   page under it, and the new unit starts where you chose.
8. Check the review and the Units page at phone width.
