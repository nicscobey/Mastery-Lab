# Full rubrics (Dec 24, 2026)

Branch `claude/rubrics`, on `claude/home-news` (`9346101`, which has release 10). How it works: `docs/rubrics-design.md`.
Build and deploy approved by Nic (Dec 24), once built and tested.

- **Each class has its rubrics:** name the rows and the levels fill in, or start from one
  of three ready-made ones. Copy, share with teachers, print, or use a spreadsheet.
- **On hand-ins and on typed, paper and file questions.** One click a row to score. A new
  question takes its points from its rubric.
- **Students** see the level they reached, what full points takes and your comment.
  They can score themselves too, if you turn it on.
- **Results** show how the class did on each row.

## Migrations

`20270701120000_mastery_lab_rubrics.sql` (the class's rubrics and sharing) and
`20270702120000_mastery_lab_rubrics_on_work.sql` (rubrics on work, grading, students and
observers), both after `20270620120000` (Home and class news). **Database first:** the app that's live now keeps working with both. The
simple rubrics already on hand-ins become full ones with points-only rows, and no score
changes. Spot check (the two numbers match):

```sql
select (select count(*) from public.hand_in_rubrics),
       (select count(*) from public.hand_ins where jsonb_array_length(rubric) > 0);
```

## Decisions to look at

1. **A hand-in counts as graded once every row is scored.** Before, one row was enough.
2. **You can't type a total over a rubric that sets the score.** Change a row, or make the
   rubric for feedback only. Totals typed before this stay, with a button to use the
   rubric's.
3. **Changing the rubric after grading keeps the scores,** unless you pick grading again.
   Renaming a row counts as a change to how it's scored; new descriptions don't.
4. **On a question worth different points, the rubric's score is scaled,** and can't go
   over what the question is worth. On a hand-in, extra points count.
5. **Each class and each piece of work has its own copy.** "Update" on the rubric's page
   brings work up to date, except questions students have already been given.
6. **Other teachers can look and copy,** never change yours or see scores.
7. **Students scoring themselves is off** until you turn it on, for hand-ins only.
8. **Feedback without a score** is graded once every row is done. Students see "gave you
   feedback" on Home and in News.
9. **Students always see the rubric with their score,** even if you hid it before. On a
   feedback-only hand-in, they see it once you've finished it and scores are shown.
10. **Descriptions and comments are plain text,** without pictures or formatting.

## Checks

Run in the cloud, on top of Home and class news: typecheck, lint, production build; 1,033
unit tests (one in `safe-fetch.test.ts` can't run there, no network); all 854 database
tests; and the browser tests nearest this work in Chromium: 284 before joining Home, one
failing (its own check had the wrong name in it, fixed), then 112 after joining, none
failing. New: `rubrics.test.mjs`, `rubric.test.ts`, `83-rubrics.both` and
`83-rubric-answers`. `54-grader` and `56-grader-student` changed with the new score panel.
The full database run failed in one file, the table counts, which joining had to add up;
it passes.

**Live Dec 24, 2026** (`28787f1`), together with Home and class news: [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51584794968) passed
(browser 808, 0 failed; database 854; unit 1,033), and Mac-only 72 passed, 0 failed.
The changes after the review were to tests only: some clicked before a page was ready, and
`85-prod-fixes` now uses a hand-in without a rubric. New: rows take no score until the page
is ready. All 74 functions on the live database match the migrations, the spot check gives
the same number twice, and no stored answer, score or grade changed.

## Hand test

1. Open a class, then **Class settings** and **Rubrics**, and press **New rubric**. Pick **Lab report**,
   press + on one row's levels, and create it.
2. Change a level's words. It says Saved.
3. Press **Share or copy** and copy it to another class.
4. On a hand-in's Settings, press **Add a rubric** and pick it. The points follow it.
5. Turn on **Score themselves after they hand in**. As the Test student, hand something in
   and score yourself.
6. Grade it: the keys 1, 2 and 3 pick a level. Leave a comment on a row.
7. On the hand-in's **Results**, pick a number under "How the class did on each row".
8. As the student, open the hand-in and see each row.
9. Change the rubric's points on the hand-in. It asks what to do with the scored work.
10. In a quiz, add a typed answer and choose **Score it with: A rubric**.
