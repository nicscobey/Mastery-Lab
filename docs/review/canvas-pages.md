# Review: `canvas-pages` (R5)

Canvas pages, assignments, the syllabus and files come over in the course
import (`docs/resources-design.md` §6). Branch from `syllabus` (R4), so it
goes live after R1, R1b, R2, R3 and R4.

## What's built

- **Review step** (Units → + New → Import a Canvas course):
  - Each module's **pages and assignments** show in its unit, ticked, as
    "Pages and assignments". Pages in no module start unticked under "Not
    in a module", each with **Put in unit**.
  - A **For the whole class** box: the Canvas **front page** (pinned to
    the top of the class page; unticked if it's only links to the
    modules), the **syllabus** (goes in the Syllabus tab) and **Class
    files** (files nothing uses).
  - **Files for pages: N of M ready (size in all)**: while the teacher
    looks, the browser takes the files the ticked pages use out of the
    export and stores them as the teacher's own files (R2): resumable over
    6 MB, Retry if one doesn't upload, and "Choose the same Canvas file"
    after a reload. Import waits for them ("Getting files ready…").
  - **Leave out files nothing uses**, with how many and their size.
- **Import**: every page is a **draft resource** in its unit; an
  assignment a resource holding its instructions; the syllabus a draft in
  the Syllabus tab. In each page:
  - pictures and files become the stored copies (pictures with their
    description and a size; files as cards);
  - links to other pages, assignments and quizzes that came over become
    STEMwise item links (they open the right thing for teacher and
    student);
  - links into Canvas, or to things that didn't come over, keep only their
    words;
  - Canvas equation pictures and MathML become editable math;
  - iframes become an allowed embed, a link, or a **Video needed** box
    (Canvas's own player);
  - everything goes through the editor's own cleaning: no scripts, styles
    or handlers.
- **Report**: a Resources count; each page listed with what happened
  ("2 links into Canvas were taken out. The words stay."); assignments
  students handed things in for are grouped under "Before you assign".
- **Importing again** makes no copies and leaves pages and the syllabus as
  the teacher left them. A page the teacher removed comes back.

## Migration

`20270127120000_mastery_lab_canvas_pages.sql` (adds only; undoable by
dropping what it adds and restoring the three check constraints and
`finish_course_import`):

- Import items can be pages (`kind = 'page'`); they make a `resource` or
  the `syllabus`. `canvas_links` remembers both.
- `course_imports.files`: the files uploaded during review (path → the
  teacher's stored file, or why not).
- `save_course_import_files`: during review only, only the import's own
  teacher, only their own stored files.
- `import_course_page`: makes the page empty (a draft resource in its
  unit, pinned for the front page and class files; or the syllabus).
- `fill_course_page`: puts in its text once every page has an address;
  once only; notes checked.
- `finish_course_import`: also waits for every page's text.

**The database can go live before the code**: old imports have no page
items, and the old code never calls the new functions.

## Decisions

1. **Class files start unticked.** The design says ticked. In the real
   course there are 473 files nothing links to (128 MB) against 15 that
   pages use (10 MB), so ticking them would upload 13 times as much by
   default. Files attached to a module still come, ticked, in that unit's
   "Files" resource.
2. **The upload text has the files' count and total size**, not size done
   and time left. Pictures already work this way, and the counts are what
   the teacher waits on.
3. **Files are shown as a count and size, not listed by Canvas folder.**
   The Files resource lists them after import.
4. **Assignments say "set up the hand-in"** rather than becoming photo
   hand-in items: hand-in items are per-period assignments with due dates,
   which an import doesn't make.
5. **Media recordings become file cards**, not STEMwise videos: stored
   videos are R6, which is waiting on the video hosting decision. The
   Studio drop zone waits for R6 too.
6. **Links to the course's own pages that don't exist in STEMwise**
   (Modules, Grades, the Canvas syllabus page) keep their words only, with
   a report line.
7. **Re-importing doesn't update a page that changed in Canvas.** It's
   left as the teacher left it (they may have edited it). Removing it and
   importing again brings the new one.
8. **Pages and assignments are listed in the review, not in "What stays in
   Canvas"** once they can come over. Discussions and announcements are
   still listed there; copying their text is not built.
9. **The browser now uploads the pages' text** (wiki pages, assignment
   instructions, the syllabus: a few hundred KB) and a list of the
   export's file sizes, still never the files themselves.
10. **A front page with four words or fewer outside its links to modules**
    counts as "only links" and starts unticked.

## Real course (local only, never committed)

The teacher's export, planned and converted on this computer:

- 172 page items: 63 pages and 72 assignments ticked; 22 pages and 11
  assignments in no module, unticked; the front page; the syllabus; 2
  Files resources.
- Files: 15 used by pages (10 MB); 473 used by nothing (128 MB, unticked).
- Converting every page: 20 links into Canvas taken out, 2 videos needed,
  2 files not in the export. No page keeps a link into Canvas (one keeps a
  Canvas Commons address typed as plain text, which is the teacher's
  words).

## Checks

- Typecheck, lint: pass. Lint first found two effects that set state (the
  files' and pictures' steps picking up the held export); they now read it
  while drawing.
- Build: pass.
- Unit tests: 618 pass.
- DB suite: 485 pass.
- Full browser suite (Chromium and WebKit): 420 passed, 4 failed, 18
  skipped. The 4 were specs 45 and 67, in both browsers:
  - **67 found a real bug:** files taken out of the export have no type,
    so storage refused the PDFs and the picture step refused the PNG. Every
    page file "couldn't be used". The upload now gives a file the type its
    name says before anything else (`app/ui/use-file-uploads.ts`).
  - 45 counted 3 drafts in Bread; the Bread notes page now comes over too
    (4).
  - Rerun of 45, 64 (files in rich text, same upload code) and 67: 29
    passed, 0 failed.
- The upload fix came after the full run. It is in U1's full browser run
  (`units-visibility`, which contains this branch).

## Hand test

Use your own Canvas export (the .imscc file) and a new, empty class.

1. In the new class, **Units → + New → Import a Canvas course**, and pick
   the file. While the review shows, watch the top: "Files for pages: … of
   … ready (… in all)" counts up. Is it clear you should keep the page open?
2. Open a module. Under **Pages and assignments**, its pages are ticked.
   Rename one. Does "Becomes a draft resource, with 2 files" read clearly?
3. Open **Not in a module**. Its pages are unticked. Tick one and use **Put
   in unit** to send it to a unit. It moves there.
4. Look at **For the whole class**: your front page, the syllabus, and
   **Class files** with "Leave out files nothing uses" ticked. Is the size
   shown sensible for your course?
5. Press **Import**. In the report, open the Resources line and then a page
   that had pictures and links in Canvas. Do the pictures look right? Do
   the file cards open the files? Do links to other pages and quizzes open
   the STEMwise ones?
6. Open the **Syllabus** tab. Is your Canvas syllabus there, as a draft?
7. Open the class Overview: the front page is pinned at the top, with
   Draft. Does it look like what students should see first?
8. Find a page that showed a Canvas Studio video: it has a **Video needed**
   box with the video's name. Is it clear what to do?
