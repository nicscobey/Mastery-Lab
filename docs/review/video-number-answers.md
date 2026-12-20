# Review: number answers in unit videos (N4)

Branch `video-number-answers`, from `canvas-question-pictures` (P2), which
already holds `unit-video-results` and N1–N3 and P1. Design:
`docs/number-and-picture-questions-design.md`, "Part 3. Unit videos". Queue
item N4.

## What it does

A question on a unit video can now be a **Number** question, as in the
question bank:

- **Teacher:** in "Video & questions", a new question's "Kind of question"
  is Multiple choice | **Number** | Written answer. Number shows the
  question bank's number fields: the right answer, how close counts (with
  the real window), other right answers, significant figures, units and
  "Try it". Points, "Counts toward the grade", the rewatch start and
  feedback work as for multiple choice. The list says "Number · 2 points".
- **Student:** the video stops at it. The bank's number boxes (the number,
  an optional "× 10^", units when asked) say "You entered: 0.25 M" before
  checking. A wrong try shows the bank's hint ("Your number is right. Check
  your significant figures." / "…your units." / "Not quite."), what they
  entered, and the teacher's feedback. Then "Rewatch 0:00–0:03" or "Try
  again now" (the boxes keep what they typed, so they can fix it). After
  the last try, "The right answer: 0.250 M" if the teacher shows answers.
  The receipt and "Rewatch with answers" show it too.
- **Scores:** tries, extra tries, later-try credit and "not graded" work as
  for multiple choice. The server checks every try with the same function
  as the question bank (`private.check_number_spec`).
- **Results:** each number question shows "% right on the first try" and
  the **most common wrong answer, grouped by value**: 0.25 M, 0.2500 M and
  2.5 × 10⁻¹ M count as one answer; 0.25 mL is a different one. A
  student's detail lists each try's number and unit.
- **Question bank:** "Pick from question bank" now adds number questions
  (their key comes along), and "Save to question bank" saves a number
  question as a number question. Duplicating a video copies number keys.

## Migration

`20270122120000_mastery_lab_video_number_answers.sql`. Applied to the
local database only.

- `video_questions.kind` allows `'number'`; graded is allowed for choice
  or number (written answers stay ungraded).
- New table `video_question_number_keys` (question, teacher, the key as
  JSON in the editor's form). RLS: only the teacher who owns it can read
  it; students and other teachers see no rows. No one can write it
  directly; only the RPCs do.
- `video_answers` gains `typed_unit` and `off_part` (null on every
  existing row). A number try's number goes in `text_answer` (the plain
  form, at most 100 characters, as the bank stores it).
- New RPC `answer_video_number_question` (a student's try): same checks as
  `answer_video_question` (their open video, watched up to it, tries left,
  one at a time). Fails closed: a number question without its key refuses
  ("This question isn't ready yet. Tell your teacher.") and saves nothing.
- Replaced (same signatures): `check_video_question`, `add_video_question`,
  `update_video_question`, `add_video_question_from_bank`,
  `save_video_question_to_bank`, `copy_video`, `video_question_for_student`,
  `answer_video_question`, `video_scores`, `video_is_graded`. For choice and
  written questions they behave exactly as before.
- New private helpers `video_number_check_spec`, `video_number_shown`
  (execute revoked from everyone).
- **Stored scores:** no existing answer, score or grade is read
  differently. Existing questions are choice or written, and every changed
  line only adds the number case.
- **Can the database go first?** Yes. The old code never sends `'number'`
  and every old RPC keeps its signature and behavior.
- **Undo:** drop the new table, function and columns, and put the two
  constraints back (only after deleting any number questions).

Spot check after pushing:

```sql
select conname, pg_get_constraintdef(oid) from pg_constraint
 where conname in ('video_questions_kind_check', 'video_questions_reflection_ungraded');
select count(*) from public.video_question_number_keys;            -- 0
select count(*) from public.video_answers where off_part is not null; -- 0
```

## Decisions

1. **Once students have answered a number question, its right answer
   can't change.** The editor shows the key read-only with "Students have
   answered, so the right answer stays. To change it, add a new question."
   (the server refuses too). Multiple choice lets a new right answer wait
   as "Not applied yet" and re-scores from the choice each student picked;
   a number try was checked against the key with its window, sig figs and
   units, so re-checking every stored try against a new key would change
   stored results in ways that are hard to show. Points and "Counts toward
   the grade" still wait as "Not applied yet", as for multiple choice.
2. **A number try is right as it was checked** (`video_answers.correct`),
   because the key can't change afterwards (1).
3. **"Try again now" keeps what they typed** in the number boxes, so a
   student told "check your significant figures" fixes the number instead
   of typing it all again. (Multiple choice clears the pick, since the
   choices move.)
4. **The right answer shown** is the first accepted answer and its unit
   ("0.250 M", or "between 2 and 3 M"), never the window or the other
   accepted answers, as in the question bank. It shows under the same
   rules as a choice question's right answer (after the last try when the
   teacher shows answers; with "Rewatch with answers" once finished).
5. **The units box is ignored when the question asks no units:** nothing
   is stored for it.
6. **Most common wrong answer** groups by exact value and the unit as
   typed (trimmed). It's shown as the first student typed it. Units aren't
   merged by meaning (M and mol/L stay apart): the teacher sees what
   students actually wrote.
7. **Pictures:** video questions still have no pictures. A bank question
   with pictures can't be added to a video ("Questions with pictures can't
   be added to a video yet."), because its picture markers would show as
   text. Pictures in video questions are on the roadmap. (P1's review said
   N4 would cover them; the queue's N4 didn't, so it's left for a later
   batch.)
8. **The Number fields are the question bank's own** (`NumberAnswerFields`),
   with one addition: an `onChange` so the video editor, which keeps its own
   state rather than a form, hears each change. The bank editor is
   unchanged.
9. **Answering goes through a new RPC** (`answer_video_number_question`)
   rather than new arguments on `answer_video_question`, so the existing
   function keeps its signature and the old code keeps working while the
   database goes first.

## Checks

- Typecheck, lint, build: clean.
- Unit tests: 552 passed. DB suite: 459 passed.
- Browser, while building: specs 62, 45, 46 and 57, 30 passed in Chromium and WebKit.
- Full browser suite (`npm run test:e2e`, with `main` and P2 merged in):
  "Full suite: 398 passed, 0 failed, 0 flaky, 18 skipped, 0 didn't run, in 1649 s."
  The 18 skipped are the suite's own browser-only skips, as on `main`.
  Spec 41 (lab speed), which failed on the P1 and P2 runs at about 25 frames
  a second, passed this time.

## Hand test

Use a class with a unit and a student in one period. Each step says what
you should see.

1. Units › a unit › **+ Add to unit › Video here**, paste a video link, add
   it. Click **+ Add question**. Under "Kind of question" choose
   **Number**. You see the same number fields as the question bank:
   "Right answer", "How close", "Significant figures", "Units", "Try it".
2. Type the question, right answer **0.250**, keep "Within a %" at 1,
   choose **Must have…** significant figures (it fills in 3), **Students
   type units**, unit **M**. In "Try it" type **0.25 M**: it says "✗ Your
   number is right. Check your significant figures." Save. The list says
   "Number · 1 point".
3. Assign the video to the period. As the student, watch it: the video
   stops at the question with "Your answer", "× 10^" and "Units" boxes.
   Type **0.25** and **M**: under the boxes, "You entered: 0.25 M".
4. Click **Check answer**. You see "Your number is right. Check your
   significant figures.", "You entered: 0.25 M" and your feedback.
   Does it read clearly on a phone too?
5. Click **Try again now**: the boxes still say 0.25 and M. Change it to
   **0.250** and check: "✓ Right!". Keep watching to the end: the receipt
   says "Right on try 2".
6. As the teacher, open the video's **Results**: the question shows "0%
   right on the first try" and "most common wrong answer: 0.25 M (1)".
7. Back on **Video & questions**, click the question: it says the student
   answered, and the right answer shows as a line of text that can't be
   edited, with the note about adding a new question. Is that clear?
8. **Pick from question bank** on a skill with a number question: it's
   marked "(Number)" and adds with its answer.
