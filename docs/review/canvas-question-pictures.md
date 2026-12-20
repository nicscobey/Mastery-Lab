# Review: Canvas import of pictures (P2)

Branch `canvas-question-pictures`, from `question-pictures` (P1), which is
from N3, N2 and N1. Design: `docs/number-and-picture-questions-design.md`,
"Canvas import of pictures". Queue item P2.

## What it does

Questions with pictures now come over in the Canvas course import (Units ›
Import a Canvas course). This covers pictures in the question, in answer
choices and in explanations, in multiple choice, true/false and number
questions.

1. **Reading:** the server turns each picture into a picture line in the
   question's text, and notes which file in the export it comes from. As
   before, only the small copy of the export (questions and settings) is
   uploaded.
2. **Review:** while the teacher looks over what will be made, the browser
   gets the pictures ready:
   - It takes just the picture files the chosen items use out of the
     export, which is still on the teacher's computer.
   - It shrinks each one as the question editor does, and uploads it.
   - The top of the page shows "Pictures: 212 of 240 ready", with "getting
     the rest. Keep this page open." while it works.
   - Import waits for the pictures ("Getting pictures ready…"). Nothing
     else waits.
3. **Import:** each question gets its pictures, checked as the editor's
   are. A question whose picture couldn't be used stays behind, and the
   report says how many and why.

Canvas's description of a picture (its alt text) becomes the picture's
description. Equation pictures still become text, as before.

## The real export

Re-running the real course with this branch:

| | Before (N3) | After (P2) |
|---|---|---|
| Questions that come over | 1,902 | **2,115** |
| Number questions among them | 238 | **271** |
| Questions with pictures among them | 0 | **213** (392 picture files, 20.3 MB in the export: 328 PNG, 64 JPEG) |
| Left behind for a picture | 223 ("pictures can't come over yet") | **10**: 9 have a picture that isn't a file in the export (a link to another website or to Canvas), 1 has two pictures in one answer choice |

Every one of the 392 files is in the export, and none is over 10 MB.

`docs/canvas-course-import-plan.md` §7.2 has these counts.

How long it takes on this computer:

- **Reading the export** (the server's part, from the small copy): about
  3 s with the computer busy (0.7 s for N3 on a quiet one).
- **Getting the 392 pictures ready** in Chromium (taking them out of the
  export and shrinking them, three at a time): **5 s**. The 20.3 MB of
  pictures became **2.9 MB** of WebP files, the largest 274 KB (the aim
  is under 300 KB). Uploading 2.9 MB adds a few seconds on a school
  connection. Not timed: the upload itself (it depends on the network)
  and Safari.

## Migration

`20270121120000_mastery_lab_canvas_question_pictures.sql`:

- **`course_imports.pictures`** (new column, `{}` by default): for each
  picture file the review got ready, where it was uploaded and its size,
  or why it can't be used ("missing" or "unusable").
- **`save_course_import_pictures(import, pictures)`** (new):
  - only the import's own teacher, and only while the import is being
    reviewed;
  - an uploaded file must be the teacher's own and already uploaded;
  - sizes must be whole numbers from 1 to 4000.
- **`import_course_item`** and **`import_canvas_questions`**: replaced
  (same as N3's, plus pictures):
  - each question with pictures gets them through `set_question_pictures`
    (P1), so the same checks run as in the editor;
  - a question whose picture file isn't ready stays behind, with a note
    on its item ("1 question stayed behind: its picture couldn't be
    used").
- Three small private helpers do that work.

**Can the database go first?** Yes. Today's import page never sends
pictures, and an import without pictures runs exactly as before. It needs
P1's migration first (the bucket and `set_question_pictures`).

## Decisions (where the design was silent)

1. **Picture ids come from the question's Canvas id** and the picture's
   place in it. Reading the same export twice gives the same plan.
2. **A picture that isn't a file in the export** (a link to another
   website or to Canvas) is known while reading. Its question stays
   behind there: "Its picture isn't in the export".
3. **A choice with more than one picture stays behind** ("Has an answer
   choice with more than one picture"). The editor keeps one picture per
   choice. A question with more than 20 pictures stays behind too (P1's
   limit). The real course has one of the first and none of the second.
4. **Explanation pictures come over.** An explanation with a video or a
   formula that can't be written as text is still left out, with its
   pictures, and the question still comes.
5. **Only the pictures of what's being imported are fetched.** That is
   the ticked items, plus the banks their quizzes draw from. Ticking
   another item fetches its pictures then.
6. **File names are matched loosely.** Canvas sometimes writes a name with
   different capital letters or accent encoding than the file in the
   export, so those still match.
7. **A picture the browser can't open or shrink** (or one over 10 MB) is
   "couldn't be used". Its questions stay behind, and the review says so
   right away: "1 picture couldn't be used, so its questions stay behind."
8. **A failed upload** (connection) shows "N pictures didn't upload. Check
   your connection, then Retry." Import waits; there's no "import without
   them", so nothing is lost silently.
9. **Closed or reloaded page:** the page asks for the file again: "Choose
   the same Canvas file to finish getting the pictures." Pictures already
   saved aren't redone. A file that has none of the missing pictures is
   refused: "None of the pictures are in that file. Choose the same Canvas
   file you uploaded."
10. **Progress is saved in batches of 20, and at the end,** so a reload
    loses at most the last few. Leaving while pictures are being got ready
    asks first, as the upload step does.
11. **One file used by several questions is uploaded once,** and those
    questions share it. A file is deleted only when nothing uses it (P1).
12. **Pictures uploaded for an import that's then canceled,** or for items
    then unticked, stay in the teacher's storage and count toward the
    1 GB. This is the same clean-up as P1's abandoned uploads (in the
    roadmap).
13. **Fail closed:** the database doesn't trust the page to wait. If
    Import were started some other way before a picture was ready, that
    question would stay behind ("couldn't be used"), never come without
    its picture.
14. **The single-quiz import** (Skills › Import from Canvas) doesn't bring
    pictures yet. Its questions with pictures still stay behind there,
    with the same reasons as before. Added to the roadmap.
15. **Wording:** the old reason "Has a picture: pictures can't come over
    yet" is now only for videos, sound and picture kinds Canvas keeps
    outside the text: "Has a video, sound or picture file STEMwise can't
    show".
16. **The made-up course in the tests** has an "oven" picture that isn't
    a real picture. Spec 45 now checks that it's reported as "couldn't be
    used". Flour shows 5 questions in review (4 come over), and 7
    questions (not 8) are listed as staying behind before the import.

## Checks

- Typecheck, lint, build: clean.
- Unit tests: 547 passed (the course-import tests updated for pictures,
  and new ones for reading pictures, export paths and picture ids).
- DB tests: 452 passed, including 2 new course-import tests (pictures are
  attached on import; a picture path that isn't the teacher's own, or an
  import not in review, is refused) and the catalog at 225 RPCs.
- Browser, the full suite (Chromium and WebKit): 391 passed, 1 failed.
  - The new spec `e2e/61-canvas-question-pictures.both.spec.ts` and the
    updated `45-course-import` passed in both browsers (23 tests).
  - **41 (lab speed) failed, and again on its rerun:** the titration lab
    drew 25 frames a second where the check wants 30. No lab code differs
    from `main` on this branch or the ones it's built on, and the
    computer's database VM was busy throughout. **Rerun 41 on a quiet
    computer before deploying.**

## Hand test

Use your real Canvas export (the .imscc file) and a new, empty test class.

1. In the test class, open **Units › Import a Canvas course** and choose
   the file. On the review page, the top should show "Pictures: … of …
   ready" counting up, with "getting the rest. Keep this page open." The
   Import button should say "Getting pictures ready…" until it's done.
2. Wait until it says all are ready (about 390). Does that take an
   acceptable time on your computer? Note roughly how long.
3. Reload the page. The count should stay where it was, and it shouldn't
   ask for the file (if it finished). If it hadn't finished, it should ask
   you to choose the same file, then carry on.
4. Click **Import**. When it's done, open a skill that had pictures in
   Canvas. The pictures should be in the questions, the right size, and
   sharp enough to read (labels on diagrams, small numbers).
5. Open a question whose answer choices are pictures. Each choice should
   show its picture.
6. Try one as a student (or with the student preview): the pictures
   should look the same, and an explanation's picture should show after
   answering.
7. In the import report, look for "stayed behind" notes. There should be
   none for pictures in your course, except the 10 listed above, which
   show under what stays in Canvas.
