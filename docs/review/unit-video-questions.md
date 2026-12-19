# unit-video-questions: questions on a video's timeline, tries and grading

Queue V2. Branch `unit-video-questions`, from `unit-videos` (V1, not live
yet), so the two go live together. Not deployed. Design:
`docs/unit-videos-design.md`.

**What's new:** a video can stop at questions, and once one is graded the
video counts toward the grade.

- **Teacher, "Video & questions" tab:**
  - Under the player: **"+ Add question at 0:42"** (the player's time) and
    **"Pick from question bank"**.
  - A timeline with a numbered marker per question. Click a marker to edit
    it. Drag it, or press ← / → to move it a second at a time; it saves by
    itself.
  - The question opens in the side panel:
    - multiple choice (2 to 6 choices, the right one, points, counts toward
      the grade or not) or a written answer (never graded);
    - an optional skill (for reports only);
    - where "rewatch" starts (empty = the previous question, or the start);
    - feedback after a wrong answer.
  - Each question can be saved to the question bank under a skill, or
    removed.
- **Teacher, Settings tab:**
  - "Counts toward the grade", in a plain sentence;
  - the grade category;
  - tries per question (default 2);
  - "A right answer on a later try earns" Full points (default) / Half / None;
  - show the right answer after the last try (on);
  - rewatch with answers after finishing (on);
  - "Not the default" tags on anything changed.
- **Class settings › Course defaults** has a new **Videos** tab with the same
  settings, so every new video in the class starts with them.
- **Student:**
  - The unit list and Home say "3 questions · 3 points", then "1 of 3
    answered", then "Finished · 2.5 of 3 points".
  - On the video page, the player stops at each question. The question shows
    beside the video (below it on a phone).
  - **Check answer.** A wrong answer shows "Not quite", the teacher's
    feedback, and two buttons:
    - "Rewatch 3:10–4:05" plays that part and asks again;
    - "Try again now".
    The choices come in a new order on the next try. After the last try, the
    right answer shows (if the teacher allows).
  - They can't skip past a question they haven't answered.
  - **Finish receipt:** when they finished and whether on time, the score,
    "Counts toward Homework", and each question's result. "Rewatch with
    answers" shows every right answer and never changes the score.
- **Gradebook:** a Video column, like a lab: the score so far before Due,
  then the grade. The class's late policy, Missing, waivers and a student's
  own later Due all work as for other items. The period's average row says
  "12 of 29 finished".
- **Teacher Results tab:** two new columns, Answered and Score.
- **Grades only:** answering never changes a skill level. Video answers
  aren't written to any skill or proficiency table, and a database test
  checks that.

## Migration: `20270106120000_mastery_lab_video_questions.sql`

Additive. Nothing existing changes how it reads. No stored scores, grades or
attempts change.

- **New tables, each with RLS (read only; writes go through checked
  functions):**
  - `video_questions`: time, kind, prompt, points, graded, skill, rewatch
    start, feedback.
  - `video_question_choices`: the choices.
  - `video_question_keys`: the right answers. Only the teacher can read this
    table; students never can.
  - `video_answers`: one row per try, which can't be changed or deleted.
- **New columns:**
  - `videos`: tries per question, what a later right answer earns, show
    answer after, rewatch with answers. They default to the design's values.
  - `video_student_settings.extra_tries` (default 0).
  - `late_waivers.video_assignment_id`, so a late deduction on a video can
    be waived.
- **Course defaults** can now be kind `video`. New videos start from them.
  Replaced functions:
  - `builtin_course_defaults`;
  - `course_defaults_of`;
  - `clean_course_defaults`;
  - `new_video`.
  Their old cases are unchanged.
- **New teacher functions:**
  - add, edit, move and remove a question;
  - add from the bank;
  - save to the bank;
  - a student's extra tries.
  Each one checks that the caller teaches the class.
- **New student functions:**
  - `my_video_questions`: the questions without the right answers;
  - `answer_video_question`: grades on the server.
  Each checks that the student is in the period, the video is open, and
  they've watched up to the question (3 seconds of slack).
- **New view `video_gradebook_cells`:** the teacher's gradebook cells for
  videos. It works like the lab view.
- **Replaced, with videos added:**
  - `late_waived`, `set_late_waiver`;
  - `copy_video` (it copies questions and right answers, never students'
    answers);
  - `remove_video` (refused once anyone has answered);
  - `replace_video_link` (a video with questions can't become a Drive
    video);
  - `save_video_settings` (the new settings);
  - `my_video_assignments` (new columns at the end).
- **The database can go live before the code.** The V1 pages ignore the new
  columns, and nothing else reads the new tables.

## Decisions

1. **Video questions have their own tables,** apart from assessment
   questions.
   - "Pick from question bank" copies a bank question onto the video.
     Changing the copy never changes the bank, or the other way round.
   - "Save to question bank" adds an active bank question under the skill
     chosen. Practice can then use it.
   - Bank questions are multiple choice, so any active one under a skill
     of this class can be picked. Its explanation becomes the feedback after
     a wrong answer. The written answer (reflection) is new, and only for
     videos.
2. **Once a student has answered a question, these can't change until V3:**
   - its right answer, points, "counts toward the grade" and number of
     choices;
   - the video's "later try earns" setting.
   STEMwise says so plainly. V3 adds "Not applied yet: this changes N
   students' scores" with Apply. Wording and time can always change; they
   never change a score.
3. **Correctness comes from the current right answer,** not from a copy
   saved with each try. V3's "Apply to N scores" then needs no rewriting of
   answers.
4. **"Reached the question" has 3 seconds of slack.** Before sending an
   answer, the page saves the student's place first, so the server knows how
   far they got.
5. **The score shows as soon as they finish,** and each question shows right
   or not as they answer. That's what the design shows. The video has no
   "release results later" setting.
6. **Choices shuffle from the second try on,** in the same order each time
   for that try (so a reload doesn't reshuffle).
7. **The question editor has an explicit "Add question" / "Save changes"
   button,** like the test builder's question form, with "✓ Saved" beside
   it. A half-written question isn't worth saving. Moving markers on the
   timeline saves by itself, and shows in the header's saved pill.
8. **Google Drive videos can't have questions,** because STEMwise can't
   follow Drive's player.
9. **Extra tries for one student** are in the database (with tests) and
   refuse going below tries already used. **A student's own Due** was
   already in V1. Their screens come with V3's per-student detail on the
   Results tab, where the design puts them.
10. **Not graded until a graded question exists.** A video with only
    reflections, or only ungraded questions, stays "No grade" in the
    gradebook.
11. **The receipt says "Counts toward {category}".** The design's "already in
    your Grades" and "next due item" are left out: students have no Grades
    page yet, and Home already shows what's next.
12. **The gradebook's Video column links to the video's Results tab.**
13. **"Excused" is always off for now;** V3 adds Excuse.
14. **Points:** more than 0, up to 100, in steps of 0.5. Up to 50 questions
    per video.
15. **Fixed on the way (V1 bug, found in the full browser run):** after a
    reload, the player could start at 0:00 instead of the student's saved
    place. This happened when the clip was already loaded. It now waits a
    tick before seeking. The fix is on `unit-videos` too.

## Checks

All run on this branch with `unit-videos` merged in:

- typecheck, lint, build: clean.
- Unit tests: 452 of 452.
- Database suite: 357 of 357. This includes `video-questions.test.mjs`,
  which runs as the student: the answer key stays hidden before answering;
  an answer before reaching the question is refused; tries run out; skill
  status is never written.
- Browser suite, Chromium and WebKit: 302 passed, 15 skipped (the usual
  ones), none failed (46.5 min). It was run once after the "✓ Saved after
  Add question" fix, with no reruns.

## Hand test

(see the combined hand test in `docs/review/README.md`)
