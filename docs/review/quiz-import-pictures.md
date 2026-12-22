# Review: pictures in the single-quiz Canvas import

Branch `quiz-import-pictures`, from `6140837` (every earlier batch merged).
Roadmap: "New ideas (2026-12-19): pictures in questions", the single-quiz
import item. It finishes what P2 left out (P2's decision 14,
`docs/review/canvas-question-pictures.md`).

## What it does

Questions with pictures now come over in **Skills › Import from Canvas**
(one quiz's .zip), the way they already do in the course import (P2):
pictures in the question, in answer choices and in the explanation, for
multiple choice, true/false, all that apply, number and fill-in-the-blank
questions.

1. **Reading.** Each question is now read by the course import's reader
   (`lib/canvas-course/question.ts`), so both imports bring the same
   questions the same way. A picture becomes a picture line in the text,
   and the question notes which file in the .zip it comes from. A
   picture that isn't in the file (a link to Canvas or another website)
   is known at once: that question stays behind, "Its picture isn't in
   the export".
2. **Preview.** While the teacher looks over the questions, the browser
   gets the pictures ready with P2's code (`lib/canvas-course/import-pictures.ts`
   and P2's `useImportPictures`). It takes each picture out of the .zip,
   which stays on the teacher's computer, shrinks it as the editor does,
   and uploads it. The page shows P2's line, "Pictures: 3 of 4 ready ·
   getting the rest. Keep this page open." Each picture shows in the
   preview as a box with its description ("Picture: A small oven").
   - The Import button says "Getting pictures ready…" until they're done.
   - A failed upload: "1 picture didn't upload. Check your connection,
     then Retry."
   - A picture the browser can't open: "1 picture couldn't be used, so
     its questions stay behind." Those questions move to the skipped
     list, "Its picture couldn't be used", and the counts change.
3. **Import.** Each question is made as before, still a draft, and then
   gets its pictures through `set_question_pictures` (P1), the editor's
   own checks. Then it's made active if the teacher chose that.

## The real export

The real course export, read by the single-quiz reader (all its quizzes and
banks in one go, counts only):

| | Before | After |
|---|---|---|
| Questions with pictures that come over | 0 (every question with a picture stayed behind) | **215** (394 picture files) |
| Left behind for a picture | every one | **10**: 9 have a picture that isn't in the export, 1 has two pictures in one answer choice (the same 10 as P2) |

All questions that come over from the whole export: 2,271 (168 stay behind,
none of them for a picture except the 10 above).

## Migration

None. The database already has everything (P1's `set_question_pictures`
and the bucket's rules). **Can the database go first?** Nothing to push.

## Decisions (where the design was silent)

1. **One reader for both imports.** The single-quiz import used its own
   older reader. It now uses the course import's, so pictures (and
   everything else) come the same way, and the reader has unit tests.
   What else changed because of it:
   - **Equation pictures become text** (as in the course import) instead
     of the question staying behind.
   - **An explanation that's too long** is left out and the question still
     comes, with a "Check after importing" note. Before, the question
     stayed behind.
   - **An explanation with a video or a formula that can't be written as
     text** is left out whole (with the same note), as in the course
     import, because half of it could mislead. Before, its words came
     without the video or formula.
   - The reasons on the skipped list keep this page's wording where they
     existed ("Its right answer couldn't be read", "Essay questions aren't
     supported yet"); new ones use the course import's ("Its picture isn't
     in the export", "Has an answer choice with more than one picture",
     "Has more than 20 pictures").
   - Answer choices are still always shuffled, as before on this page.
2. **Pictures are got ready during the preview, as in P2,** so Import isn't
   slowed and a picture that can't be used is known before importing.
   There's no saved import on this page, so nothing is kept over a reload:
   a reload means choosing the file again (as before this change).
3. **Only the chosen set of questions' pictures are fetched.** Choosing
   another set in the same file fetches its pictures then; ones already
   done aren't redone.
4. **Pictures nobody uses are removed after the import.** Pictures
   uploaded for questions that were already in the skill (so not imported
   again), or that were refused, are removed when the import finishes.
   The bucket's own rule removes only files no question uses. Pictures got
   ready for a preview the teacher then leaves stay in their storage, as
   in P2 (decision 12 there; the clean-up is on the roadmap).
5. **Fail closed.** The server checks every picture before saving: it must
   be in the teacher's own folder, and there must be exactly one for each
   picture line. If the pictures can't be attached, the just-made draft
   is removed and listed under "These couldn't be imported: Its picture
   couldn't be used". A question never comes without its picture.
6. **Importing the same file twice makes no copies.** Picture ids come
   from the question's Canvas id (P2's rule), so the same file gives the
   same text, and the duplicate check still works. It also matches a
   question brought by the course import from the same Canvas question.
7. **The spec.** No new spec number: the tests are added to
   `e2e/61-canvas-question-pictures.both.spec.ts` (Canvas pictures), which
   runs in Chromium and WebKit.
8. **Page wording.** The page's intro said questions with images are
   skipped. It now says "Bring in multiple-choice, true/false,
   all-that-apply, number and fill-in-the-blank questions, with their
   pictures, from a Canvas New Quizzes export. Other kinds of question are
   listed and skipped." The help under the file box now says "only the
   questions you import, and their pictures, are sent."

## Checks

- Typecheck, lint: clean.
- Unit tests: 677 passed, including 10 new ones for the single-quiz reader
  (`lib/test/canvas-qti.test.ts`: pictures in question, choices and
  explanation; same ids on a second reading; loose file names; missing and
  outside pictures; two pictures in a choice; number question with a
  picture; equation as text; skip wording).
- Build: clean.
- DB tests, full suite: 543 passed. No database change, so no new DB tests.
- Browser, changed specs only:
  - `61-canvas-question-pictures` (Chromium and WebKit): 15 passed, with
    the two new single-quiz tests. Its first run failed both new tests on
    a test mistake: the made-up quiz was built twice, and the made-up
    questions get new Canvas ids each time, so the second file wasn't "the
    same file". Fixed by building it once; then it passed.
  - `59-canvas-number-import` and `74-canvas-blanks-import` (single-quiz
    import, now on the shared reader): passed.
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

Use a New Quiz in Canvas that has pictures (in a question and in an answer
choice), exported with Build › Exports › Create Export.

1. In a test class, open **Skills › Import from Canvas** and choose the
   .zip. Under the counts you should see "Pictures: … of … ready" count up,
   and the Import button should say "Getting pictures ready…" until it's
   done. Did it take an acceptable time?
2. Open **Preview the … questions to import**. Each picture should show as
   a box saying "Picture" and its description, in the right place (in the
   question, a choice or the feedback).
3. Import into a new skill, as drafts. Open the skill: the pictures should
   be in the questions, the right size, and sharp enough to read.
4. Open a question whose choices are pictures in the editor: each choice
   should have its picture, and saving it should work as usual.
5. Import the same file into the same skill again: it should say they're
   all already in the skill, and the skill should have no copies.
