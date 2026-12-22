# Review: pictures in unit-video questions

Branch `video-question-pictures`, from `6140837` (every earlier batch
merged). Roadmap: "New ideas (2026-12-19): pictures in questions", item
"Pictures in unit-video questions". It follows the question bank's pictures
(P1, `docs/review/question-pictures.md`) and replaces decision 7 of
`docs/review/video-number-answers.md` ("Questions with pictures can't be
added to a video yet").

## What it does

Video questions can have pictures, just like bank questions.

- **Teacher, "Video & questions"** (a video › + Add question, or a question
  on the timeline):
  - "Add picture" under the question and under "Feedback after a wrong
    answer". A picture can also be pasted or dragged into the text. Each
    picture has P1's card: "Describe it" (with "No description yet" until it
    has one), Retry, Replace, Remove, Move up/down.
  - Each choice has a small "Picture" button. A choice can be a picture with
    no words.
  - While a picture uploads, Save waits ("Not saved yet: a picture is still
    uploading…"); a failed upload says "Retry it or remove it".
  - The question list, the results page and "Pick from question bank" show
    words only ("(picture)" where a picture is), never the picture's code.
- **Pick from question bank** now adds questions with pictures. Their
  pictures come with them (the same files): the question's, the choices', and
  the explanation's (as the feedback's).
- **Save to question bank** takes the video question's pictures along (the
  feedback's become the explanation's).
- **Duplicate video** (and anything that copies a video) keeps every
  question's pictures.
- **Removing a question** removes its picture files, unless another question
  (bank or video) still uses them.
- **Student, while watching:** the question's and the choices' pictures
  show when the video stops at the question, keep their shape while
  loading, and open larger on a click or tap (Esc closes). The feedback's
  picture shows after a wrong try, with the feedback. The receipt's "Rewatch
  with answers" shows them too.

## Migration

`20270211120000_mastery_lab_video_question_pictures.sql`. Applied to the
local database only.

- **New table `video_question_pictures`**, with exactly the columns and
  checks of P1's `question_pictures` (question, picture id, place, file,
  width, height, description, size). Place is question, choice or feedback.
  RLS on; students and teachers can only read it, never write it directly.
- **Who can read a row** (`private.can_see_video_question_picture`):
  - the video's teacher;
  - a student in an active period of a live class the video is assigned
    to, where that period's copy is open (not closed, its opening time
    passed), the video isn't archived and its unit is shown: exactly who
    can watch it;
  - a feedback picture only once that student has a wrong try at that
    question (judged as `my_video_questions` judges it).
  - Anything it can't find means no (fails closed).
- **The bucket** (P1's `question-pictures`): two P1 functions are replaced,
  same signatures:
  - `can_see_question_picture_file`: a file can also be read through a
    video picture the reader may see;
  - `question_picture_unused`: a file is unused only when no bank **and**
    no video question uses it (only then can it be removed).
- **`set_video_question_pictures(question, pictures)`**: P1's
  `set_question_pictures` for a video question. The video's teacher only;
  at most 20 pictures; each marker in the text exactly once; a new file must
  be the teacher's own and already uploaded (its size read from storage).
  Returns the files nothing uses any more.
- **`video_question_picture_files(question)`**: a question's files, for the
  page to try removing after the question is removed (its teacher only;
  anyone else gets an empty list).
- **Replaced (same signatures):** `add_video_question_from_bank` (no
  "pictures" refusal; copies the bank pictures whose markers came over),
  `save_video_question_to_bank` (copies the pictures to the bank question,
  before it's activated), `private.copy_video` (copies picture rows).
- **Stored scores:** nothing reads answers, scores or grades differently.
  No existing video question has a marker, so no existing question changes.
- **Can the database go first?** Yes. The live code never reads the new
  table, the replaced functions keep their signatures, and the only change
  the live code could notice is that "Pick from question bank" now accepts a
  question with pictures. Until this code is live, such a question would
  show its picture's code ("[[picture:…]]") as text on the video, so push
  the database and the code together (same deploy), as usual.
- **Undo:** drop the table and the two new functions; put back the P1
  versions of the two bucket functions and the 20270131120000 /
  20270123120000 versions of the three replaced ones.

Spot check after pushing:

```sql
select count(*) from public.video_question_pictures;                          -- 0
select has_function_privilege('authenticated', 'public.set_video_question_pictures(uuid, jsonb)', 'execute'); -- true
select relrowsecurity from pg_class where relname = 'video_question_pictures'; -- true
```

## Decisions

1. **A table of its own, the same rules, the same bucket.** `question_pictures`
   rows belong to bank questions (its key points at `questions`), and its
   read rule is about practice and tests. A video question is a different
   table with different students, so it gets `video_question_pictures`:
   the same columns, the same checks in its save function, the same bucket,
   upload rule and 1 GB limit. The editor uses P1's upload hook and picture
   cards unchanged, and students get links the same way (made on the
   server, 4 hours). This was simpler and safer than widening
   `question_pictures` to point at two tables.
2. **Students see a video's pictures exactly when they can watch it**:
   assigned to their period, open, not archived, in a shown unit. A teacher
   who closes the period's copy, archives the video or hides the unit cuts
   the pictures off too.
3. **Feedback pictures wait for a wrong try**, as the feedback does (P1's
   explanation pictures wait for an answer). A right first try never sends
   them.
4. **Video question pictures aren't frozen once students have answered.**
   A video question's wording already changes at once and never changes a
   score; pictures follow the wording. (Bank questions freeze once dealt;
   that rule is unchanged.)
5. **A bank question's explanation becomes the video's feedback**, so its
   pictures go with it. When an explanation is longer than a video's
   feedback (2,000 letters), it's cut as before; a picture cut off with it
   doesn't come along.
6. **A choice's picture sits above its words**, set with the choice's
   "Picture" button, as in the question bank.
7. **When a bank question loses a picture that a video still uses**, the
   file stays (the bucket refuses to remove it). It's removed when the last
   question using it lets go of it.
8. **A picture uploaded and then abandoned** (the editor closed without
   saving) stays in storage, as in P1. The clean-up is already on the
   roadmap ("cleaning up unused picture files").
9. **The spec test lives in 62** (number answers in videos): spec numbers
   79 and up are being used by other batches right now, so it was extended
   rather than given a new number.
10. **An existing DB test changed on purpose:**
    `video-number-answers.test.mjs` checked that a bank question with
    pictures was refused. It now checks that the question comes with its
    picture; the new file `video-question-pictures.test.mjs` covers the
    rest.

## Checks

- Typecheck, lint: clean.
- Unit tests: 672 passed (5 new, in `lib/test/video-question-pictures.test.ts`).
- DB tests, full suite: 549 passed, 0 failed. The 6 new tests in
  `supabase/tests/video-question-pictures.test.mjs` run as the teacher,
  another teacher, a student in the assigned period, a student in a period
  it isn't assigned to, and a student of another class. They check that a
  feedback picture waits for a wrong try; that a video not open yet, a
  closed period, an archived video, a hidden unit and a removed student all
  get nothing; that a bank question's pictures come to a video and go back
  to the bank; that a copied video keeps them; that a file is removed only
  when nothing uses it; and that answers and scores read as before.
- Build: clean.
- Browser, while building: specs 45, 46 and 62 (with the two new picture tests) in Chromium and WebKit: "45 passed, 0 failed, 0 flaky".
- Full browser suite (Chromium and WebKit), run once on `roadmap-dec20`
  (U6 with all four roadmap branches merged in): 467 passed, 4 failed,
  0 flaky, 18 skipped (the usual ones), in 2,686 s. None of the four is
  about this work:
  - Spec 18 (the live view) and spec 21 after it: the known "spec 18 under
    heavy load" flake. The database saved Lena's return to full screen at
    once, but the message to the teacher's live view came late, so her row
    still said "Away" after 5 seconds (the page's 20-second refresh catches
    up). Spec 21 needs her to have submitted in spec 18.
  - Spec 41 (lab speed), both labs at 20 frames a second instead of 30:
    the computer was busy (load average 35).
  - Rerun once (specs 18, 21 and 41): 40 passed, 0 failed.

## Hand test

Use a class with a unit and a student in one period. Have two pictures
ready (a photo and a diagram).

1. Open a skill, **New question**, type a question, click **Add picture**
   and choose the photo, describe it, fill in the choices and **Save and
   activate**.
2. Open a video in that class (or add one). Click **+ Add question**, type a
   question, click **Add picture** under it and choose the diagram. You
   should see "Uploading…", then the picture with "No description yet". Type
   a description: the tag goes away.
3. Click **Picture** next to choice 2 and choose the photo. Under
   "Feedback after a wrong answer" type a sentence and add a picture. Mark
   choice 1 right and click **Add question**. The question list should show
   the words only, never "[[picture:".
4. Click **Pick from question bank**, choose the skill from step 1, tick its
   question and add it. Click its marker: its picture and description should
   be there. Move it a few seconds later and save.
5. Assign the video to the student's period. As the student, watch it. At
   each question the pictures should appear without the page jumping; a
   click opens one larger, Esc closes it.
6. Answer the first question wrong: the feedback and its picture should
   appear. Then answer right.
7. On a phone (or a narrow window), check the pictures fit beside the video
   and the larger view is readable.
