# Review: `fill-in-blanks` (K3)

Fill in the blanks questions (`docs/canvas-import-phase-2-design.md`,
step 2). Branch from `all-that-apply` (K2, not live yet), with its latest
commits merged in. Its database change goes live after K1's and K2's.

## Look at first

- **Typing two underscores makes a blank right away.** The design's `__`
  shortcut could have offered a blank and waited for a yes; it makes one
  at once instead (Ctrl+Z puts the underscores back). Easy to change.
- **Saving another type with blanks still in the question is refused**:
  "The question has blanks in it. Choose Fill in the blanks, or take the
  blanks out of the question." Otherwise students would see empty lines
  they can't fill in.

## What's built

- **Writing.** The answer switch is now **One answer | All that apply |
  Number | Fill in the blanks** (it wraps on a phone), in a skill's question
  editor and the test builder. With Fill in the blanks, **Add a blank** puts
  a blank where the cursor is, and typing two underscores (`__`) does the
  same. Blanks are numbered in order as they're added, moved or deleted, up
  to 20. Each blank gets a row:
  - **Typed**: the answer, "+ Also accept" (up to 10), the rule (Spelling
    must be exact / Allow one typo / Answer contains the word) and
    "Capitals must match". Capitals switch on by themselves when an answer
    has a capital after its first letter ("H2O", "NaCl"), until the teacher
    touches the box. When every answer is a plain number, the row says
    "Checked as a number" (4 and 4.0 are the same).
  - **Dropdown**: 2 to 20 options with the right one marked, the x₂ / x²
    helper for formulas, and "Shuffle the options for students".
  - A line under a row says what's missing ("blank 2 needs 2 to 20
    options"). **Try it** shows the question as a student sees it and checks
    it the way the database does.
- **The question list** shows a "Fill in the blanks" tag and each blank's
  key ("Blank 1: H2O · Allow one typo · Capitals must match").
- **Practice** (and the teacher's Try-it preview): the boxes and menus sit
  inside the sentence, sized to a few set widths so a box doesn't give the
  answer's length away. Each is read out as "Blank 2 of 3"; Tab moves
  between them and Enter checks. A number blank brings up the number
  keyboard on a phone. **Check answer** works once every blank is filled.
  Right only when every blank is right (skill status counts it like any
  question); otherwise "Not quite. 2 of 3 blanks are right.", a tick by
  each right blank and the right answer beside each wrong one.
- **Quizzes and tests**: blanks save as they're typed (a menu saves at
  once), count as answered once any blank has something in it, and come
  back after a reload. "Clear answer" empties them all, which clears the
  answer. **Part points**: right blanks ÷ blanks of the question's points
  ("Partly right: 2 of 3 points"). The student's review (once answers are
  shown), the teacher's paper ("2 of 3 blanks right", what was written, the
  right answers and the key) and the teacher's preview show each blank. The
  live view counts it answered.
- **Results, By question**: each blank's most common wrong answer ("Blank
  3, most common wrong answer: "ne" (4)"), from submitted papers.
- **Print**: a line for a typed blank, "(ionic / covalent)" for a menu; the
  key lists each blank's answer and rule, and the summary grid shows the
  answers ("H2O / ionic").
- **Copying**: duplicate a question, copy a skill and duplicate an
  assessment keep the blanks and their key.
- **Freeze rule (I6)**: the key freezes with the rest of a question once
  students have seen it.
- **Videos** don't take Fill in the blanks yet: the picker leaves them
  out, and the database refuses them with a plain message.

**Existing answers, attempts, scores and grades are read exactly as
before.** New columns are empty for every existing row; every new branch
is for blanks questions only. Part points apply only to All that apply and
Fill in the blanks.

## Migration

`20270131120000_mastery_lab_fill_in_blanks.sql`:

- `create extension if not exists fuzzystrmatch with schema extensions`
  (for "Allow one typo").
- `questions.answer_type` allows `'blanks'`.
- New table `question_blank_keys` (question, position, kind typed / number
  / dropdown, answers, right option, rule, capitals, shuffle). RLS: the
  teacher of the question only; students never read it. Frozen with its
  question; a deferred check makes sure a blanks question's key matches the
  `[blank N]` markers in its text, and that other types have no blank keys.
- Writing: `create_blanks_question`, `update_blanks_question`,
  `create_test_blanks_question` (each checks the caller teaches the skill
  or test; `search_path = ''`). Duplicate, copy skill and duplicate
  assessment copy the key.
- The check: `private.check_blanks_answer` (each blank right or wrong),
  `private.blanks_shown` (the right answers, for after answering) and
  `private.blank_layout` (what a student's page gets: kind, a rounded
  width, menu options shuffled by a seed; never the answers).
- Practice: `question_responses.blank_answers`; `record_practice_answer`
  takes the blanks (old callers unchanged); `submit_blanks_response`; the
  card and the attempt carry the layout, and the answers only once
  answered.
- Assessments: `assessment_answers.blank_answers`;
  `save_assessment_blanks_answer`; grading gives part points; the paper,
  the result, the live view and the item stats learn blanks.
- Grants: the five new functions to `authenticated` only.

**Can the database go first?** Yes, after K1's and K2's migrations. The
old code never sends blanks, the changed functions keep their old
parameters and old keys, and nothing reads the new columns until the new
code is live.

**fuzzystrmatch on hosted Supabase:** yes. It is in Supabase's list of
available Postgres extensions; the migration turns it on in the
`extensions` schema, as Supabase recommends, and calls
`extensions.levenshtein`. Nothing was run against the hosted database.

## Decisions

- **The plain text says `[blank N]`.** A question's plain text (search,
  the bank list's summary, imports) shows each blank as `[blank 1]`; the
  rich text has the blank node, which carries only its number.
- **`__` makes a blank at once** (see above).
- **Another type with blanks left is refused on save** (see above).
- **Capitals switch on by themselves** when an answer has a capital after
  its first letter, until the teacher touches the box.
- **Widths**: 6, 10, 16, 24 or 36 characters, the smallest that fits the
  longest accepted answer plus 2.
- **"Allow one typo"**: one letter added, removed or changed (Levenshtein
  distance 1). Answers over 255 characters fall back to exact.
- **Number blanks** compare as numbers, exactly (4 = 4.0 = 4.00), with no
  window, units or sig figs: a blank is part of a sentence.
- **Dropdown options** are compared as text, so the same option is right
  whatever order the student saw.
- **Spaces** at the ends and runs of spaces inside don't matter anywhere.
- **On a test, all blanks empty clears the answer**; some filled counts as
  answered (the empty ones are wrong). In practice every blank must be
  filled before checking.
- **Menu shuffle on paper**: printed menus list options in the teacher's
  order (print versions don't shuffle them).
- **Videos** refuse blanks for now (as K2 did for All that apply).
- **Spec 71 is Chromium only**, like spec 69: practice and quizzes run full
  screen, which WebKit's test browser doesn't do.

## Checks

All run after the last code change, with `all-that-apply` (8a0e7da) merged in.

- Typecheck (`next typegen` + `tsc`): clean.
- Lint: clean.
- Production build: passed.
- Unit tests (full): 600 passed, 0 failed (includes the new
  `lib/test/blanks-answer.test.ts`, 5 tests).
- DB suite (full): 481 passed, 0 failed. The first full run had one
  failure in K1's picture test (`question-pictures.test.mjs`, "an issued
  question's pictures are frozen"): when the first question was dealt
  first, the student answered it too, and the next test could pick that
  question, which has one picture rather than two. Fixed by picking the
  dealt question that has both (537bda4). Run alone 92 times after the fix,
  that file failed once more ("4 passed, 2 failed"); the log wasn't kept
  and it didn't come back in the next 81 runs. Worth watching.
- Browser, Chromium: spec 71 on its own, 8 passed. Then every spec for a
  screen this branch changed: 07, 15, 17, 31, 32, 57, 58, 69, 71 (and the
  specs they build on: 16, 23, 26): 95 passed, 0 failed, 0 flaky.
- Spec 69 now expects the fourth answer type, "Fill in the blanks".
- Full browser suite (Chromium and WebKit, with `all-that-apply` and its
  picture-test fixes merged in): 413 passed, 0 failed, 0 flaky, 18
  skipped.
- The picture test fix (537bda4) was also copied to `more-choices` and
  `canvas-pages`; there it passed 10 and 5 runs in a row.

### DB tests as the student

- The card, the paper and the review never carry the key; a student can't
  read `question_blank_keys` before or after answering.
- A crafted direct call scores exactly what the page would; wrong counts,
  wrong kinds and calls on another question are refused; a direct table
  update changes nothing.
- Part points on tests (4, 3, 1, 0 and 0 points for 4, 3, 1, 0 right and
  nothing written); every blank right is "correct".
- Practice needs every blank filled and every blank right.

## Left for later

- A Canvas import of fill-in questions is K4.
- Printed menus don't shuffle their options.

## Hand test

Sign in as a teacher with a class, a skill and a practice assigned to a
period, and a student in that period.

1. In the skill, **+ New question**, choose **Fill in the blanks**. Type
   "Water is ", click **Add a blank**, then type " and salt is __." You
   should see two grey "blank" chips in the sentence and two rows under it.
2. Row 1: type "H2O". "Capitals must match" should tick itself. Row 2:
   choose **Dropdown**, type "ionic" and "covalent", mark "ionic". Use the
   x₂ button to type "H₂O" in an option, then remove that option.
3. In **Try it**, fill the blanks and press **Check**. Does it look like
   what a student will see, and is "1 of 2 right" clear?
4. Save and activate. In the list, open the question: is the key easy to
   read?
5. As the student, practice until this question comes up. Do the boxes sit
   nicely in the sentence (try a phone-width window)? Tab between them,
   press Enter to check. After a wrong answer, is it clear which blank was
   wrong and what the answer was?
6. In a quiz, add a Fill in the blanks question worth 3 points. As the
   student, fill two of three blanks right, submit. Does "Partly right: 2
   of 3 points" read well in the review and on the teacher's paper?
7. On the quiz's results page, is each blank's most common wrong answer
   useful where it is?
8. Print the quiz and its key: are the lines long enough to write on, and
   are menus' options clear in brackets?
