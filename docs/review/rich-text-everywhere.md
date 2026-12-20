# Review: `rich-text-everywhere` (R1b)

Rich text everywhere teachers write for students
(`docs/resources-design.md` §1a). Built on `full-editor` (R1) with
`video-number-answers` (N1–N4, P1–P2) merged in, so it goes live after
both. `grader-student-view` (G1–G2) is **not** in this branch: what it adds
(hand-in instructions, grader comments) moves to the editor in R1c (queue).

## What's built

- **Question bank and test builder.** The question, the explanation
  (Question level) and each choice (Short level, one line, toolbar shown
  while typing in it) use the one editor: bold, italics, sub/superscript,
  math (KaTeX, chemistry too), tables, boxes, colors, lists, links and
  embeds. Pictures from P1 are now **picture nodes in the text**, holding
  the same picture id: "Add picture" under the box, the editor's Picture
  button, "/" picture, paste and drag all upload through P1's storage, and
  each picture keeps its card under the box (Describe it, Retry, Replace,
  Remove, move up/down).
- **Unit-video questions.** The question, each choice and the feedback
  after a wrong answer use the editor too (same levels).
- **Everywhere students see them:** practice, review practice, the test
  sitting (secure mode too), the attempt and results pages, the review
  once answers are shown, printed tests and keys, the question bank and
  its previews, and the unit-video player, its result and its "rewatch
  with answers" list. Math is drawn, tables and boxes look as typed.
- **Nothing stored is rewritten.** Each text keeps its plain column, and a
  new `*_html` column sits beside it. A question written before R1b shows
  exactly as it always did and becomes rich text the first time a teacher
  saves it in the editor, with the same words, lines and pictures.
- **Answer checking and scores never read rich text.** They read the same
  keys and choices as before (DB tests check a student's practice answer
  is scored the same with rich text present).
- **`lib/student-text.ts`:** every teacher-written, student-facing text with
  its level, or the reason it stays plain. A unit test fails when a
  migration adds a `*_html` column that isn't listed.
- **The queue** now opens with: any batch adding student-facing teacher
  text uses the editor at the §1a level and adds its column to that list.

## Migration

`20270123120000_mastery_lab_rich_questions.sql` (one, undoable: it only
adds nullable columns and replaces functions):

- New nullable columns, each with a length check: `questions.prompt_html`
  (50,000), `question_choices.body_html` (5,000),
  `question_answer_keys.explanation_html` (50,000),
  `video_questions.prompt_html` (50,000) and `feedback_html` (20,000),
  `video_question_choices.body_html` (5,000),
  `grade_overrides.student_explanation_html` (5,000; for R1c, unused yet).
- The freeze rule (a question students have answered can't change its
  words) now covers `prompt_html` too.
- `set_question_rich_text` and `set_video_question_rich_text`: security
  definer, `search_path = ''`, owner only (another teacher, a student and
  signed-out are refused), grant to `authenticated` only. They save the
  rich text after the existing save writes the words. Choices by
  position; if the number of choices changed in between: "the choices
  changed while saving. Save again".
- Copies keep their formatting: a trigger fills the rich text from the
  question it was copied or revised from when the words are the same
  (copy a skill, duplicate, copy a course, a revised question). Copying a
  video, adding a bank question to a video and saving a video question to
  the bank carry it too.
- The readers return the rich keys beside the plain ones: practice cards
  and attempts, the assessment paper, results, the video player
  (feedback only after a wrong try, as before), and the practice answer
  (the explanation, only after answering, as before).

**Can the database go first?** Yes. Old code never writes the new
columns and ignores the new keys. Spot check after pushing:

```sql
select count(*) filter (where prompt_html is not null) as rich_questions,
       count(*) as questions
  from public.questions;
select has_function_privilege('anon', 'public.set_question_rich_text(uuid, text, text, text[])', 'execute') as anon_can;
```

Expect `rich_questions` 0 and `anon_can` false.

## Decisions

1. **Plain beside rich, plain worked out on the server.** The plain text
   (words, math as its LaTeX, each picture as its own `[[picture:<id>]]`
   line) is always made from the rich text when saving, never typed
   separately. CSV export, the import's duplicate check, Canvas sync and
   anything that wants words only keep reading the plain columns, so they
   need no change.
2. **Pictures stay P1's.** The marker lines stay in the plain text, so
   P1's picture save, the explanation-picture gating, the freeze rule and
   the signed links made on the server all work unchanged (their tests
   pass as they were).
3. **The formatting saves just after the words.** If that second step
   fails, the words are saved and the page says: "Saved, but not its
   formatting (math, tables, bold…): … Save again to add it." A new video
   question still opens, with that message as its toast.
4. **Too long:** a question, explanation or choice whose rich text is
   over its limit says which one and to shorten it, and nothing is saved.
5. **Skill and review descriptions stay plain.** No screen shows them to
   students (review practice shows its instructions, which are Full since
   R1).
6. **The note a student sees with a changed grade stays plain for now.**
   It's a one-line field in the form that changes a grade; moving it means
   changing `override_grade`, which writes grades. Its column is ready;
   it moves with the grader line in R1c.
7. **Number answers' units and right answers stay plain:** they're
   compared with what students type.
8. **The video's note (`videos.note`) stays plain:** a one-line note under
   the video. Listed in `lib/student-text.ts` with that reason.
9. **Teacher-only lists show plain text:** the video's question list and
   its Results rows show the question's words (math as LaTeX), one line
   each.
10. **Choices are one line** (Enter does nothing) with the toolbar shown
    only while typing in that choice, so a question with six choices stays
    short on screen.
11. **The explanation's label is "Explanation (optional)"** with "Shown to
    students after they answer." under it, as before.

### What I searched for

Every place a teacher types something students read: question text,
choices and explanations (bank, test builder, import), unit-video
questions, choices, feedback and note, practice and assessment
instructions (R1), skill and review descriptions, grade-change notes,
hand-in instructions and grader comments (on the grader line, not here),
number-answer units, class and item titles (stay plain). Recorded in
`lib/student-text.ts`.

## Checks

- Typecheck, lint, build: pass.
- Unit tests: 587 passed. Database tests: 465 passed.
- While building, the changed specs (`--changed` and named runs) found
  four real problems, all fixed: the formatting toolbar had the same name as
  its box (screen readers heard "Question" twice), a crash in the choice
  editor (Short level has no tables), the choice toolbar pushed the page
  down when it appeared, and a picture in rich text wasn't a button.
- Full browser suite (Chromium and WebKit): **405 passed, 1 failed**, 18
  skipped. The failure is spec 41 (titration draws 30+ frames a second):
  24 frames a second while the machine was busy. Rerun once on its own:
  24 again, but a typecheck of the next batch was running at the same
  time, so it wasn't a quiet run. This batch doesn't touch the labs.
  **Spec 41 needs a quiet rerun** (also noted for G2).

## Hand test

1. Open a skill's question bank and **+ New question**. Type a question,
   press **Math** and add `\frac{n}{V}`. It's drawn in the box.
2. In choice A type `H2O`, select the 2 and press **sub**. The toolbar for
   a choice shows only while you're typing in it. Does that feel right?
3. Press **Add picture** under the question and pick a photo; describe it
   in its card. Save and activate. In the bank, open the question: the
   math, the subscript and the picture all show.
4. Open an older question (written before today) and edit it. It looks
   exactly as before. Save without changes: nothing about it changes.
5. As a student, practice that skill: math and the subscript look the same
   as in the bank, and the explanation shows after answering.
6. Print a test with that question, with its answer key. The math and the
   subscript print cleanly.
7. In a unit video, add a question with math in it and bold feedback.
   As a student, answer it wrong: the bold feedback shows; the question's
   math is drawn while the video is paused.
8. At phone width, open the question editor: the toolbar wraps and every
   choice fits.
