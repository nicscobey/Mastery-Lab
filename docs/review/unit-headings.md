# Review: `unit-headings` (U2)

Headings and Text in a unit's list, and a unit overview
(`docs/units-page-design.md` §2, §7). Branch from `units-visibility`
(U1), so it goes live after R1–R5 and U1.

## What's built

- **Heading**: a plain title for part of a unit ("Week 1", "Lab days"),
  typed in place in the list (no new page). It saves on Enter, on leaving
  the box, or a second after typing stops, with "✓ Saved". Optional
  **start and end dates** from the row's ⋯ menu ("Add dates" / "Change
  dates"); the list shows them in their own column: "Mon Jan 4 – Fri Jan
  8", "From Mon Jan 4", "Until Fri Jan 8". An end date before the start
  says "The end date is before the start date. Pick a later end date." and
  isn't saved.
- **Text**: a short note shown in the list itself ("Bring a calculator
  every day"), written in the one editor at the **Short** level (bold,
  italic, underline, sub/superscript, math, links, bullets;
  `docs/resources-design.md` §1a). "Edit" opens the editor in place; it
  saves as the teacher types.
- Both are rows of the unit's **one ordered list** (an `activities` row
  each), so they drag, step ↑/↓, "Move to…", Select, and hide/show like
  any item. Each has a word tag (Heading / Text), the **eye**, and a ⋯
  menu (Show/Hide, dates or Edit text, Select, Remove…). Remove asks
  first.
- **They start hidden** (faded, "Hidden from students"), like every new
  item since U1. The eye shows one **at once, to the whole class** (every
  period), with Undo, like a resource; Select → Show and "Show the unit
  and everything in it" include them.
- **"+ Add to unit"** is now in the design's three groups: **Organize**
  (Heading, Text), **Things to read or watch** (Resource, Video), **Work
  students do** (Practice, Assessment, Lab), then New skill and "Move here
  from elsewhere".
- **"+" between rows**: on hover or keyboard focus, a small "+" between
  two rows offers "Heading here" / "Text here", added at that spot.
- **Unit overview**: the unit's ⋯ menu has "Write an overview" (then "Edit
  overview"). It's written under the unit's title in the editor at the
  **Full** level and saves as the teacher types. It's where Canvas module
  text will land on import (U6).
- **Empty unit**: "Nothing here yet. Add a heading, or add work from + Add
  to unit." (design §7).
- **Students** (their class page and "See as a student"): the shown
  headings (with dates) and text sit in the unit in the teacher's order,
  among the work; the overview shows at the top of the unit. A unit with
  only headings or text still shows ("Nothing to do yet"). Hidden ones
  never reach the browser.
- "Search this class" finds Text by its words; the kind filters
  (Practice, Labs, …) leave headings and text out; All shows them.

## Migration

`20270201120000_mastery_lab_unit_headings.sql`. Only adds things:

- `unit_notes` (teacher, kind `heading` | `text`, plain title, Short-level
  `body_html` with its plain `body_text`, `starts_on` / `ends_on` dates,
  `visible` false by default). Checks: a heading has a title (1–200
  letters) and no text; text has no title or dates; the end date isn't
  before the start. RLS on; students can read only through
  `private.can_read_note` (fails closed): shown, in their class, and its
  unit shown (U1's `unit_shown`). No direct writes for anyone.
- `activities` gains kinds `heading` and `text` and a `note_id` column
  (the kind/column check and the "can't change" trigger extended).
- `units.overview_html` / `overview_text` (default ""), read with the unit
  (so a hidden unit's overview never reaches students).
- RPCs, each checking the class is the caller's (`require_role('teacher')`
  plus the owner lock), `search_path = ''`, granted to `authenticated`
  only: `new_unit_note`, `save_unit_note`, `set_unit_note_visible`,
  `remove_unit_note`, `save_unit_overview`.
- `set_resource_links` (R3) now accepts only practice, labs, assessments
  and videos (before: anything but a resource, which would have let a
  resource be linked to a heading or text).

**The database can go live before the code.** Nothing existing changes:
there are no headings, text or overviews until a teacher adds one, and the
old code never reads the new kinds. Nothing touches scores, grades or
attempts.

## Decisions

1. **Headings and text are for the whole class**, with one eye each (no
   per-period showing), like resources. They're not work, so per-period
   dates would add choices without a use.
2. **Heading dates are plain days** (no time, no time zone), shown as
   written ("Mon Jan 4 – Fri Jan 8"). They don't hide or show anything;
   they label the part of the unit (and feed Week by week, U5).
3. **The "+" between rows offers Heading and Text only.** Work still comes
   from "+ Add to unit" (it opens its own page or picker) and can then be
   dragged or stepped into place.
4. **The overview has no file or picture uploads yet.** The Full editor
   is used without R2's stored files there (files in it would need the
   unit as a new kind of file owner); text, headings, tables, math and
   links all work. Pictures can come with U6 if Canvas module text needs
   them.
5. **Text is capped at 20,000 characters** of saved HTML ("Longer writing
   belongs in a resource"); the Short level's own limit is 5,000 plain
   characters.
6. **Remove asks first** (it can't be undone), and doesn't move anything
   else.
7. **Copy to next school year isn't built anywhere yet**, so heading dates
   can't shift with it. When it's built: copy headings, text and the
   overview, hidden, with each heading's dates moved by the same number of
   weeks as the class's start date.
8. Headings and text are left out of the unit's summary counts ("3
   practice · 1 lab…"); they're not items to do.

## Existing tests changed

- `supabase/tests/catalog.test.mjs`: 99 tables (was 98), 96 readable
  (was 95), the five new RPCs and the new read helper listed.
- `lib/test/visibility.test.ts`: "See as a student" now also checks that
  only shown headings/text in shown units come through.
- `lib/student-text.ts`: `unit_notes.body_html` (Short) and
  `units.overview_html` (Full) listed with their editor level.

## Checks

- Typecheck: pass. Lint: pass.
- Unit tests: 625 pass.
- DB tests: new `unit-headings.test.mjs` (8 tests, every student check as
  the student: in the period, another period, another class; hidden unit
  and unit on a date; only the class's teacher writes); with catalog,
  resources and units-visibility: 35 pass. Full DB suite: 503 pass, 0 fail.
- Browser: spec 72 (lane b) in Chromium and WebKit with the specs this
  touches (02 units, 10 student pages, 12 labs in units, 65 resources, 70
  units visibility): 57 passed, 0 failed. The first run of spec 72 failed
  on its own locator (the empty unit's words contain "+ Add to unit"); the
  spec now opens the menu by its summary, as spec 02 does. No existing
  spec needed changing.
- Build: pass.
- Full browser suite (Chromium and WebKit): 428 passed, 2 failed, 18
  skipped, 8 didn't run (after a failure in the same file).
  - Spec 28 (late policy): the Apply button didn't show in time under
    full load. Rerun with 02: passed.
  - Spec 02's "14b. Move to…": it had failed once before in U1's runs too,
    so it counts as twice: a real bug. After a reload, a pick in "Move to…"
    before the page was ready did nothing. ↑, ↓ and Move to… are now off
    until it is ready (U1, 4215345, merged here). A rerun of 02 and 28
    just before that fix: 24 passed, 0 failed. The fix itself is in U1's
    full browser run.

## Hand test

1. Open a class's **Units** tab and pick a unit. Open **+ Add to unit**:
   you should see three groups, **Organize**, **Things to read or
   watch**, **Work students do**. Choose **Heading**, type "Week 1" and
   press Enter. It appears at the end of the unit, faded, "Hidden from
   students". Does it read as a heading, not as work?
2. Click the heading's title and change it to "Week one". You should see
   "✓ Saved" next to it. Reload: still "Week one".
3. On the heading's **⋯**, choose **Add dates**. Put an end date before
   the start: it should say so in plain words and not save. Fix it: the
   dates show in the row's date column ("Mon Jan 4 – Fri Jan 8"). Is that
   clear at a glance?
4. **+ Add to unit → Text**. Type a short note with one word in bold and a
   bulleted list, then **Add text**. Is the toolbar the short one (no
   headings, colors or tables)? Does the note look right in the list?
5. Hover between two rows (or Tab to it): a small **+** appears. Choose
   **Heading here**. It lands at that spot. Is the "+" easy to find
   without getting in the way?
6. On the unit's **⋯**, choose **Write an overview**. Write two lines with
   a heading inside, then **Done**. It shows under the unit's title.
7. Click the eye on the heading and on the text. Then **See as a
   student**: the unit shows the overview at the top, the heading with its
   dates and the note, in your order, among the work.
8. As a student in that class, open the class page. You should see the
   same; the heading you didn't show must not be there.
9. At phone width, check the unit: headings, dates and notes wrap without
   running off the side, and the ⋯ menu and eye are easy to tap.
