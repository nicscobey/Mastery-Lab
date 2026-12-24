# Fairer checking of fill in the blanks and number answers (Dec 23, 2026)

Branch `claude/question-types`, on top of `save-changes` (`1f3adb5`). Part 1 of
the question types Nic approved from the drawings on Dec 23. It stands on its
own, so it can go live before the rest.

**Fill in the blanks**

- **Never accept:** a list of answers that are always wrong. With "Allow one
  typo", STEMwise suggests look-alikes that mean something else (sulfite and
  sulfide for sulfate; alkene and alkyne for alkane). Canvas quizzes that allow
  a typo get the same list when they're imported.
- **Allow one typo** needs an answer of 5 letters or more, so Cu isn't taken for
  Co. A typo can't change a number or a charge: iron(III) isn't iron(II).
- **Answer contains the word** finds whole words (and their plural): polar isn't
  in nonpolar or non-polar.
- **Small numbers:** H₂O and H2O are the same, and so are SO₄²⁻, SO4^2- and SO42-.
- **Number blanks** have "How close" (exactly, within a %, within ± an amount),
  and read 1,200, 1.2e3 and 1.2 × 10³.

**Number answers**

- Usual spellings of common units count without listing them: L, l, liter, liters.
- A teacher can tick **Accept the same amount in other units**: 250. mL for 0.250 L.
- 10^-3 on its own is read as a number.
- On a phone or tablet, **±** and **× 10ⁿ** sit under the number box, because
  some phones' number keyboards have no minus sign.

## Migration

`20270412120000_mastery_lab_blank_number_checks.sql`: four new columns that start
as today, and new versions of the checking functions.

**The database can go live before the code, and must.** The new checking starts
with the database: it applies to blanks already written. Answers already scored
keep their score. Spot check (true):

```sql
select private.blank_fold('H₂O') = 'H2O' and private.unit_matches('liters', 'L', '{}');
```

## Decisions to look at

1. **The fairer rules apply to questions already written,** not just new ones.
   Only never accept, how close, and other units wait for the teacher.
2. **"ml" now counts for mL,** and "l" for L. Other capitals still matter: M
   isn't m, and ML isn't mL.
3. **cm³ and mL are the same unit,** and so are M and mol/L, even without other
   units ticked.
4. **Temperatures never convert.** 25 °C can't be answered in K.
5. **Significant figures count as typed:** 250 mL has 2 and 250. mL has 3.
6. **The phone drawing also had J and kJ keys.** Left out: they would tell
   students which units to choose from.

## Checks

Run in the cloud: typecheck, lint, 946 unit tests, 747 database tests (new:
`blank-number-checks.test.mjs`, which checks that the page and the database agree
on one table of cases and on every unit). Browser, Chromium only: the new spec 82
and the specs these changes touch (57, 58, 59, 62, 71, 74).

**Live Dec 23, 2026** (`e757020`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51429232380) passed
(browser, Chromium and WebKit: 688 passed, 0 failed; database 747; unit 952), and Mac-only
66 passed, 0 failed.
The spot check was done by comparing: all 22 functions on the live database match the migration.

## Hand test

1. In a skill, add a **Fill in the blanks** question. Type "The ion is", add a
   blank, and make the answer sulfate.
2. Set Checking to **Allow one typo**. "Never accept" fills in sulfite, sulfide.
3. Under Try it, sulfat is right and sulfite is wrong.
4. Add another blank with the answer 2.66, and set How close to **Within a %**.
   It says which numbers it accepts.
5. Add a **Number** question with the answer 0.250, and units L.
6. Under Try it, "0.250 liters" is right and "250. mL" is wrong.
7. Tick **Accept the same amount in other units**. Now "250. mL" is right.
8. On your phone, open a practice with a number question as a student. Tap ±
   and × 10ⁿ, and check that "You entered" follows.

Parts 2 to 4 below: **Live Dec 23, 2026** (`fb08a50`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51450959740) passed (browser 712, 0 failed; database 779; unit 965), and Mac-only 72 passed, 0 failed.

# Part 2: partial points and word banks (Dec 23, 2026)

- **Partial points on tests** can be turned off for one fill in the blanks or
  all that apply question. It's then all or nothing. Starts on, as today.
- **Right number, wrong units or significant figures:** no points (as today),
  half, or another share. Tests only.
- **Word bank:** a blank can take its answer from a list of words under the
  question. Extra wrong words can be added. Students tap a word or use the menu.
- **Make a blank:** select a word in the question first and it becomes the answer.

Migration `20270501120000_mastery_lab_partial_points.sql`, database first. Every
new setting starts as today. Checks: `partial-points.test.mjs`, spec 82.

Decisions: every word bank blank in one question shares one list, and a word can
be used twice; the list is in alphabetical order in previews and on paper, and
shuffled for students.

# Part 3: accept an answer after a test (Dec 23, 2026)

- On a test's results, a fill in the blanks or number question has **See answers
  marked wrong**: each wrong answer and how many students gave it, all periods
  together, most common first.
- **Accept this** counts it as right everywhere: every submitted test with that
  answer is scored again at once, tests being taken now count it, and so does
  practice from then on. It says "9 scores went up by 1 point." **Undo** puts the
  same scores back.
- Only that question's points change. Scores set by hand stay. Practice already
  answered doesn't change.
- A copy of the question gets the accepted answers as ordinary right answers,
  except a number accepted only for its significant figures.
- Menus and word banks can't be accepted: there, a wrong word is a wrong choice.

Migration `20270502120000_mastery_lab_accept_answers.sql`, database first.
Stored test scores can now change, only inside `private.rescore_item`; every
other change is still refused. Checks: `accept-answers.test.mjs`, spec 71.

By hand: hand in a quiz with a wrong word, accept it, look at Grades and the
student's result, then Undo.

Two fixes from the first part's review:
- "Allow one typo" no longer forgives a charge's sign: SO42+ isn't SO42-. A
  hyphen inside a word (non-polar) stays forgiving.
- Looking back at practice shows each blank's mark as it was given. It was
  worked out again with the newest rules, so it could disagree with the score.
  Quizzes and tests already kept their marks.

# Part 4: the new way to add a question (Dec 23, 2026)

- **In a quiz or test:** "+ Add question" under the list asks for a kind (or
  "Pick from a skill" / "Random from a skill"), then the editor fills the tab.
  "Add to quiz" goes back to the list with the question highlighted and Undo;
  "Add and write another" starts the next one. Points and "Keep it in" (only
  this quiz, a skill, or a new skill) are under the question.
- **In a practice:** each skill has "+ Add question". Same steps, on the
  question's own page, and back to the practice afterward. Undo removes it.
- The list is one numbered list in the order students get it, with the kind,
  Edit, and "Set all points…". It was grouped by skill.
- **True or false** is ready made: the two choices, always in that order.
- One editor for the skill page, practices and assessments: assessments now
  also get pictures in choices.
- "Answer type" is a button that opens the same choices, with "Changing it
  keeps your question."
- Edit from an assessment goes back to it, also for a question kept only there.

No migration. Checks: spec 83-add-question, and 15, 31, 57, 58, 60, 69, 71, 81, 82.

Parts 5 to 9 below: **Live Dec 23, 2026** (`4e26546`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51474538964) passed (browser 728, 0 failed; database 800; unit 988), and Mac-only 72 passed, 0 failed. Parts 5 to 9's browser tests were also run in WebKit on the Mac (37 passed, 0 failed). All 79 functions on the live database match the migrations, and no stored answer or score changed.

On the way: the left menu's icons no longer move up as their words arrive, and the lab speed tests wait for a calmer Mac (same limits).

# Part 5: answers you grade (Dec 23, 2026)

- **Typed answer:** students write in a box with simple formatting, for example
  bold and lists. You can set "At least" and "At most" words. A short answer is
  pointed out before they submit, and they can still submit it. Spell-check is a
  switch. "What you're looking for" is only for you.
- **On paper:** the test says "Label it Question 4. Hand the page to your
  teacher at the end." and has a box to tick, "I did this one".
- Both are only for quizzes and tests, because practice checks itself.
- **No score until it's graded.** The student reads that the answers are being
  graded, and Grades says "To grade", not a number. Nothing typed counts as 0
  and doesn't wait; you can still give points.
- **Grade answers:** one question at a time (every answer to question 3) or one
  student at a time. Points save as you click, a comment goes with the score,
  and names can be hidden. Links: Needs grading, a row on Units, a cell in
  Grades, the period's results, and a student's paper.
- Points can be changed later; the score follows. A score you set for the whole
  paper wins, and then nothing waits.
- These answers aren't in "By question" (there's no right or wrong), and a
  practice retake leaves them out of its score.
- Printed: lines or a blank space to write in; the key shows what you're looking
  for.

Migration `20270520120000_mastery_lab_written_answers.sql`, database first.
Checks: `written-answers.test.mjs`, `graded-answers.test.ts`, spec
82-typed-and-paper-answers.

By hand: give a quiz with one of each to the Test student or yourself, submit,
and grade it from Home.

# Part 6: file answers, and photos of paper answers (Dec 23, 2026)

- **A file:** students add it during the quiz or test. You pick PDF, photos or
  Word. Each page is saved as it's added, up to 20.
- **Paper answers setting:** a quiz or test with questions on paper has a
  "Paper answers" card under Settings. Students hand in the paper (as today),
  or upload photos after they submit, for the minutes you choose (it starts
  at 10).
- **Photos after submitting:** the student sees which questions are on paper and
  how many minutes are left. They can use a phone with a short code and no
  sign-in, the computer's camera, or files. Blurry and dark photos are caught.
  Each photo is handed in when it says Saved.
- If you give more minutes later, the photo step opens again for students still
  inside the new time.
- The phone page shows the test's title, the student's first name and the
  question numbers, not the questions.
- Photos belong to the whole paper, so every paper question shows all of them.
  They sit beside the points when you grade, and on the student's paper.
- **Choosing a file isn't reported as leaving**, for up to 2 minutes, because
  the file window closes full screen. The student is asked to go back to full
  screen, and the clock keeps running.

Migration `20270521120000_mastery_lab_answer_files.sql`, after the one above.
Checks: `answer-files.test.mjs`, `answer-files.test.ts`, spec 82-file-answers.

By hand, with a real iPhone: turn photos on, submit a quiz, scan the code and
photograph two pages.

# Part 7: matching, put in order, sort into groups, click the picture (Dec 23, 2026)

- All four work in quizzes, tests and practice, and print. They check themselves.
- **Matching:** the answers are mixed up in a list beside the items. Students
  click an answer, or drag it, and it goes to the open item. You can add extra
  wrong answers. If two items share an answer, every answer can be used again.
- **Put in order:** drag, or use the up and down buttons. The labels at the top
  and bottom are yours to change or clear.
- **Sort into groups:** you can add items that fit no group. A student who
  leaves them out gets them right.
- **Click the picture:** draw boxes, ovals or outlines on a picture. Labels are
  optional. Students can zoom in and out. If there is more than one area, one
  click in any of them is right, or you can ask for a click in every area.
- **After it's checked**, each part is marked. The right areas are shaded, with
  the student's click on the same picture. There are no arrows or directions.
- **Partial points** is a switch on each question, and starts on. Click the
  picture is always right or wrong. In practice the whole question must be
  right, and Check answer waits until everything is placed.
- In a quiz, an answer with only some parts placed counts as answered.
- **See as a student** is on every question while you write it, for all kinds.
  It shows the question as it is now, saved or not, and you can try it.
- The right answers are never on the student's page before it's checked.
- Items and answers are plain words, with no pictures or formatting. H₂O and
  Na⁺ can be pasted in.

Migration `20270522120000_mastery_lab_placed_answers.sql`, database first.
Checks: `placed-answers.test.mjs`, `placed-answers.test.ts`, spec
82-placed-answers.

By hand: write one of each on a skill, answer them on an iPhone (drag, zoom and
click), and print the quiz with its key.

# Part 8: bringing them over from Canvas (Dec 23, 2026)

- Canvas's matching, ordering, categorization, hot spot, essay and file upload
  questions now come over, from a whole course or one quiz, in old quizzes and
  New Quizzes.
- **Points follow Canvas:** ordering gives points only when every step is right.
  Matching and sorting give partial points unless Canvas had that off.
- **Click the picture:** when a question has several right areas, a click in any
  of them is right, because the file doesn't say what Canvas did. A note asks
  you to check. A question with an oval area stays behind.
- **Matching, order and sort with nothing written above them** come over with a
  plain question, such as "Match each item with its answer." (added Dec 24,
  2026: older courses have these, and they used to stay behind as "no text").
  The review says how many, so you can reword them.
- **Essays** keep their word limits and spell-check setting. Canvas's grading
  notes, or the feedback students got, go to "What you're looking for".
- **File uploads** become Paper or file, and take a PDF, photo or Word file.
- Practice can't use questions you grade, so a practice counts only the others,
  and a quiz made only of essays comes over as an assessment.
- **New notes in the review**, for things that used to be left out silently:
  answers or results hidden from students, LockDown Browser, dates set for each
  section, a module's opening date, scores posted by hand, an explanation left
  out because of a video or formula, and empty pages (which start unticked).
- Still left behind, each with its reason: formula questions, questions with
  pictures inside matching, ordering or sorting items, and questions about a
  passage that only works inside Canvas.
- Feedback for each answer choice is part 10.

Migration `20270523120000_mastery_lab_canvas_question_types.sql`, database first.
Checks: `course-import.test.mjs`, `course-import.test.ts`, `canvas-qti.test.ts`,
spec 74-canvas-question-types-import.

By hand: import your own course into a new class. Check a matching, a click the
picture and an essay question against Canvas.

# Part 9: the last questions left behind (Dec 23, 2026)

- **Activities and videos in a passage:** PhET, Desmos and GeoGebra
  activities, and videos, now show in the passage, on import and when you write
  one yourself.
- **Any other website becomes a link** that opens in a new tab. That includes
  PBS LearningMedia, which doesn't let other websites show its pages. Opening
  the link counts as leaving in a quiz, a test or full-screen practice, and the
  import's review says so.
- **Using one isn't leaving.** Before, clicking a video or activity counted as
  leaving a quiz or test, or practice in full screen. Switching tabs or apps still
  counts, also from inside an activity.
- **Two pictures in one answer choice** come over as one picture, side by side,
  with the words between them. It has no description, so you're asked for one.
- **Invisible empty pictures** that browser add-ons leave in Canvas questions
  are ignored. They made the import say a picture was missing.

No migration. Checks: `course-import.test.ts`, `embeds.test.ts`, specs
74-canvas-question-types-import and 76-shared-passages.

By hand: import the course, assign a practice whose passage has a PhET activity,
and use the activity as a student in Chrome and Safari. Then open a passage
with a PBS link.

Parts 10 and 11 below: **Live Dec 23, 2026** (`2267560`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51479668289) passed (browser 736, 0 failed; database 809; unit 996), and Mac-only 72 passed, 0 failed. Specs 74, 82-answer-feedback and 83-studio-videos were also run in WebKit on the Mac (28 passed, 0 failed). All 20 functions on the live database match the migrations, and no stored answer or score changed.

# Part 10: feedback for each answer (Dec 23, 2026)

- **On a question with choices** (one answer, true or false, all that apply):
  a "Feedback for each answer" switch. On, each choice gets an "If they choose
  this" box. Any of them can stay empty. Off, there are no boxes.
- **The class sets how it starts** on new questions: Class settings, Questions.
  It starts off. A question that has feedback opens as it was saved.
- **Turning it off keeps the words.** Students just don't see them.
- **Students see only what their own picks say**, in the choice they picked,
  with the explanation below. In practice, right after they check. In a quiz or
  test, once you show the answers. Never before.
- **New in quizzes and tests:** the explanation also shows there with the
  answers, for every kind of question that shows one. Not on questions you
  grade.
- **From Canvas:** it comes over switched on. What Canvas says after a right
  answer goes to the right choice. Words only: feedback with a picture, video
  or formula is left out, and the review says so.
- As with the rest of a question, it can't change once students have seen the
  question. Duplicate it to revise.
- Questions inside videos keep their own feedback and don't use this.

Migration `20270524120000_mastery_lab_answer_feedback.sql`, database first.
Checks: `answer-feedback.test.mjs`, `course-import.test.mjs`,
`course-import.test.ts`, specs 82-answer-feedback and
74-canvas-question-types-import.

By hand: write a question with feedback, answer it wrong as a student in
practice, then in a quiz that shows answers.

# Part 11: video lessons from Canvas Studio (Dec 23, 2026)

A Canvas export has only the address of a Studio video. The video, its captions
and the questions inside it aren't in the file.

- **Each Studio video becomes a video lesson** with its title, unit, category,
  points and due date from Canvas. Its instructions become the note to students,
  with links written out.
- **It says what it still needs:** the video, then its questions, with what it
  was worth in Canvas. The steps for getting the video out of Studio are on the
  lesson. The import's review and report list these lessons first.
- **It can't be assigned until it has its video,** so students never open an
  empty lesson. You can write its questions first, each with its time.
- **A video inside a page, hand-in or quiz's instructions** becomes a lesson just
  before that item. The same video in two places is one lesson. A page or
  hand-in links to the lesson. A quiz's instructions can't, so the review says
  where the video went.
- **Links to Studio are taken out,** because students don't use Canvas.
- **Google Drive** videos play but can't have questions. If this one had
  questions, STEMwise says so before you use a Drive link.
- **Other outside tools:** the review now says when an assignment opened another
  site in Canvas. Before, nothing did.

The points show on the lesson as a reminder. A video is worth what its questions
add up to, so nothing is filled in for you.

Migration `20270525120000_mastery_lab_studio_videos.sql`, database first.
Checks: `studio.test.ts`, `studio-videos.test.mjs`, spec 83-studio-videos.

By hand: import the course, open a Studio lesson, add a YouTube link and a
question, assign it, and watch it as a student.

## Part 12: rubrics and announcements from a Canvas course

- **Rubrics** come over with their rows, levels, points and descriptions, into
  the class's list. Copies of the same rubric come over once. "See its rows" in
  the review shows each one.
- **On hand-ins:** when the Canvas file says which work a rubric scored, the
  hand-in gets it. It sets the score only if its total is what the hand-in is
  worth. If not, it's there for feedback, you type the score, and the report
  lists it to check. Many older courses don't say, so you pick one yourself.
- **Announcements** start unticked. Each one you tick becomes a class news draft
  with its words, pictures and files, for all of the class's open periods.
  Nothing is posted.
- Canvas leaves out when an announcement was posted, so drafts are only in order,
  newest first. Comments stay in Canvas.
- **Importing again** makes nothing twice and never changes what you edited.
- Up to 200 class news drafts, counted apart from posts.
- Also fixed: a page with many long video names could lose its text on import.

Migration `20270710120000_mastery_lab_canvas_rubrics_news.sql`, database first.
Checks: `rubrics-news.test.ts`, `canvas-rubrics-news.test.mjs`, spec
83-canvas-rubrics-news.

By hand: import a course that has rubrics and announcements, open a rubric from
the report, score a hand-in with it, and post one of the drafts to a test
student.
