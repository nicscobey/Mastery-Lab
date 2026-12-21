# Review: `unit-links-files` (U3)

Link and File items in a unit's list (`docs/units-page-design.md` §2,
§7). Branch from `unit-headings` (U2), so it goes live after R1–R5, U1 and
U2.

## What's built

- **Link**: a web address with a title, added from **+ Add to unit →
  Link** (under "Things to read or watch") and typed in place in the list.
  The list shows the **site's name** ("phet.colorado.edu") on the row's
  detail line; the title opens the page **in a new tab** (↗, and "opens in
  a new tab" for screen readers).
  - A bare address ("phet.colorado.edu/…") gets `https://` in front.
  - Only web addresses are taken: `javascript:`, `data:`, `ftp:` and
    anything else is refused with "Use a web address that starts with
    https://."
  - A **Canvas** address (`*.instructure.com`) is refused: "That's a Canvas
    link, and students don't use Canvas. Add the page or file to STEMwise
    instead."
  - ⋯ → **Edit link** changes the title and address in place.
- **File**: one uploaded file, added from **+ Add to unit → File**. The
  teacher chooses a file; it uploads straight away with R2's checks,
  storage meter and progress ("Uploading gas_lab-sheet.pdf… 40%"), using R5's fix that sets
  the file's type first. Its title starts as the file's name without the
  ending ("gas_lab-sheet.pdf" → "gas lab-sheet"), and can be changed before
  adding. The row shows the kind and size ("PDF · 2.1 MB").
  - ⋯ → **Rename file** changes the title. To use a different file, remove
    the item and add the new file (it says so).
  - The title opens the **file's page** (`/files/<id>`): the title, where
    it sits, **Open in a new tab** and **Download**, and the file itself in
    the browser's viewer: pictures shown, PDFs in a viewer frame, sound and
    video with players, anything else "Download it to open it". The teacher
    sees whether students can open it yet.
- Both are rows of the unit's **one ordered list**, so they drag, step
  ↑/↓, "Move to…", Select, and hide/show like a resource. **They start
  hidden**; the eye shows one at once to the whole class, with Undo.
  **Remove** asks first ("The file stays in your storage until you remove it
  there.").
- **Students** (class page and "See as a student"): shown links and files
  sit in the unit among the work, styled like a resource's row ("Link" /
  "File" tag, title, detail, "Open ↗" / "Open →"). A unit's summary counts
  them as things "to read". Hidden ones never reach the browser.
- The **Resources** filter on the Units list includes links and files
  (they're things to read too). "Search this class" finds a link by its
  address and a file by its file name.

## Migration

`20270202120000_mastery_lab_unit_links_files.sql`. Only adds things:

- `unit_notes` (U2's table) gains kinds `link` and `file`, a `url` column
  (http or https only, checked in the database too) and a `file_id`
  column (R2's `content_files`, `on delete restrict`). The kind check now
  says which fields each kind has.
- `activities` gains kinds `link` and `file` (with `note_id`, as U2).
- A File item is a **use** of its file (`content_file_uses`, item kind
  `note`, kept in step by a trigger). So `can_see_content_item` gains
  `note` → `can_read_note` (U2's fail-closed rule): a student can read the
  file's row and open the stored object only while the item is shown, in a
  shown unit, in their class. And the file can't be forgotten while an
  item uses it ("still used").
- RPCs, each checking the class is the caller's (`require_role('teacher')`
  plus the owner lock), `search_path = ''`, granted to `authenticated`
  only: `new_unit_link`, `new_unit_file` (the file must be the teacher's
  own), `save_unit_link` (a link's title and address, or a file's title).
  U2's `set_unit_note_visible` and `remove_unit_note` work for them too.
  `save_unit_note` now refuses links and files (they have their own).

**The database can go live before the code.** Nothing existing changes:
there are no links or files in units until a teacher adds one, and the old
code never reads the new kinds. Nothing touches scores, grades or attempts.

## Decisions

1. **Links and files live in U2's `unit_notes` table** rather than new
   tables: same eye, same order, same read rule, same Remove. Each kind's
   fields are checked by the database.
2. **The site's name is worked out from the address** (without "www."),
   not typed. Nothing to keep in step.
3. **Canvas addresses are refused** for links (`*.instructure.com`).
   Schools with their own Canvas address can't be caught this way; the
   Canvas import (U6) never makes Canvas links.
4. **Changing a File item's file means removing it and adding the new
   one.** Keeps the file's "in use" record simple; the title can be
   changed any time.
5. **Removing a File item keeps the file in storage** (as removing a
   resource's file card does). It can then be removed from storage.
6. **"Opens in the viewer" is a STEMwise page** with the file in the
   browser's own viewer (and Open in a new tab, Download), so the student
   stays in STEMwise with a way back to the class, and the link to the
   stored file is made for them when they open it (4 hours).
7. **Pictures uploaded as a File item are shrunk** like every other upload
   (R2's rule), so a huge phone photo stays light.
8. **Links and files are for the whole class** (one eye, no per-period
   showing), like resources, headings and text.
9. **The "+" between rows still offers Heading and Text only** (U2's
   decision); links and files come from "+ Add to unit".
10. **Copy to next school year isn't built anywhere yet.** When it is:
    copy links and files hidden (a file item points at the same stored
    file).

## Existing tests changed

- `supabase/tests/catalog.test.mjs`: the three new RPCs listed.
- `lib/test/visibility.test.ts`: "See as a student" also checks that only a
  shown link in a shown unit comes through (a hidden file, and a shown file
  in a hidden unit, don't), with its address.

## Checks

Run Dec 20 in the worktree; `unit-headings` merged in again before the
last runs.

- Typecheck (`next typegen` + `tsc`): pass (after the last merge).
- Lint (`eslint app lib e2e`): pass (after the last merge).
- Build: pass.
- Unit tests: 628 pass, 0 fail.
- DB suite (full): 510 pass, 0 fail. New: `unit-links-files.test.mjs` (7
  tests, run as the student, the other period and an outsider: a hidden
  link or file, its file row and its stored object never reach them; a
  shown one does, and only through the item; only the class's teacher
  writes; the file must be the teacher's own; bad addresses refused by the
  database).
- Browser, both browsers: spec 73 (new) and 72: 13 passed. Specs 02, 10,
  12, 65, 70 (Units board, student pages, labs in units, resources,
  visibility): 53 passed. After the last merge (a small Units board change from U1), these are covered by the full suite below.
- Full browser suite (Chromium and WebKit, with `unit-headings` and U1's
  last change merged in): 442 passed, 0 failed, 0 flaky, 18 skipped.

## Hand test

1. Open a class's **Units** tab, pick a unit and open **+ Add to unit**.
   Under **Things to read or watch** you should see **File** and **Link**.
2. Choose **Link**. Type `javascript:alert(1)` as the address and a title,
   and click **Add link**: it should say "Use a web address that starts
   with https://." Paste a link to a Canvas page: it should say students
   don't use Canvas. Then type `phet.colorado.edu` and press Enter. The row
   appears faded, "Hidden from students · phet.colorado.edu", with a Link
   tag. Is the ↗ clear enough that it opens a new tab?
3. Click the link's title: PhET opens in a new tab, and STEMwise stays
   where it was.
4. Choose **+ Add to unit → File** and pick a PDF from your computer. You
   should see "Uploading… %" and then "PDF · name · size · uploaded", with
   the title filled in from the file's name. Change the title and click
   **Add file**. The row shows "PDF · size".
5. Click the file's title. Does the PDF show well in the page, and do
   **Open in a new tab** and **Download** work? The yellow note should say
   it's hidden from students.
6. Try a picture (a phone photo) and a Word file as File items too. The
   picture should show on its page; the Word file should say to download
   it.
7. Show the link and the file with their eyes. Open **See as a student**:
   both should be in the unit, styled like a resource, with "Open ↗" and
   "Open →". On a phone-width window, do the rows still read well?
8. Hide the file again, and in a student account open the file's page from
   before (or its link): it should say the page could not be found.
9. Use ⋯ → **Remove link**: it asks first, then the link is gone for
   students too.
