# Review: `shared-passages` (K5)

Shared passages (`docs/canvas-import-phase-2-design.md`, step 3). Branch
from `canvas-fill-in-blanks` (K4, not live yet), with it merged in again
before finishing. Its database change goes live after K1–K4's.

## Look at first

- **Text blocks are not built.** The design's "+ Text block" (a passage
  with no questions, standing alone in an assessment) needs a new kind of
  assessment item. Assessment items today are only questions and random
  blocks, each with points, and scores add them up. A third kind touches
  how assessments are scored and read, so it's left for its own batch
  rather than squeezed in here. In an assessment, a question's passage
  comes with it automatically (see below), which covers the main use.
- **Passages can't have uploaded pictures yet.** Uploaded pictures live in
  `question_pictures`, which is keyed by question. A passage's own
  pictures need that table reshaped (or a sibling table). The passage
  editor is the Question level without uploads for now: text, tables,
  math, lists, links (and the editor's picture-from-a-link, as in other
  fields without uploads). K6 (Canvas stimulus import) will need uploads.
- **Editing a passage students have seen makes a new version.** Questions
  nobody has been given move to the new version; questions students
  answered keep the old one, so their answers still show the passage they
  read. The title (teacher-only) can always change. The edit page says so
  before saving.

## What's built

- **Skill page.** "+ New passage" beside Import and New question. Each
  passage is a header ("Passage: Balloon in the freezer") with its
  questions listed under it, indented, then the questions on their own.
  The header has **Edit passage** and **+ Add a question about it**.
  Numbering runs on through the groups. An earlier version of a passage
  shows only while one of its questions is in the list, marked "(earlier
  version, kept for answers students gave)".
- **Passage page** (new and edit): Title (only the teacher sees it; kept
  when a save is refused) and
  the passage in the one editor at the Question level. **Save passage**,
  **Save and add a question** (opens a new question with the passage
  already chosen), Cancel. Delete passage only while nobody has been
  given it ("Its questions stay in the skill, on their own").
- **Question editor.** A **Passage** choice (None, or the skill's
  passages) when the skill has any. Every answer type saves it. Moving a
  question to another skill takes it out of its passage (the editor says
  so).
- **Practice.** The passage sits above the card every time, in a soft
  box. Long passages (over about 1,200 characters, or any table) fold to
  a few lines with **Show the whole passage**. Tables scroll sideways.
  The cards answered so far show it too (folded).
- **Tests.** All on one page: the passage shows once, before its run of
  questions, with "Questions 3–5 are about this passage.", and each of
  its questions has a **Back to the passage** link. One at a time: the
  passage shows above every one of its questions.
- **Shuffled tests keep a passage's questions together,** in their own
  order (migration below). The teacher's preview does the same.
- **Review, results and print.** The student's review, the teacher's view
  of a student's paper and the printed paper show the passage once before
  its run (printed whole, with a rule down the side).
- **Test builder.** A question with a passage says "With its passage:
  <title>" (and "with its passage: …" in the picker), so the teacher knows
  what comes along.
- **Copies.** Duplicating a question to revise it keeps its passage.
  Copying a skill to another class copies each passage once, and the
  copied questions share the copy.

## Migration

`20270205120000_mastery_lab_shared_passages.sql`:

1. **`question_passages`** table: teacher, skill (`objective_id`), title
   (1–200), body HTML (Question level) and its plain text, `revised_from_id`
   and `copied_from_id`, timestamps. RLS on; students and teachers can only
   `select` (every write is a function). New column **`questions.passage_id`**
   (null for every existing question), with a foreign key that makes a
   question's passage be in its own skill.
2. **Who can read a passage**: its teacher, or a student who was given one
   of its questions (a practice card or a test paper), the same rule as
   question pictures. `passages_for_questions(ids)` returns the passages
   of questions the caller may read (500 at a time).
3. **Freeze**: once one of its questions has been given to a student, a
   passage's text can't change (55000) and an issued question can't leave
   or change its passage. Its title can.
4. **Copies**: a trigger on new questions with `revised_from_id` or
   `copied_from_id` keeps the passage (same skill) or makes/reuses one copy
   in the new skill.
5. **Teacher functions**: `create_passage`, `update_passage`,
   `revise_passage` (new version; moves the unissued questions to it),
   `delete_passage` (refused once given), `set_question_passage`. Each
   checks the passage and skill are the caller's; archived skills are
   refused.
6. **Grants**: execute to `authenticated` only for the six functions and
   the two read checks; revoked from public, anon and service_role.
7. **`private.build_assessment_paper`** replaced: identical except that,
   when questions are shuffled, questions sharing a passage are shuffled
   as one group in their own order. A question with no passage is a group
   of one, so tests without passages shuffle exactly as before. Only new
   papers; papers already dealt are not touched.

**Stored data.** No existing answers, attempts, scores or grades are read
differently. Existing questions get `passage_id = null` and behave as
before. The only behavior change for existing tests is #7, which affects
the order of new papers only when a test has passages.

**Can the database go first?** Yes, after K1–K4's migrations. The old code
never reads `passage_id` or the new table, and #7 gives the same papers
when no question has a passage (no passages can exist until the code is
live).

## Decisions

1. **Passages come with their questions** in assessments, worked out from
   each question's `passage_id`, rather than as their own items. This
   keeps assessment items and scoring as they are. Text blocks are left
   for later (above).
2. **A revised passage is a copy** (`revised_from_id`), like revised
   questions (I6). Saving a changed passage that students have seen
   revises it first, then saves the text on the copy, in one step for the
   teacher.
3. **Students only reach passages through `passages_for_questions`** and
   the read policy. Both use the same check as prompt pictures (the
   question was dealt to them in practice or on a test paper).
4. **"Long"** is over 1,200 characters of text, or any table. Practice
   folds long ones; tests never fold (students need to read them).
5. **The passage title is teacher-only** and plain text. Students see
   "Passage" as the box's name for screen readers.
6. **Teacher's paper and review fold long passages**; print never does.
7. **Copying a skill** makes one copy of each passage in the new skill.
   Duplicating a question keeps its passage (same skill).
8. **The skill page's Drafts and Archived filters** show passage headers
   too, with "No draft questions about this passage." when empty, so a
   new passage is never hidden.
9. **Wide-screen side column not built**: the passage sits above its
   questions on every screen width. A long passage scrolls with the page.
   Listed below.

## Checks

- Typecheck (`next typegen` + `tsc`): clean.
- Lint: clean.
- Unit tests: 613 of 613 pass. New `lib/test/passages.test.ts` (where
  passages show, which fold). `lib/test/student-text.test.ts` now also
  finds rich columns created with a table (it only looked at `alter
  table … add column` before), and the passage body is checked to be at
  the Question level.
- DB tests: full suite 488 of 488 pass (includes `shared-passages.test.mjs`,
  6 tests, `catalog.test.mjs` and `shuffle.test.mjs`).
- Browser (Chromium): spec 76 (new, 4 tests) passes. The specs for what
  changed (03 skill page, 16 test sitting, 32 printing, 60 question
  pictures, 69 all that apply, 71 fill in the blanks) all pass: 47 tests.
  Spec 76 needed three test fixes on the way (an alert selector, entering
  full screen) and found one real bug, now fixed: a refused passage save
  cleared the title the teacher had typed.
- Full browser suite (Chromium and WebKit): 415 passed, 2 failed, 18
  skipped.
  - 15 (test builder, Periods & dates): ran past its 60 s limit under full
    load, the first time it failed anywhere. Rerun: passed.
  - 45 "a wrong file says what to do": its second failure (also in R4's
    run), so a real bug. When the server refused a file before the page's
    refresh, the upload box kept its old, empty message and said nothing.
    The import page now starts the box afresh when the import or its status
    changes (c7b0f9c; also copied to `student-unit-page`). Rerun of 15 and
    45: 35 passed, 0 failed.

### DB tests as the student

- Before a question is dealt, the student can't read its passage, not by
  id and not through `passages_for_questions`.
- After dealing, only the passages of dealt questions, never those of
  undealt questions in the same skill.
- A student in another class and another teacher see nothing.
- Direct insert and update on the table are refused (42501).
- Frozen passage: text change refused (55000), title allowed; an issued
  question can't leave it; it can't be deleted; `revise_passage` moves
  only the unissued questions and the student still sees the old text.
- A shuffled test keeps a passage's three questions together and in order
  across 8 students' papers (and is still shuffled); the student reads the
  passage of their paper's questions.

## Left for later

- **Text blocks** in assessments ("+ Text block", and "keep the passage as
  a text block?" when removing its last question).
- **Pictures in passages** (`question_pictures` with place `passage`).
- **Test builder** placing the passage visibly before its questions and
  keeping them together when the teacher reorders; today it shows "With
  its passage: …" and students always get the passage.
- **Wide screens**: a long passage in its own scrolling left column (today
  it sits above its questions, and each question links back to it).
- **Video questions** don't have passages.
- **Canvas import** of stimuli (K6).

## Hand test

1. Open a skill. Click **New passage**. Type a title, then click **Save
   passage** with the passage empty. You should see "Write the passage
   first: it needs some text."
2. Write a short passage with a small table in it. Click **Save and add a
   question**. The new question page opens with **Passage** already set to
   your passage. Write a one-answer question and **Save and activate**.
   On the skill page, the question is under a "Passage: …" header,
   indented. Does the grouping read clearly?
3. Use **+ Add a question about it** to add two more. Then open an older
   question (no passage), choose the passage under **Passage**, save. It
   moves under the header.
4. Put the skill in a practice and, as a student, practice it. The
   passage is above the card in a grey box. With a long passage, it's
   folded with **Show the whole passage**. At phone width, does the table
   scroll sideways rather than squeeze?
5. As the teacher, open **Edit passage** again. It now says students have
   answered questions about it. Change a word and save. The skill page
   shows the new version with the unanswered questions, and an "earlier
   version" header with the answered ones.
6. Make a quiz with the three passage questions and two others, Shuffle
   questions on. **Preview** it a few times: the passage's questions stay
   together, after the passage, in their order.
7. As a student, take the quiz all on one page: the passage shows once,
   with "Questions X–Y are about this passage." On a phone, scroll down to
   a later question and tap **Back to the passage**. Then with **One
   question at a time**: the passage is above each of its questions.
8. Print the quiz. The passage prints once, before its questions, whole.
