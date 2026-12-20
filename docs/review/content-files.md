# Review: `content-files` (R2)

Files and pictures stored in STEMwise (`docs/resources-design.md` §3).
Branch from `rich-text-everywhere` (R1b), so it goes live after R1 and R1b.

## What's built

- **Pictures and files in instructions.** In practice and assessment
  instructions (the Full editor), **Picture** now offers **Choose a picture
  from your computer** (uploaded to STEMwise) as well as a picture's web
  address, and a new **File** button attaches a file. Pasting or
  dragging a picture or a file into the box does the same. A picture has
  its **size** (Small, Medium, Full width), a **description** (read aloud;
  "No description yet" until there is one) and an optional **caption**. A
  file shows as a card: what it is (PDF, Document, Spreadsheet, Slides,
  Audio, Video, Zip, Text), its name and size.
- **Students** see the picture, and the file's card with **Open** (PDFs,
  pictures, audio, video and text open in the browser's own viewer) and
  **Download**. On paper a picture prints, and a file prints as its name
  "(online)".
- **Stored privately.** Each file goes from the browser straight to a
  private bucket (nothing passes through Vercel), in the teacher's own
  folder. Links are made on the server for the person looking and last 4
  hours. A file can be opened by its teacher and by anyone who can see an
  item that uses it, by that item's own rules.
- **Same file twice, stored once** (by a hash of its bytes).
- **Big files go up in pieces** (over 6 MB), so a dropped connection picks
  up where it stopped. "Uploading Lab sheet.pdf… 45%" shows under the box.
- **Pictures are shrunk in the browser first**, with P1's shrinking (at
  most 1600 px on the longest side).
- **Pictures pasted from other sites are copied into STEMwise** when the
  site allows it, so they don't vanish later. When it doesn't, the picture
  stays linked and the page says so and what to do.
- **A storage meter** on class settings: "2.1 MB of 10 GB used" (files and
  question pictures, all classes).
- **Copies share the stored file.** Duplicating a practice or assessment
  uses the same file; it isn't stored again. Copying a class to next school
  year isn't built yet; when it is, its copies are recorded the same way
  (the triggers below), so they'll share files too. A file is removed only
  when nothing uses it.

## Migration

`20270124120000_mastery_lab_content_files.sql` (adds only; undoable by
dropping what it adds):

- `content_files`: one row per stored file (teacher, hash, path, name,
  type, size, picture width/height). RLS: its teacher, or whoever can see
  an item that uses it.
- `content_file_uses`: which practice or assessment uses which file. Kept
  by triggers on `reviews` and `assessments` whenever their instructions
  are written (saving, duplicating, and any later copy). Only the item's own
  teacher's files count, so pasting another teacher's file id gives
  nothing. Teachers read their own rows.
- Bucket `content-files`: private, 100 MB a file; pictures, PDF, Office and
  OpenDocument files, text, CSV, audio, video, zip. **No SVG or HTML.**
  Policies: a teacher adds only to their own folder while under 10 GB;
  nobody replaces a file; a file is removed only by its teacher and only
  when nothing uses it.
- `register_content_file` (after the upload: the row is made from what
  Storage recorded, so the size and type can't be faked), `my_storage`
  (the meter) and `forget_content_file` (removes an unused file's row).
  Security definer, `search_path = ''`, teachers only, granted to
  `authenticated` only.
- Helpers for the policies: `can_see_content_file`, `can_see_content_item`
  (a practice: `can_read_review`; an assessment: its teacher, or a student
  in an assigned period while it isn't archived), `can_see_content_object`,
  `content_upload_ok`, `content_object_unused`.

**Can the database go first?** Yes. Nothing existing uses a file until a
teacher adds one, and the old code never writes these tables. Spot check:

```sql
select public, file_size_limit from storage.buckets where id = 'content-files';
select count(*) from public.content_files;
select has_function_privilege('anon', 'public.register_content_file(text, text, integer, integer)', 'execute') as anon_can;
```

Expect `false | 104857600`, `0`, and `false`.

## Decisions

1. **Uploads are in the Full editor only** (instructions now, resources in
   R3). Question text keeps P1's question pictures, as R1b decided.
2. **SVG and HTML aren't accepted at all**, and neither are programs. The
   design allowed them as downloads; refusing is simpler and safer, and the
   message says which kinds work.
3. **Storage limit: 10 GB a teacher, question pictures included** (the
   design's suggested start). P1's own 1 GB cap on question pictures stays.
4. **The same file is stored once per teacher.** Two teachers uploading the
   same file each store their own copy, so neither can reach the other's.
5. **Links last 4 hours**, like question pictures. A page left open longer
   says "Reload the page" when a link has run out.
6. **Open or Download:** PDFs, pictures, audio, video and text open in a
   new tab in the browser's viewer; Office files and zips are download only.
   Downloads keep the file's own name.
7. **A file used by an archived assessment** can't be opened by students
   any more (the same rule as the assessment). Its teacher always can.
8. **Unused files are kept** (they still count on the meter) until removed.
   The database can remove an unused file (`forget_content_file`), but
   there's no screen for it yet: a "Your files" list belongs with R3's
   resources. Nothing is ever removed while something uses it.
9. **Pictures pasted from another site** are copied when the site allows
   it. If it doesn't, the picture stays linked to that site, and a note
   says to download it and add it with Picture to keep a copy.
10. **Upload progress** shows as a line under the box. The text gets the
    picture or card once the upload is done, where the cursor is.
11. **New packages:** `tus-js-client` 4.3.1 (MIT) for resumable uploads.
    Its dependencies are MIT, ISC or BSD.

## Checks

- Typecheck, lint, build: pass. Unit tests: 595 pass. DB suite: 471 pass.
- Targeted browser runs found two real problems, both fixed: a file just
  added was replaced by the next one (the cursor stayed on it), and
  Picture went straight to the file chooser, so a web address couldn't be
  used. Specs 63 and 64 then passed in Chromium and WebKit.
- Full browser suite (Chromium and WebKit): 409 passed, 1 failed, 18
  skipped. The failure is spec 41 (titration lab speed: 24 frames a second
  against 30) while other work was running on this computer, as in R1b's
  run; it needs a quiet rerun (see the README).

## Hand test

1. Open a practice, then **Settings**. In Instructions, press **File** and
   choose a PDF. A card appears with "PDF", the name and the size.
2. Press **Picture** and choose a photo from your computer. It appears
   full width with "No description yet". Type a description, set the size
   to **Medium**, and add a caption. Does that row of controls feel clear?
3. Drag a Word file from your desktop into the box. A "Document" card
   appears.
4. Try a file over 100 MB (a long video works). You see a plain message
   saying it's too large and what to do.
5. Open **Class settings**: the Storage box says how much you've used of
   10 GB.
6. As a student, open that practice: the photo shows at medium size with
   its caption. Press **Open** on the PDF: it opens in a new tab. Press
   **Download** on the Word file: it downloads with its own name.
7. Copy a picture from a web page (right click, Copy image) and paste it
   into the instructions. It turns into a stored picture (or, for a site
   that doesn't allow it, a note says it stays linked).
8. At phone width, the file cards and the picture controls fit without
   scrolling sideways.
