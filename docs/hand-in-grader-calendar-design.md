# Photo hand-in, grader and calendar view: design

Status: approved by Nic 2026-12-18 (wireframes: Grading, calendar, and image uploads). Follows docs/ux-principles.md. Never "master"/"mastery" on screen. Subject-neutral (STEMwise may grow beyond chemistry).

## Part 1. Photo hand-in

**What it is.** A new kind of item in a unit, Hand-in: students do work on paper and hand in a photo of each page. Students see it as homework like everything else.

**Nic's requirement.** Every hand-in always becomes one scrollable PDF that loads fast for the teacher, and the teacher comments directly on it.

**Ways to add pages** (all get the same checks):

- Phone: Take photo / Choose files.
- Computer camera (webcam), with a live sharpness meter.
- Computer: scan a QR code (or type a short code) with a phone; phone photos appear on the computer.
- Choose files / drag: JPG, PNG, HEIC, or PDF. Up to 20 pages.

**Sharpness check (required, on by default).** A blurry or very dark page can't be handed in until it's retaken or removed. Measured in the browser in a split second, before upload. Class setting: Normal (default) · Relaxed · Off. (It runs in the browser, so a crafted upload could skip it; that's acceptable: it's there to help honest students, not to stop cheating.)

**Drafts and receipts.** Pages upload as they're added and are saved as a draft. Nothing is handed in until "Hand in N pages". The receipt shows the time, pages, on time/late, and exactly the PDF the teacher will see. "Hand in again" makes a new version until the last time to hand in; the teacher grades the newest and can see older ones.

**Defaults.** 10 points; no rubric (one points box); late policy and dates from course defaults; students see scores per the course's "When do students see scores?".

## Part 2. The grader

One screen per student: page thumbnails · the PDF · score panel. Student switcher with "N of M · K left to grade", Hide names, J/K keys. Markup: comment pins, highlight, draw, text, box, ✓/✕ stamps, three colors, undo, the teacher's saved comments. Everything saves as you go. Score by rubric buttons or one box; note to the student. "Next student" is the one primary button.

Students see, once scores are shown: score (with rubric rows), the note, the list of comments linked to their pins, and the PDF with the marks on it, read only. "Download with comments" for both.

## Part 3. Calendar view (student)

A view on Home, not a new page (principle 2: Home is a view of the units). "My work" gets List | Calendar; List stays the default because it's fastest for "what's due tomorrow". Month and Week; class switches to hide classes from the calendar; no-school days from the school calendar; quizzes and tests in bold. On a phone: Week with the days listed below. "Add to my phone's calendar" is the existing feed. Choices are remembered on that device.

## Technical

**Pipeline.** Browser: orientation, shrink to 2000 px, JPEG ~300 KB, strip location, HEIC → JPEG, sharpness/brightness check → upload each page straight to private Supabase Storage (resumable) → on Hand in, a server step stitches into one PDF with pdf-lib (no re-compression; under 2 s for 10 pages) and saves a page-1 preview → teacher view uses PDF.js, page by page, preloading the next student → marks are a separate layer in the database (page + position as fractions), never written into the PDF; "Download with comments" bakes them into a copy.

**Data** (names are suggestions; follow the repo's conventions):

- activities.kind gains handin; hand_in_items (activity, instructions, points, rubric rows as json or a child table, sharpness setting override).
- hand_in_pages (draft pages: student, item, order, rotation, storage path, source: phone/camera/file, sharpness, brightness).
- hand_in_versions (student, item, version number, handed in at, late flag, page count, pdf path, preview path, stitch status).
- hand_in_marks (version, page, kind, color, position/shape json, text, created by, updated at).
- hand_in_grades (version, rubric points, total, note, graded by, graded at) feeding the gradebook like other items.
- teacher_saved_comments (teacher, text, order).
- hand_in_phone_codes (hashed token, student, item, expires at, used at).
- Class settings: photo_sharpness (normal/relaxed/off) with a course default.
- RLS on all of them; storage bucket hand-ins, private.

**Speed targets.** First page on screen under 1 s; next student under 0.3 s (preloaded); ~3 MB per 10-page hand-in; stitching under 2 s; mark saves never block.

**Privacy and storage.** Only the student and that class's teachers can open files; links expire after an hour; location data removed; ~3 MB per hand-in (about 32 GB a year for 150 students × 2 a week). Student files don't copy to next school year (settings do); the teacher can download all first.

**Things that can go wrong.** Wi-Fi drops: resumes, "Retrying…". Page closed: draft pages still there. Student chooses a PDF: pages added as they are. Sideways page: teacher can rotate in the grader. Stitching fails: student still sees "Handed in"; retried; teacher sees the photos meanwhile. Camera denied: plain message, other ways still offered.

**Copy to next school year.** Hand-in items, their settings, rubrics and the teacher's saved comments copy; student pages, versions, marks and grades don't.

**Empty, loading and error states.** Hand-in with no pages: "Take a photo of each page of your work". Grader with nothing handed in: "No one has handed this in yet" with the Results link. Calendar month with nothing: "Nothing due this month". Skeletons for the grader, the PDF and the calendar grid.
