# photo-hand-in: photo hand-in, the item, the student flow, the PDF

Queue batch H1 (`docs/hand-in-grader-calendar-design.md`, Part 1). Branch
`photo-hand-in`, from `main`. Not pushed, not deployed.

**Nothing existing is read differently.** No change to how existing items,
attempts, scores or grades are read. Hand-ins aren't in the Grades tab yet:
scores come with the grader (G1), which writes gradebook scores only for
Hand-in items.

**unit-videos is already live** (merged to `main`), so no trial merge was
needed.

## What's built

- **A new item, Hand-in.** "+ New" and every unit's "+ Add to unit" menu
  have **Hand-in** ("photos of work on paper"). It opens its own page with
  the name ready to type, in the same frame as videos and assessments,
  saved as you edit:
  - **Instructions:** what students see above the place to add photos.
  - **Settings:** points (10 to start); an optional rubric (rows with a name
    and points; with rows, the points are their total); the **photo check**
    (Class setting, Normal, Relaxed or Off).
  - **Periods & dates:** opens, due, and an optional **last time to hand
    in**; each period's dates edit in place; Archive or Restore a period.
  - **Results** (until the grader): each student, their status (Handed in,
    Handed in late, Missing, Not handed in), when, pages, version, their
    due time (with **Change** for a later due time just for them), and
    **Open PDF** (or each page's photo while the PDF is being made).
  - **More:** Remove from class (only while nobody has added a page), else
    Archive / Unarchive.
- **Class settings › Photos of work (hand-ins):** the class's photo check,
  Normal by default.
- **The units board** shows a Hand-in tag (violet) and a "Hand-ins" filter;
  a unit's summary counts hand-ins.
- **Students** see it on Home, on the class page and in their calendar feed
  like other homework ("Hand in", "Finish handing in", "Handed in · 4
  pages"). Its page:
  - **Take photo** (opens the camera on a phone), **Choose files**, or drag
    files in. JPG, PNG, HEIC or PDF, up to 20 pages. A chosen PDF adds each
    of its pages.
  - Before anything uploads, the browser turns the photo the right way up,
    shrinks it to 2000 px on its long side, saves it as a JPEG (which drops
    the location and other camera details), makes a small thumbnail, and
    checks sharpness and brightness.
  - Each page is a card: its number, where it came from ("chosen file",
    "from this camera"), **← Move**, **Move →**, **⟳ Turn**, **Remove**. A
    page that fails the check has a red outline and "Too blurry to read.
    Retake page 2." or "Too dark to read. Retake page 3.", with the tip
    "Hold still, tap the page to focus, use good light." Hand in stays off
    until it's retaken or removed, and says why.
  - Pages upload as they're added ("Uploading…", "Retrying…" if the
    connection drops) and are **saved as a draft** ("✓ Saved as a draft").
    Leaving and coming back keeps them. Nothing is handed in until **Hand
    in N pages**.
  - The **receipt:** "Handed in Dec 17, 10:42 PM · 4 pages · On time" (or
    Late), "Not scored yet", and **What your teacher sees**: the stitched
    PDF, page under page. **Hand in again** starts a new draft with the
    same pages; earlier versions are kept and listed.
- **Needs attention:** a missing hand-in ("Missing: …") and one handed in
  late ("Handed in late: …"), with Mark as helped. The link goes to the
  hand-in's Results.

## Migration

`20270114120000_mastery_lab_hand_ins.sql` (applied to the local database
only):

- `courses.photo_sharpness` (normal, relaxed or off; default normal).
- Tables, all with row security:
  - `hand_ins` (the item);
  - `hand_in_assignments` (one per period: opens, due, last time to hand
    in);
  - `hand_in_student_settings` (a student's own due time);
  - `hand_in_versions` (each hand-in: version, time, late, pages, PDF,
    stitch status);
  - `hand_in_pages` (draft pages; frozen once handed in).
- `activities` gains the kind `handin` and `hand_in_id`.
- A private storage bucket `hand-ins` (15 MB a file; JPEG, PNG, HEIC/HEIF,
  PDF) with rules:
  - a student can upload only to their own draft folder, for a hand-in open
    to them and not past its last time;
  - the student and that period's teacher can read;
  - a student can delete only their own draft files that no page uses.
- Teacher functions: new, save settings, the class's photo check, remove,
  archive, assign, period dates, archive a period, a student's due time,
  Mark as helped.
- Student functions: add a page, arrange pages, remove a page, hand in,
  hand in again.
- Stitch functions: start a try and finish it (at most 5 tries).
- Two views: `my_hand_ins` (the student's) and `hand_in_cells` (the
  teacher's Results and Needs attention).
- Hooks:
  - `student_missing_work` gains hand-ins (its new column goes at the end);
  - hiding past-due items on Home takes hand-ins;
  - the calendar feed lists hand-ins with a due time.
- `private.copy_hand_in`, for when "copy to next school year" is built. It
  copies the settings, never the pages.
- Every function is security definer with an empty search path and checks
  the caller: the teacher who owns it, or the student in an active period
  where it's open. Grants are revoked from public, anon and service role.

**Can the database go live before the code?** Yes. Nothing old reads the new
tables. The changed view and functions (`student_missing_work`,
`my_item_due_at`, `hide_past_due_items`, `calendar_feed`) return the same
rows as before until a hand-in exists, and there's no way to make one
without the new code.

**Order:** its date is after C1's (`20270113120000`) and GS3's
(`20270112120000`), and neither is live yet. Deploy them in date order:
GS3, then C1, then H1.

**Spot check after pushing:**

```sql
select count(*) from storage.buckets where id = 'hand-ins' and public = false;           -- 1
select count(*) from pg_policies where tablename like 'hand_in%';                        -- 5
select column_name from information_schema.columns
 where table_name = 'student_missing_work' order by ordinal_position desc limit 1;       -- hand_in_assignment_id
select count(*) from public.hand_ins;                                                     -- 0
```

## Decisions

1. **A "last time to hand in" per period** (optional; empty means any
   time). The existing late policy has no cut-off, and "Hand in again …
   until the last time to hand in" needs one. Work after the due time is
   marked late; after the last time, students can't hand in. A student's
   own later due time moves their last time later by the same amount.
2. **"Resumable" upload means each page uploads on its own and retries** (up
   to 5 tries, "Retrying…"), not a TUS upload. Each page is about 300 KB
   after shrinking, so a dropped connection costs one page at most, and
   the pages already up stay in the draft.
3. **Pages from a chosen PDF aren't sharpness-checked.** They're already
   digital (a scan or an export). They count toward the 20 pages.
4. **HEIC:** Safari opens HEIC photos and turns them into JPEGs like any
   other. A browser that can't (Chrome, Firefox) shows: "This browser can't
   open HEIC photos. On the iPhone, set Settings › Camera › Formats to
   'Most Compatible', or send the photo as a JPEG."
5. **Stitching runs as the student, on Hand in, on the server.** If it
   fails, the student still sees "Handed in". The receipt asks for one more
   try when it opens, and the teacher sees each page's photo until the PDF
   is there. At most 5 tries a version.
6. **Each photo goes into the PDF as it is** (its JPEG bytes, not
   re-compressed), each page 612 points wide (letter width), and a turned
   page is turned with the page's rotation. A PDF page is copied as it is
   and scaled to the same width.
7. **The page-1 preview is the first page's thumbnail** (480 px), already
   uploaded with the page, so nothing extra is made.
8. **Draft vs assigned:** like videos, a hand-in is a draft until it's
   assigned to a period. Students never see a draft.
9. **"Hand in again" copies the last version's pages into a new draft** (the
   same files). Pages handed in can never change. The grader (G1) grades
   the newest version.
10. **Points:** a rubric sets the points to its total; without one, the
    teacher types the points (0.01 to 1000).
11. **Not built in H1, as planned:** the webcam and phone handoff (H2);
    scores, the late penalty and "When do students see scores?" (G1).
    There's still no "copy to next school year" feature in STEMwise.
    `private.copy_hand_in` is ready for it, with a test.
12. **Signed links** are made on the server for one hour, when the page
    loads.
13. **Removing a hand-in** is allowed only while nobody has added a page. After
    that, it's Archive (students stop seeing it; their work is kept).

## Speeds and thresholds

- **Stitching 10 pages:** 104 ms for 10 fixture photos (2.05 MB), against a
  target of 2 s (`lib/hand-in/test/stitch.test.ts` prints it each run). The
  PDF is the size of the photos (2.05 MB).
- **Sharpness check** (replaced on `hand-in-scan-2`, same bars)**:** the variance of the Laplacian on a 640 px grayscale
  copy, and the mean brightness (0 to 255). A page is "too dark" below the
  brightness bar, else "too blurry" below the sharpness bar.

  | Level   | Sharpness at least | Brightness at least |
  |---------|-------------------:|--------------------:|
  | Normal  | 100                | 80                  |
  | Relaxed | 30                 | 55                  |
  | Off     | no check           | no check            |

  Tuned on 11 fixture photos of handwriting (`lib/hand-in/test/fixtures`,
  made by `make-fixtures.mjs`). Normal passes every sharp, soft and dim
  page, and stops the blurry, shaky and dark ones. Relaxed stops only the
  blurriest and the darkest.

  | Fixture  | Sharpness | Brightness | Normal | Relaxed |
  |----------|----------:|-----------:|--------|---------|
  | sharp-1  | 977 | 201 | ok | ok |
  | sharp-2  | 694 | 172 | ok | ok |
  | sharp-3  | 702 | 185 | ok | ok |
  | sharp-4  | 271 | 181 | ok | ok |
  | soft-1   | 223 | 201 | ok | ok |
  | dim-1    | 342 | 114 | ok | ok |
  | blurry-1 | 40  | 200 | blurry | ok |
  | blurry-2 | 27  | 181 | blurry | blurry |
  | shaky-1  | 46  | 125 | blurry | ok |
  | dark-1   | 73  | 51  | dark | dark |
  | dark-2   | 71  | 70  | dark | ok |

  These are made-up photos. Real phone photos are the hand test's job
  (below).

## Checks

Node 26. All run after the last change.

- Typecheck, lint and build: clean.
- Unit tests: 532 passed, 0 failed.
- Database suite: 434 passed, 0 failed (8 new in `hand-ins.test.mjs`; the
  catalog test counts the new tables and functions).
- Spec 52 (`52-photo-hand-in.both.spec.ts`), Chromium and WebKit: 15
  passed, 0 failed.
- Full browser suite (`npm run test:e2e`, Chromium and WebKit): ran while
  the computer was badly overloaded (load average over 250 for part of the
  run). 31 tests in 25 spec files failed on timeouts or "This page didn't
  load", and the tests after them in those files didn't run. Every other
  test passed. **Rerun once**, the 25 files together on a quiet computer:
  198 passed, 0 failed. The rerun files: 01, 02, 06, 07, 08, 12, 13, 15,
  16, 17, 18, 20, 21, 22, 23 (both), 26, 27, 28, 29, 31, 33, 44, 45, 52.
- Lab speed specs 41 to 43 (the "quiet" lane, run last) passed: 39 passed, 18 skipped by design. Spec 41 had failed under load on C1's run; it passed in this
  run.

## Hand test

Use a teacher account and a student account in one of its periods.

1. **Units:** "+ Add to unit" › **Hand-in here**. The hand-in's page opens
   with the name selected. Type a name, write instructions, set 12 points,
   then assign it to one period, due tomorrow. **See:** "Saved" each time;
   back on Units it has a violet Hand-in tag.
2. **On an iPhone, as the student:** open it from Home, tap **Take photo**,
   and photograph a page of handwriting properly. Then take one while
   moving the phone, and one in a dark corner. **See:** the good page has
   no outline. The shaky one says "Too blurry to read. Retake page 2." and
   the dark one "Too dark …", both in red, with the tip below and Hand in
   off. Does the check feel fair: are good photos ever refused, and are
   unreadable ones ever let through?
3. **Same on an Android phone.** Also choose an existing photo from the
   gallery (Choose files).
4. **On a laptop:** drag a PDF of two pages and a photo onto the page.
   **See:** three cards, the PDF's two pages say "chosen file".
5. **Turn, move and remove** a few pages, then close the tab and open the
   hand-in again. **See:** the same pages, in your order, turned as you
   left them.
6. **Hand in.** **See:** "Handed in … · N pages · On time", and the PDF below
   it, scrolling page by page. It should match your photos, the right way
   up. Is it clear and easy to read on the phone?
7. **Hand in again**, change a page, hand in. **See:** "version 2", and
   "Handed in before: Version 1".
8. **As the teacher:** the hand-in's **Results**. **See:** the student,
   Handed in, the pages, version 2, and **Open PDF** opens the newest PDF.
9. **Class settings › Photos of work:** set it to **Off**, then add a blurry
   photo as the student. **See:** no red outline; it can be handed in.
