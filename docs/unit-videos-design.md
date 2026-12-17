# Unit videos with questions: design

Status: agreed with Nic 2026-12-17. Wireframes: https://claude.ai/artifact/GbFzG93TZifFqJEbdymKmF
Follows `docs/ux-principles.md` (one page per item, units only, plain words, defaults, saved state, keyboard, phone width).

## What it is
- **Video** is a new kind of item in a unit, next to Skill, Practice, Assessment, Lab (and Resource when built). Teachers see "Video"; the teacher's title says what it is ("Graphing motion video").
- **Links only** for now: YouTube, Vimeo, or a direct link ending in `.mp4`/`.webm`. Google Drive links are accepted but play as an ungraded video with no questions (Drive's player can't be paused or tracked). Uploading files is a later roadmap item.
- Optional start/end trim ("Play only part of it").
- **No graded questions = ungraded** (no score, like a Resource). **With graded questions = counts toward the grade**, in the gradebook category from course defaults (e.g. Homework).
- **Grades only (decided 2026-12-17):** video answers never change skill status/proficiency. Questions may still carry a skill tag (from the bank) for the teacher's reporting.

## Teacher: one page, four tabs
`Video & questions · Settings · Periods & dates · Results`. Header: title, "Video · Draft/Assigned", "✓ Saved automatically", who can see it, one primary button ("Assign to periods…").

1. **Add to unit:** the unit's "+ Add" menu gets Video. Dialog: paste link → STEMwise shows thumbnail, title, length, "✓ Plays inside STEMwise", "✓ Has captions" (when known). Title students see (prefilled from the video), optional trim, where it goes in the unit. Button: "Add video and open it". Bad link / embedding turned off: plain message saying what to do ("This video can't be played inside STEMwise (the owner turned off embedding). Try another link.").
2. **Video & questions tab:** player + timeline. Pause anywhere, "+ Add question at 4:05", or "Pick from question bank". Markers on the timeline (drag to move; keyboard: select marker, arrow keys move by 1 s). Right panel edits the selected question: question text, answer type (reuse the existing question types/editor), choices with the right answer, points (default 1), skill (optional), "If they get it wrong: rewatch 3:10–4:05" (default: from the previous question's time, or the start, to this question; editable), "Save to question bank", "Remove question". A question can be marked "not graded" (reflection), which collects text for the teacher.
3. **Settings tab** (every setting has a default; changed ones show "not the default"):
   - Counts toward the grade: on when it has graded questions. Grade category: from course defaults.
   - Score = points from graded questions ÷ possible. Watching alone earns nothing. Done = every question answered.
   - Skipping ahead: "Only to parts they've already watched" (default) or "Skip freely".
   - Fastest playback speed: 2× (default). Captions on to start: on.
   - **Retakes (decided 2026-12-17):** Tries per question: 2 (default; options 1, 2, 3, unlimited). "A right answer on a later try earns": **Full points (default)**, Half points, or No points. Show the right answer after the last try: on.
   - When do students see scores: from course defaults. Rewatch with answers after finishing: on.
4. **Periods & dates:** same as other items (periods, due, per-student due/extra tries, late policy from course defaults).
5. **Results tab:** tiles (Finished, Started, Not started, Average score); per question: % right on try 1 and the most common wrong answer; reflection answers to read; "Parts students rewatched" heat strip; student table (status, how far watched, score) with a period filter; click a student to see each answer, give an extra try, or excuse. "Needs attention": not started near the due time (Message N), link stopped working.

## Student
1. Home "what's due next" and the unit list show the video like any item: "Due Thu · Graphing motion video · 12 min · 4 questions".
2. **Video page** (one page per item): title, due, status, 12 min / 4 questions / 3 pts, teacher's note, the three rules (pauses for questions; miss one → rewatch that part and try again; place and answers save), "Start watching" (later: "Keep watching from 4:05 · 1 of 4 answered"), linked resources.
3. **Watching:** captions on, transcript when the provider has one, speed up to the teacher's limit. Timeline shows watched part, question dots (answered ✓), unwatched part striped; seeking past the furthest point watched is blocked when skipping is limited ("You can skip ahead to parts you've watched").
4. **Question:** video pauses at the marker; the question opens beside the video (below it on a phone). "Check answer". "Rewatch from 3:10 first" is always offered.
5. **Wrong:** "Not quite" + the teacher's feedback if any; "Rewatch 3:10–4:05" (primary) or "Try again now". Choices are shuffled on the next try. After the last try: show the right answer if the setting is on, then keep watching.
6. **Finish:** receipt "Finished Dec 17, 8:42 PM · 4 of 4 answered · on time", score and per-question result, "Counts toward Homework · already in your Grades", "Rewatch with answers", next due item. Rewatching never changes the score.
- Progress (position, furthest point, answers) saves as they go; leaving and returning resumes at the same second.
- Keyboard: Space play/pause, ← → 5 s, C captions, Tab to answers; works at phone width and on a Chromebook.

## Rules and edge cases
- Answer keys never reach the student before they answer; grading happens on the server. Furthest-watched and skipping limits are enforced client-side but answers are checked server-side; a question can't be answered before the student has reached its time (server checks recorded progress, with a small tolerance).
- No questions yet: "Students can watch this video, but it won't count toward the grade until you add a question."
- Link stops working (checked when the teacher or a student opens it, and in a daily check if a scheduled job exists): teacher sees it under Needs attention with "Replace the video" / "Excuse it"; scores already earned stay; students see "This video isn't available. Your teacher has been told."
- **Changing a question after students answered** (right answer, points, graded/not graded, removing it): "Not applied yet: this changes N students' scores" with "Undo changes" / "Apply to N scores" (the ux-principles exception for grade-rewriting changes). Moving a question's time or editing its wording never changes scores.
- Offline: answers queue on the device and send when back online; header shows "Not saved, retrying…"; never lose an answer.
- Loading: skeleton (grey 16:9 box + grey rows), never a spinner alone.
- Copy to next school year: the video, questions and settings copy; dates reset.
- Canvas: the score goes with the other grades when grade passback exists.
- Never "master"/"mastery" on screen; teachers never see the noun "assignment".
