# unit-videos: videos in units (links only, no questions yet)

Queue V1. Branch `unit-videos`, from `main`. Not deployed. Design:
`docs/unit-videos-design.md`.

**What's new:** a unit can hold a **Video**, alongside practice, labs and
assessments.

- **Teacher:** on the Units tab, "+ New → Video" or "+ Add to unit → Video
  here". Paste a link (YouTube, Vimeo, Google Drive, or a link ending in .mp4
  or .webm). STEMwise checks it, fills in the title, and can play only part of
  it (start/stop times). The video gets its own page with the four tabs:
  - **Video & questions:** the player, the trim, a note for students, and
    "Replace the video". Questions come in V2. Until then, the page says the
    video won't count toward the grade until you add a question.
  - **Settings:** skipping, top speed and captions, with "Not the default"
    tags.
  - **Periods & dates:** like the other items. Opens and Due save by
    themselves.
  - **Results:** who hasn't started, who's watching and who's watched, by
    period.
- **Student:** the video shows in its unit, on Home under what's due, and in
  their calendar feed. The video page has STEMwise's own controls: play,
  back and forward 5 seconds, speed up to the teacher's limit, captions, and
  full screen. Their place saves as they go, and they come back to the same
  second. They can skip back, and ahead only to parts they've watched.
- **Not graded yet:** nothing goes into the gradebook until V2 adds questions.

## Migration: `20270105120000_mastery_lab_unit_videos.sql`

Additive only. Nothing existing changes how it reads.

- **New tables, each with RLS (read only; all writes go through checked
  functions):**
  - `videos`: the link, title, trim, note and settings.
  - `video_assignments`: one per period, with opens and an optional due.
  - `video_student_settings`: a student's own later due (V2 and V3 add the
    screens for it).
  - `video_progress`: each student's place, furthest point, when they
    finished, and how many times each 5-second part was watched (for V3's
    heat strip).
- **`activities` can now be kind `video`.** This is a new kind on the
  existing check, plus a `video_id` column.
- **New functions** for the teacher: add, settings, replace, length,
  remove/archive, duplicate, assign, period dates, and a student's own due.
  - Each one checks that the caller teaches the class.
- **New functions** for the student: `save_video_progress` and
  `mark_video_watched`.
  - Each one checks that the student is in the period and that the video is
    open.
- **New view:** `my_video_assignments`, which shows a student only their own
  videos.
- **Updated:** student Home's "hide past due" and the calendar feed now
  include videos. These are replaced functions, and their old cases are
  unchanged.
- **The database can go live before the code.** Nothing reads the new tables
  until the new pages exist.

## Decisions

1. **"Copy to next school year" doesn't exist in STEMwise yet.** So there was
   nothing to hook videos into. I built the copy step it will need
   (`private.copy_video`), and a **Duplicate** in the video's More menu that
   uses it.
2. **The video's length comes from the player.** YouTube doesn't give the
   length without a paid key, so the first time the teacher's page loads the
   video, it saves the length. Vimeo gives it straight away.
3. **Is the link really playable?** YouTube and Vimeo are asked when the link
   is pasted. If they can't be reached, the teacher can still add it, with a
   note to check it plays. Files and Drive links aren't checked.
4. **Captions:** the switch turns captions on where the video has them.
   STEMwise can't tell in advance whether a video has captions, so it doesn't
   claim to.
5. **Google Drive:** it plays in Drive's own player, which STEMwise can't
   follow. So it gets an "I've watched it" button, and it can never be graded
   (as the design says).
6. **Students can't get credit by faking.** The server only moves the
   furthest point forward:
   - through watched parts that join up (2 seconds of slack);
   - and no faster than the top speed allows since they started (plus 15
     seconds).
7. **"Replace the video" clears the trim,** since the old start and stop
   times may not fit the new video.
8. **A video that has been watched can't be removed, only archived,** like
   other items.
9. **The Assign button in the page's header** reads "Assign…", as in the other
   builders.
10. **A student's own Due** exists in the database now. Its screen comes with
    V3's per-student detail.
11. **No security header (CSP) exists in STEMwise,** so there was nothing to
    add the YouTube and Vimeo player addresses to. Those scripts load only on
    video pages.
12. **The progress save only accepts requests in the format the page sends
    (JSON).** Another website can't send one in a signed-in student's name.

## Checks

- Typecheck, lint and production build: clean.
- Unit tests: 441/441. New: `lib/test/videos.test.ts` (14). It covers:
  - link shapes;
  - times and trims;
  - the furthest-point rule;
  - seeking limits;
  - turning playback into watched parts;
  - the YouTube/Vimeo check with a fake network;
  - screen words.
- Database suite: 342/342. New: `supabase/tests/unit-videos.test.mjs` (16),
  run as the real teacher and the real student. It covers:
  - adding and ordering videos;
  - bad links;
  - other teachers being refused;
  - settings and trims;
  - assigning;
  - a student seeing only open videos in their own period (archived, not
    open yet, and removed students are refused);
  - a student's own due;
  - forged progress being capped;
  - watch counts;
  - Drive;
  - remove, archive and duplicate;
  - Home's hide and show;
  - the calendar feed.
- New browser test `e2e/44-unit-videos.both.spec.ts`, Chromium and WebKit,
  with a 14-second clip played from a made-up address (nothing leaves the
  computer). It covers:
  - the teacher adds a video, sets it up and assigns it;
  - the student finds it on Home and in the unit;
  - they watch, can't skip ahead, reload, come back to the same second, and
    finish;
  - the teacher sees them as Watched.
- Full browser run, Chromium and WebKit: 294 passed, 1 failed, 15 skipped
  (the usual skips), 1 didn't run (the test after the failure, in the same
  file). The failure was a real bug, now fixed:
  - **What happened:** after a reload, the student's video started at 0:00,
    not their saved place. This happens when the clip was already loaded
    (cached) before the player was ready to be told where to go. The same
    could happen with YouTube.
  - **The fix:** the player now waits a moment before jumping to the saved
    place and setting captions.
  - **After the fix:** `44-unit-videos` passed in both browsers. Typecheck,
    lint, build, unit (441) and the database suite (342) were all clean
    again.

## Hand test

Use a real YouTube video you'd show a class.

1. Units tab → "+ Add to unit" on the current unit → **Video here**. Paste the
   YouTube link. The title and picture should fill in within a second or two.
   Does the panel read clearly?
2. Paste a link to a YouTube video whose owner turned off embedding (or a
   private one). Is the message clear about what to do?
3. Add the video. On its page, press play, and try the keyboard: Space, ← →,
   C (captions). Does the player look right, and are the controls easy to
   find?
4. On the video's page, set a start and a stop time in the trim fields. Does
   the player keep to that part?
5. Assign it to one period. Sign in as a test student in that period: is
   the video on Home and in the unit?
6. As the student, watch a bit, close the tab, and come back. Does it pick up
   at the same second? Try dragging the timeline past what you've watched:
   does the message make sense?
7. On a phone (or a narrow window): do the player and its controls fit?
