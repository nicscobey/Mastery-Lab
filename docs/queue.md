# Work queue

Batches for Claude Code, top to bottom (rules: `docs/how-we-work.md`,
"The work queue"). Claude (PM) keeps this list; Claude Code marks items done.

## To do

Lab unification (design: `docs/labs/unified-lab-ux.md`, agreed with Nic
2026-12-15). Titration is the quality bar. Every batch follows that doc's
"Every future lab must pass these" list. Titration's look and behavior must
not change in L1 and L2 (golden runs and screenshots still pass). Anything
the doc doesn't settle goes under "Waiting for you", not guessed.

L1. **Faster lab start** (from `main`) — *done: `lab-fast-start`, 2026-12-15*: Salty's geometry is computed in a
    Web Worker started on the start card and never recomputed mid-lab
    (the quality step-down keeps his detail); room images and the lighting
    file are smaller and preloaded during the start card. Measure load time
    and longest freeze before and after, and put both in the review doc.
L2. **Shared lab shell** (from L1) — *done: `lab-shell`, 2026-12-15*: `app/ui/labs/shell/` per the doc's
    "Making the labs smoother" section (generic guide types, stage, camera
    rig, room, Salty, radio, hands, HUD, attempt and action hooks; one
    shared attempt-actions module with identical permission checks).
    Titration moves onto it with no visible change.
L3. **Unified controls** (from L2), in the shell, titration first — *done: `lab-controls`, 2026-12-15*: one
    click does the obvious thing with action-specific hover labels;
    pick-up-then-place; the reading box beside the instrument with the cell
    preselected (titration records there too; the computer still shows the
    table); shorter Salty (key ideas at the step that needs them; start card
    stops repeating him; fix the outdated "buttons at the top" line);
    automatic swirling while the burette is open and briefly after it
    closes (no Swirl button); live-only bottom controls; Hand in appears
    when complete and asks first; Leave lab in the Menu; "All changes
    saved" shown; faster repeat hand actions that queue instead of refusing;
    phone-width layout. Keep all titration trials. No change to stored
    scores or how existing attempts are read.
L4. **Density on the shell** (from `density-lab` with L3 merged in) — *done: `density-shell`, 2026-12-15*: delete
    density's own Canvas and HUD; full room, look-around, 3D Salty, radio,
    effects, Menu, fitted hands for its equipment, teacher test panel with
    jump to step. Reading at eye level is one click; move its 5 technique
    points to another technique check and note it in the review doc.
    Chemistry, scoring blocks, saving and the migration stay as built.
    Density stays Coming soon until Nic's hand test.
L5. **Shared lab tests** (from L4) — *done: `lab-tests`, 2026-12-15*: one browser spec run for every lab (the
    doc's checklist), fixed-camera screenshot comparisons of start, bench
    and notebook per lab, a per-lab speed check; and a store outside React
    so pours and timers don't redraw the whole lab.

Everything above is live (2026-12-16), and so is `skill-status-speed`.

D1. **Density speed pass** (from `game-meter`, which isn't live yet) — *done: `density-speed`, 2026-12-16*: density draws at least 30 frames a
    second. This must be done before the lab opens to
    students (`docs/roadmap.md`, 2026-12-16, item 1). Find what makes it
    slower than titration, and put frames a second before and after, for
    both labs, in the review doc. Spec 41 passes on the new Mac (26 to 27
    today). Keep how it looks, its scoring and its saved attempts as they
    are. (The Chromebook try was dropped Dec 18, 2026: no
    Chromebooks are available.)
D2. **Class settings: early clicks** (from D1) — *done: `settings-early-clicks`, 2026-12-17*: a click on the class settings
    page that comes before the page is ready is never silently ignored
    (`docs/roadmap.md`, 2026-12-16, item 2). Either the controls wait, and
    look like it, or the click still saves. Needs a test that slows the page
    down on purpose.


Unit videos (design: `docs/unit-videos-design.md`, agreed with Nic
2026-12-17). Grades only: video answers never change skill status.

V1. **Video items with links (no questions yet)** — *done: `unit-videos`, 2026-12-17* — branch `unit-videos`
    (from `main`): new item kind "Video" in units (tables, RLS, order,
    draft/assigned, copy to next school year); add-video dialog from the
    unit's "+ Add" menu (YouTube, Vimeo, .mp4/.webm, Google Drive; title,
    length and thumbnail where free; plain errors; optional trim); teacher
    one-page builder with the 4 tabs, saved state, Periods & dates; student
    unit list, Home "due next", video page and player that saves position
    and furthest point and resumes; keyboard and phone width; ungraded.
    Player scripts load only on video pages; CSP updated if there is one.
V2. **Questions on the timeline, tries and grading** — *done: `unit-video-questions`, 2026-12-17* — branch
    `unit-video-questions` (from V1): questions pinned to a time (new or
    from the bank), points, skill tag, reflections, rewatch range; builder
    timeline with markers; Settings tab with the design's defaults
    (tries 2, later right answer earns Full points); student pauses, checks,
    rewatches, retries, finish receipt; keys never reach students early,
    grading on the server, no answers before reaching the time; score in
    the gradebook with late policy, per-student due and extra tries. Never
    writes skill status.
V3. **Results, edits after answers, and edge cases** — *done: `unit-video-results`, 2026-12-17* — branch
    `unit-video-results` (from V2): Results tab (tiles, per-question,
    reflections, rewatch heat strip, student table, per-student detail with
    extra try / excuse); Needs attention (not started near due; broken
    links with Replace / Excuse); "Not applied yet" for changes that would
    change scores; offline answer queue; skeletons; empty state.


Game mode, steps 2 to 4 (design: `docs/game-mode-design.md`, "Steps 2 to
4: build plan"; Nic's answers 2026-12-18/19). Stars, never "points"; stars
never change a score, a skill level or Proficient. Practice only. No
ranking of students.

GS3. **Extra credit for stars** — *waiting for Nic* — branch `game-stars-extra-credit` (from
    GS2). **Ask first:** writes a new gradebook item. The plan waits under
    "Waiting for you" in `docs/review/README.md` until Nic says "go GS3".
GP1. **Power-ups** — *blocked on step 5* (a card answered with help counts
    as Easy). Class switch (off); 50/50, Ask Salty (the question's hint),
    Come back later; earned by habits (a comeback, practicing on a new
    school day), never bought with stars; a card answered with 50/50 or a
    hint counts as Easy and earns Easy stars.

Photo hand-in, the grader and the calendar view (design:
`docs/hand-in-grader-calendar-design.md`, approved by Nic 2026-12-18).

C1. **Calendar view on student Home** — branch `home-calendar` (from
    `main`). No migration. "My work" gets List | Calendar (List the
    default, remembered on the device); Month and Week, ‹ › and Today; every
    dated item in its class color with a word status; quizzes and tests in
    bold on the day they open; no-school days shaded; class switches
    (aria-pressed, "N of M shown"); "Add to my phone's calendar" opens the
    feed; Week with days listed below on a phone; arrow keys between days;
    same data as the List.
H1. **Photo hand-in: the item, the student flow, the PDF** — branch
    `photo-hand-in` (from `main`). Item kind Hand-in (instructions, 10
    points, optional rubric, dates, late policy, copy to next year); private
    bucket `hand-ins`; pages shrunk and checked for sharpness in the browser
    (thresholds tuned on fixtures, class setting Normal/Relaxed/Off);
    drafts; "Hand in N pages" stitches one PDF with pdf-lib (under 2 s for
    10 pages) and a page-1 preview; receipt and "Hand in again"; teacher
    Results table; Needs attention; DB and storage tests as the student.
H2. **Hand-in from a computer: webcam and phone handoff** — branch
    `hand-in-camera` (from H1). Webcam with a live sharpness meter and
    auto-capture; QR or short code for a phone (hashed, one student and
    item, 15 minutes, rate-limited), pages appear on the computer; each page
    says where it came from.
G1. **The grader** — branch `grader` (from H2). One screen per student:
    thumbnails, the PDF (PDF.js), score panel; markup layer saved as you
    go; saved comments; J/K and number keys; preloading the next student;
    score into the gradebook with the late policy and score release.
G2. **What the student sees, and download with comments** — branch
    `grader-student-view` (from G1). Score, note, comments linked to pins,
    the PDF with marks (read only); "Download with comments" (marks baked
    into a copy); "Download all (zip)" for a period; phone layout.

Number answers and pictures in questions (design:
`docs/number-and-picture-questions-design.md`, draft 2026-12-18).

N1. **Number answers: question bank and practice** — *done: `number-answers`, 2026-12-19* — branch
    `number-answers` (from `main`, which has `salty-splash`). Answer type
    Multiple choice | Number; the number key (teacher-only), the one SQL
    check, the shared TypeScript reader tested on the same cases; the editor
    (window line, other answers, sig figs, units, Try it); the bank's
    "Number" tag; practice boxes, "You entered", hints, the answer shown.
N2. **Number answers everywhere else** — *done: `number-answers-2`, 2026-12-19* — branch `number-answers-2` (from
    N1). Assessments (answer, save, grading, review, attempt detail, most
    common wrong answer by value); print and answer key; reviews, the QTI
    and CSV importers; copy to next year and duplicate.
N3. **Canvas import: number answers** — *done: `canvas-number-answers`, 2026-12-19* — branch `canvas-number-answers`
    (from N2). Tally the real export's number questions by form; map each
    form per the design; fixtures for classic and New Quizzes; re-run the
    real file and update the plan's §7.2 counts.
P1. **Pictures in questions** — *done: `question-pictures`, 2026-12-19* — branch `question-pictures` (from N3).
    Private bucket, `question_pictures`, `[[picture:<id>]]` markers; editor
    (add, paste, drag, alt text, replace, move); every student, teacher and
    print view; freeze; storage tests as the student.
P2. **Canvas import: pictures** — *done: `canvas-question-pictures`, 2026-12-19* — branch `canvas-question-pictures` (from
    P1). Pictures taken from the export in the browser during review,
    shrunk and uploaded; "Pictures: N of M ready"; re-run the real file.
N4. **Number answers in unit videos** — *done: `video-number-answers`, 2026-12-19* — branch `video-number-answers`
    (from `unit-video-results` with P2 merged in). The video editor offers
    Number; boxes, hints, tries, rewatch and scoring as for multiple choice;
    "most common wrong answer" by value.

## Done

- **GS2. Stars, the teacher side and the period race**: branch
  `game-stars-teacher` (from `game-stars`), 2026-12-19. Review:
  `docs/review/game-stars-teacher.md`.
- **GS1. Stars, the student side**: branch `game-stars` (from `game-quest`),
  2026-12-18. Review: `docs/review/game-stars.md`.
- **GQ1. Quest look**: branch `game-quest` (from `main`), 2026-12-18.
  Review: `docs/review/game-quest.md`.
- **V3. Unit videos: results, changes after answers, broken links**: branch
  `unit-video-results` (from `unit-video-questions`), 2026-12-17. Review:
  `docs/review/unit-video-results.md`.
- **V2. Unit videos: questions, tries and grading**: branch
  `unit-video-questions` (from `unit-videos`), 2026-12-17. Review:
  `docs/review/unit-video-questions.md`.
- **V1. Unit videos: video items with links**: branch `unit-videos` (from
  `main`), 2026-12-17. Review: `docs/review/unit-videos.md`.
- **Plain error messages everywhere**: branch `plain-errors` (from
  `lab-steps`), 2026-12-17. Review: `docs/review/plain-errors.md`.
- **One step engine for every lab**: branch `lab-steps` (from
  `carry-progress`), 2026-12-17. Review: `docs/review/lab-steps.md`.
- **Earlier practice counts in a new period**: branch `carry-progress` (from
  `settings-wait`), 2026-12-17. Review: `docs/review/carry-progress.md`.
- **Assessment and practice pages wait until ready**: branch `settings-wait`
  (from `canvas-course-import`), 2026-12-17. Review:
  `docs/review/settings-wait.md`.
- **Canvas course import, phase 1**: branch `canvas-course-import` (from
  `long-lists`), 2026-12-17. Review: `docs/review/canvas-course-import.md`.
- **Long lists are read in full**: branch `long-lists` (from `main`),
  2026-12-17. Review: `docs/review/long-lists.md`.

- **D2. Class settings: early clicks**: branch `settings-early-clicks` (from
  `density-speed`), 2026-12-17. Review: `docs/review/settings-early-clicks.md`.
- **D1. Density speed pass**: branch `density-speed` (from `game-meter`),
  2026-12-16. Review: `docs/review/density-speed.md`.
- **Game mode, step 1: the next-goal meter**: branch `game-meter` (from
  `fix-new-link-test`), 2026-12-16. Review: `docs/review/game-meter.md`.
- **L5. Shared lab tests**: branch `lab-tests` (from `density-shell`),
  2026-12-15. Review: `docs/review/lab-tests.md`.
- **L4. Density on the shell**: branch `density-shell` (from
  `density-lab`, with `lab-controls` merged in), 2026-12-15. Still Coming
  soon until Nic's hand test. Review: `docs/review/density-shell.md`.
- **L3. Unified controls**: branch `lab-controls` (from `lab-shell`),
  2026-12-15. Review: `docs/review/lab-controls.md`.
- **L2. Shared lab shell**: branch `lab-shell` (from `lab-fast-start`),
  2026-12-15. Review: `docs/review/lab-shell.md`.
- **L1. Faster lab start**: branch `lab-fast-start` (from `main`),
  2026-12-15. Review: `docs/review/lab-fast-start.md`.
- **Hand-fit pass** (batch B): branch `hand-fit` (from
  `date-proof-tests`), 2026-12-13; screenshots checked (the pipette fingers still look open).
  Review: `docs/review/hand-fit.md`.
- **Date-proof tests** (batch A, option (a)): branch `date-proof-tests` (from
  `labs-0c`), 2026-12-13. Review: `docs/review/date-proof-tests.md`.
- **Labs phase 0c: sims and notebook widgets**: branch `labs-0c` (from
  `labs-0b`), 2026-12-13. Review: `docs/review/labs-0c.md`.
- **Labs phase 0b: equipment, grips, verbs, controls**: branch `labs-0b`
  (from `labs-0a`), 2026-12-12. Review: `docs/review/labs-0b.md`.
- **Labs phase 0a: the lab model**: branch `labs-0a` (from
  `sheet-insert`), 2026-12-12. Review: `docs/review/labs-0a.md`.
- **Reference sheets: click a value to insert it**: branch
  `sheet-insert` (from `main`), 2026-12-12. Review: `docs/review/sheet-insert.md`.
