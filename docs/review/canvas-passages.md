# Review: `canvas-passages` (K6)

Canvas import of passages (`docs/canvas-import-phase-2-design.md`, "Canvas
import of all three"). Branch from `shared-passages` (K5, not live yet),
with it merged in again before finishing. Its database change goes live
after K5's.

## Look at first

- **Text blocks aren't brought over.** K5 didn't build text blocks (a
  passage standing alone in an assessment), so a Canvas "Text (no
  question)" item that no question points to stays behind. The report
  says "Text without a question isn't brought over yet (N blocks of
  text)" on its quiz or skill. It is no longer listed with the questions
  left behind, since it isn't a question.
- **Pictures in passages stay as words.** K5's passages can't hold
  uploaded pictures yet. A picture in a Canvas passage becomes its
  description in square brackets, for example "[A cereal box]". A video
  or embedded page is left out. Either way the review says so for that
  skill or quiz. Your course has none of these.
- **A passage that is only a video can't come over, and nor can its
  questions.** In your course, one passage is just an embedded video. Its
  14 questions stay behind with "Its passage couldn't come over (it's
  missing, only a video, or too long)". A question about a passage never comes
  over without it.

## What's built

- **Passages come over.** A New Quizzes stimulus becomes a K5 passage.
  This covers stimuli in item banks and in quizzes. A stimulus is a
  "Text (no question)" item that other items name as their
  `parent_stimulus_item_ident`.
  - The passage goes in the same skill as its questions, and they link
    to it.
  - The passage keeps Canvas's title, or its first words if there is no
    title.
  - In an assessment, the passage goes in the assessment's own skill. K5
    shows it once before its run of questions.
- **A passage comes over if at least one of its questions does.** When
  only some can, the review says "Passage “The cereal box”: 2 of its 3
  questions came over." Each skill or quiz also says "N passages come
  over with their questions."
- **Passage text stays rich**, cleaned to the Question level:
  - Bold, lists, tables and links to other websites stay.
  - Canvas equation pictures become math.
  - Links into Canvas (`$CANVAS_…$`, `$WIKI_REFERENCE$`, course
    addresses, links with no website) keep their words without the
    link, with a review note.
  - Nothing that runs or loads stays (scripts, iframes, `on…`
    attributes).
- **Re-importing copies nothing twice.** Each passage brought over is
  remembered by its Canvas stimulus and its skill. A question about it
  that comes over later (for example, one added in Canvas) joins the
  passage already there.

Code:
- `lib/canvas-course/passage.ts` (new): reads a stimulus and cleans its
  HTML.
- `question.ts`: a question remembers its stimulus.
- `read-course.ts`: finds the stimuli in each bank and quiz and gives
  each question its passage.
- `plan.ts` and `report.ts`: the notes and their wording.
- Made-up fixtures (`passageFiles()` in
  `lib/canvas-course/test/made-up-course.ts`).

## Your course (the real file, read locally, never committed)

| | Before K6 | After K6 |
|---|---|---|
| Questions that come over (each counted once) | 2,226 | 2,257 |
| Passages | 0 | 10 |
| Questions in passages that come over | 0 | 31 |
| Questions left behind for their passage | 45 | 14 (one video-only passage) |
| Passages with some questions left behind | – | 8 (mostly essays) |
| Blocks of text without a question (counted, stay behind) | 18 "passages or text blocks" | 6 |
| Passage links into Canvas / pictures | – | 0 / 0 |

By batch: 2,115 after P2, 2,142 after K1 and K2, 2,226 after K4, and
2,257 after K6. Reading and planning the file took about 1.3–1.8 s on
this computer (about 1.3 s before K6). The import itself wasn't timed on
the real file: that needs the hosted database or the local dev database,
and this batch touches neither. `docs/canvas-course-import-plan.md` §7.2
has the same counts.

## Migration

`20270207120000_mastery_lab_canvas_passages.sql`:

- `canvas_links.kind` gains `'passage'`. The check is rebuilt with every
  kind the earlier batches added (`resource` and `syllabus` from R5
  too), so it is right in whatever order those go live. One catch: if R5
  went live *after* this, R5's migration would rebuild the check without
  `'passage'`. That can't happen in timestamp order (R5 is
  `20270127…`), and `db push` refuses an older migration after a newer
  one unless told to.
- New `private.import_question_passage(question, payload)`. It finds the
  passage brought over before, in the same skill (through `canvas_links`,
  keyed by the stimulus and the skill), or makes one with K5's
  `create_passage`. Then it links the question with `set_question_passage`.
  Both K5 functions check the teacher, the skill and the text again.
- `private.import_question_pictures` now also calls it. Every imported
  question already goes through that function (bank questions, a
  practice's own and an assessment's own), so the import's two big
  functions are unchanged.
- No new tables or policies. Both private functions have every grant
  revoked; they run only inside `import_course_item`, as the teacher.
- Nothing about stored answers, attempts, scores or grades changes, or
  how they are read.

**Can the database go first?** Yes, after K5's migration. The old code
never sends a passage, so the new step does nothing for it.

## Decisions

- **A question whose passage can't come over stays behind.** This
  happens when the passage is empty (only a video), too long, or not in
  the file. Without the passage the question doesn't make sense.
- **The same stimulus in two skills makes two passages** (for example, a
  bank and an assessment's own questions). Passages belong to one skill
  (K5).
- **Pictures become "[description]"**, and videos and embeds are left
  out, with a note, until passages can hold uploaded pictures.
- **Links into Canvas lose the link and keep the words.** These are
  Canvas placeholders, `/courses/…` addresses, `instructure.com` and
  links with no website. Other links stay and open in a new tab, as
  everywhere in rich text.
- **Text blocks are a note, not a skipped question.** "Text without a
  question isn't brought over yet (N blocks of text)" appears on the
  quiz or skill. They no longer count toward a quiz's question total.
- **Notes are quiet** (not "needs attention"). Nothing needs the
  teacher to act.
- **A passage with no title in Canvas** takes its first 60 characters,
  or "Passage".

## Checks

- Typecheck (`next typegen` + `tsc`): clean.
- Lint: clean.
- Unit tests: 617 of 617 pass. `course-import.test.ts` adds 4
  tests: passages in a bank, passages in a quiz, a missing passage, and
  HTML cleaning. Two earlier tests changed to the new wording: the text
  block note, and a passage question read alone now comes over.
- DB tests: `course-import.test.mjs` adds 2 tests, and the file passes
  20 of 20:
  - one passage per skill, shared by its questions; the assessment's
    own passage; re-importing makes no new passage, and a new question
    joins the old one; a student can't call the private step;
  - a passage the database refuses fails its item, and nothing is half
    made.
- Full DB suite: **490 of 490 pass** (after merging `shared-passages`).
- Browser: new spec 78 (lane c), import with passages. It checks the
  review notes, that the skill page groups the questions under the
  passage, and that importing again makes no second passage.
  - Its first run failed on the test itself: the bank and quiz aren't
    in a module, and their group starts folded. The spec now opens it.
  - Run 2 (78 with 45): spec 45 passed in both browsers, and so did
    spec 78 in WebKit. Spec 78 failed in Chromium: the test looked for
    the skill and the quiz by their names as page text, but the names
    sit in a text box. The page itself was right. The spec now finds
    them by their Import checkboxes (61c936b, f43f0a2).
  - Run 3 (78 alone): WebKit passed again; Chromium failed further on.
    After an import that reported 26 new questions, the skill page showed
    none. The report's line for that skill said "3 questions were already
    here".
  - **Cause, in the test data, not the app:** the made-up course numbered
    its questions with one shared counter. `madeUpCourse()` starts it
    again at q1, but the passage questions are built first. So on a test
    process's first import, seven passage questions had the same Canvas
    ids as the "Flour" bank's. The import treats a repeated Canvas id as
    the same question, which is right for real exports (Canvas ids are
    unique), and kept them as "already here". Which browser hit it
    depended on whether its test process had built a course before.
  - **Fix (c852de8):** the passage questions get their own ids (q901 on),
    whatever was built before. A new unit test fails without the fix and
    passes with it.
  - Run 4 (78 alone): the passage group now shows its questions. The test
    then stopped because each question's text shows twice in its row (the
    title, and the full text when opened). It now checks the first
    (6c870d7).
  - Unit tests: 618 of 618 (one new). Typecheck and lint: pass.
- Full browser suite (Chromium and WebKit, `npm run test:e2e`): **420 passed, 0 failed** (18 skipped, the same as every full run). Build: pass (the browser suite builds the app first).

## What's left

- **Text blocks** (a passage with no questions in an assessment) need
  K5's missing "text block" assessment item first.
- **Uploaded pictures in passages** need K5's passage pictures first.
  Then passage pictures can go through P2's upload path, like question
  pictures.
- **The one-quiz import** (`lib/canvas-qti.ts`, "Import questions from
  one quiz") doesn't read stimuli yet. As before K6, it brings a passage's
  questions without the passage.
- **Question, choice and explanation HTML** are still plain text in
  the import (as before). Only passages keep their rich text.

## Hand test

Use a Canvas course export with a New Quizzes stimulus (your course has
10). Or ask for the made-up one from the tests (`passageFiles()`).

1. Units → Import a Canvas course → pick the file. On the review, open a
   skill or quiz that has a passage. It should say "1 passage comes over
   with its questions." When some of its questions can't come over, it
   should also say "Passage “…”: N of its M questions came over." Check
   the wording reads naturally.
2. Find a quiz with text but no question. It should say "Text without a
   question isn't brought over yet (… of text)". That text shouldn't
   appear in the list of questions left behind.
3. Import. Open a skill that got a passage. The questions should sit
   under "Passage: <title>". Open **Edit passage**. Does the text look
   like it did in Canvas: paragraphs, bold, any table, any formula?
4. Open an assessment that has a passage. Preview it as a student. The
   passage should show once, before its questions.
5. In the review on a phone-width window, the passage notes should wrap
   and not run off the side.
6. Import the same file again. "New questions" should be 0, and each
   skill should still have each passage only once.
