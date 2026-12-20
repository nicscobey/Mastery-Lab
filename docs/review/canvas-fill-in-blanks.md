# Review: `canvas-fill-in-blanks` (K4)

Canvas import of fill-in questions (`docs/canvas-import-phase-2-design.md`,
"Canvas import of all three"). Branch from `fill-in-blanks` (K3, not live
yet). Its database change goes live after K1's, K2's and K3's.

## Look at first

- **Classic quizzes' fill-in answers don't mind capitals here**, as they
  didn't in Canvas. New Quizzes' "Exact match" keeps capitals mattering
  (as in Canvas, and the design says so). Your course is all New Quizzes,
  so this only matters for other teachers' classic quizzes.
- **A classic "Short answer" question gets its one blank at the end of the
  question** (Canvas shows the box below it; STEMwise needs the blank in
  the text). The teacher can move it in the editor.

## What's built

- **Both imports** (the whole course, and "Import questions from one
  quiz") read every form Canvas writes for fill-in questions:
  - New Quizzes "Fill in multiple blanks", typed and dropdown, in one
    sentence or mixed. Each `[blank id]` in the text becomes a STEMwise
    blank, in place, numbered in the order they appear.
  - Classic "Fill in multiple blanks" and "Multiple dropdowns" (`[name]`
    markers).
  - Classic "Short answer" (one blank, no marker).
- **The rules, as the design's table says:**
  - Exact match: spelling must be exact; capitals must match (New Quizzes
    only, unless Canvas says to ignore them).
  - Close enough: one typo allowed, capitals don't matter. Canvas can allow
    more than one typo; STEMwise allows one, and the report says so for
    that question.
  - Contains: the answer contains the word.
  - Every accepted answer a plain number: a number blank (4 = 4.0).
  - Dropdowns: Canvas's options and its right option, shuffled for
    students.
- **Stays behind, with "Fill in the blanks: its blanks couldn't be read"**:
  a blank that isn't in the text (or is twice), text with a marker no blank
  answers, a dropdown with no right option or the same option twice, a rule
  STEMwise doesn't have (Canvas's "regular expression"), more than 20
  blanks, or text that already says "[blank 2]" itself. Underscore hints
  in the text ("_____ Al") are kept as text.
- **The one-quiz preview** shows "Fill in the blanks" and each blank's
  right answer ("Blank 2: ionic (a menu of 3)") instead of choices.
- **Importing the same file again copies nothing twice**: the course
  import by Canvas id, as before; the one-quiz import by the question's text
  and each blank's answers.
- The shared reader is `lib/canvas-blanks.ts` (the forms are described at
  its top). Made-up questions in each form are in
  `lib/canvas-course/test/made-up-course.ts` (`nqBlanks`, `classicBlanks`,
  `shortAnswer`); nothing comes from the real course.

**Existing questions, answers, attempts, scores and grades are read
exactly as before.**

## Your course (the real file, read locally, never committed)

Tally of the fill-in questions (counted once each; your course has only
New Quizzes "Fill in multiple blanks"):

| | |
|---|---|
| Questions | 85 (16 with dropdowns, 69 typed) |
| Typed questions whose every answer is a number | 44 |
| Blanks | 195: 158 typed, 37 dropdown |
| Blanks per question | 1: 41 · 2: 4 · 3: 22 · 4: 14 · 5 or more: 4 (most: 9) |
| Typed blanks' rules | exact 133, close enough 19 (one typo), contains 6 |
| Accepted answers per typed blank | 1 each |

Every blank's marker was found in its question's text.

Before and after K4, the whole-course import on your file:

| | Before | After |
|---|---|---|
| Questions that come over | 2,142 | 2,226 |
| Fill in the blanks | 0 | 84 (194 blanks, 36 of them dropdowns) |
| Fill-in questions left behind | 85 | 1 (it goes with a shared passage: K6) |

The other questions left behind are unchanged (hot spot 74, essay 37,
matching 27, questions with a passage 44 more, and a few others).
Reading the file took about 0.3 s for the small copy and 0.9 s to read and
plan (on this computer).

## Migration

`20270203120000_mastery_lab_canvas_fill_in_blanks.sql`: the course
import's two writers (`private.import_canvas_questions` for a bank's
questions, `public.import_course_item` for questions typed into a quiz)
each gain a branch for Fill in the blanks, through K3's
`create_blanks_question` and `create_test_blanks_question`, which check
every blank again. A question whose blanks don't match its text is refused
there, so its item fails and nothing of it stays (as with any bad question).
No new tables or functions; grants carry over.

**Can the database go first?** Yes, after K3's migration. The old code
never sends a question with blanks.

## Decisions

1. Classic quizzes' answers don't mind capitals (see "Look at first").
2. A classic Short answer's blank goes at the end of the question.
3. "Close enough" with more than one typo comes over as one typo allowed,
   with a note on the question, rather than staying behind.
4. Number-only answers become number blanks whatever Canvas's rule was
   ("contains 4" and "4 with a typo" both mean 4).
5. Canvas's "regular expression" rule stays behind: STEMwise has no such
   check, and guessing would mark students wrong.
6. Dropdowns are shuffled for students, as STEMwise's default.
7. Points carry over as before; tests give part points (K3).

## Checks

- Typecheck (`npx next typegen && npx tsc --noEmit`): clean.
- Lint (full): clean.
- Unit tests (full): 609 pass, 0 fail.
- Build: pass.
- DB suite (full): 482 pass, 0 fail (includes the new "Fill in the
  blanks (K4)" course-import test).
- Browser specs 74 and 59, Chromium and WebKit: spec 59 passed in both on the first run; spec 74
  failed in both the first time because the test read the preview
  before opening its collapsed "Preview the 5 questions" section. The
  test now opens it first (same checks); rerun: 7 passed, 0 failed.
- Full browser suite (Chromium and WebKit): 415 passed, 0 failed, 0 flaky,
  18 skipped.
- `fill-in-blanks` merged in again before finishing (it brought only K3's review doc; nothing to rerun).

## Hand test

1. In a class, open **Import questions from one quiz** and choose a quiz
   exported from New Quizzes that has a fill-in question. The preview shows
   "Fill in the blanks" and "Blank 1: …" for each blank. Does the question
   text read naturally with "[blank 1]" in it?
2. Import into a new skill. Open the skill and the question: the blanks sit
   in the sentence, each with its right answer, and dropdowns list
   Canvas's options with the right one ticked.
3. **Try it** on one with a "close enough" blank: one typo is accepted,
   two aren't.
4. Import the same quiz into the same skill again: "already in this skill,
   so not imported again" with the same count.
5. Import your whole course (**Import a Canvas course**). In the review,
   the fill-in questions are no longer listed under "STEMwise doesn't have
   this kind of question yet". After importing, open a skill that had
   balancing questions: the numbers are number blanks ("Checked as a
   number").
6. Practice one as a student: blanks inside the sentence, "Check answer",
   and "2 of 3 blanks are right" when one is wrong.
7. Put one on a test, answer 2 of 3 blanks right, and check the score shows
   part points.
