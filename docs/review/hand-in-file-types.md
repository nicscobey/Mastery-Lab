# Choose what students can hand in (Nic, Dec 23)

Branch `hand-in-file-types`, on top of `claude/slimmer-sizes`
(`e083112`). How it works and why:
`docs/hand-in-file-types-design.md`.

- **Each hand-in:** Settings, "What students can hand in": Photos, PDF files,
  Word files. At least one stays ticked. On work students can open, the change
  waits for **Save changes**.
- **Class default:** Settings, "Hand-ins". New hand-ins start with it.
- **Students** see only what's taken, and a file of another type says which to
  choose.
- **Word files** become pages the student checks before handing in. You mark the
  pages like photos, and **Download** gives you the file itself.
- **Canvas import:** an assignment keeps the types Canvas took. The review names
  any others.

## Migration

`20270420120000_mastery_lab_hand_in_file_types.sql`: a list of types on classes
and hand-ins (photos and PDF files for everything that exists), the Word file a
page came from, `.docx` in the hand-ins storage, and new versions of the
functions that add pages, copy and import hand-ins. Nothing that exists changes
by going live. **Database first.** Spot check (0):

```sql
select (select count(*) from public.hand_ins where file_types <> '{photo,pdf}')
     + (select count(*) from public.courses where hand_in_file_types <> '{photo,pdf}');
```

Two new packages, both used only in the student's browser and only once a Word
file is added: `docx-preview` and `html-to-image`.

## Decisions to look at

1. **Word files start off.** Turn them on for the class, or for one hand-in.
2. **`.docx` only.** The older `.doc` tells the student how to save it again.
3. **No slides or spreadsheets.** A student can save those as a PDF.
4. **Changing the class default doesn't change hand-ins you already have.**
5. **Turning a type off keeps pages already added;** the student can still hand
   them in.
6. **Canvas assignments that took any file** get all three types.
7. **At most 20 pages,** as before. A longer Word file keeps its first 20, says
   so, and you still get the whole file.
8. **A Word page can look a little different than in Word** (a font the
   student's computer doesn't have, a page break one line off). That's why the
   student checks it, and why the file is kept.

## Checks

Run in the cloud: typecheck, lint, production build, 953 unit tests (new:
`file-types.test.ts`), 751 database tests (new: `hand-in-file-types.test.mjs`),
and 22 browser spec files in Chromium: the new
`56-hand-in-file-types`, and the others that touch
hand-ins, class settings or the Canvas import (167 passed, 0 failed). After moving onto `e083112`: typecheck, 957 unit tests, 63
database tests and 81 browser tests again, for what the two share. One test in
`safe-fetch.test.ts` can't run in that container (no network). Older tests
changed only for new words: 52, `settings.test.ts`, `hand-ins.test.mjs`.

**Found on the Mac, in WebKit, and fixed before going live:** the pages came out at half
size with the top missing, because Safari doesn't scale positioned parts through a picture's
viewBox. They're now scaled with a transform. A file with no page breaks also lost its
header and footer, in every browser; they're now on its first and last page. New in spec
56: a file of 150 lines keeps its header, its footer and its whole last line.

**Live Dec 23, 2026** (`fb08a50`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51450959740) passed (browser 712, 0 failed; database 779; unit 965), and Mac-only 72 passed, 0 failed.

## Hand test

1. In a class's Settings, find **Hand-ins** and tick **Word files**.
2. Make a new hand-in. Its Settings start with all three ticked.
3. Untick **Photos** and **PDF files**, then assign it.
4. As a student, open it: no camera buttons, only **Choose files**.
5. Add a real Word file with a table, a picture and an equation. Do the pages
   look right?
6. Add a PDF: it says what to choose instead.
7. Hand it in. The receipt shows the same pages.
8. As the teacher, grade it: mark a page, then **Download** the Word file.
9. Tick **Photos** again on that open hand-in: the bar says 1 unsaved change.
10. Do steps 4 and 5 in Safari on an iPhone.
