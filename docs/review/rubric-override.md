# Overriding a rubric's score (Dec 24, 2026)

Branch `claude/rubric-override`, on `claude/rubrics-news-import` (`755acd5f`, importing Canvas rubrics and
announcements), so the two go live together. How it works: `docs/rubrics-design.md`,
"The teacher's own score". Asked for by Nic (Dec 24): every row must be scored, and a
teacher can type another final score, so students see what the work earned and still get
some grace.

- **"Override the score"** appears once every row is scored, on hand-ins and on questions
  in a quiz or test. **Use the rubric's score** takes it back.
- **Students see both:** "The rubric gives 19 of 22. The teacher changed the score to 21 of
  22." Observers do too, on hand-ins. So does the copy with comments.
- **Results** say "Rubric gave 19" under a score that was overridden.

## Migration

`20270720120000_mastery_lab_rubric_override.sql`, after `20270710120000` (the import's). **Database first:**
the app that's live now keeps working with it, and this app needs its two new columns. No
score changes. Spot check, 0 right after it runs:

```sql
select (select count(*) from public.hand_in_grades where own_total is not null)
     + (select count(*) from public.assessment_answer_grades where own_points is not null);
```

## Decisions to look at

1. **The final score can go up or down,** from 0 to what the work is worth (or to the
   rubric's score, when extra points took it higher).
2. **Clearing a row after overriding** puts the work back to "Not graded yet". The final
   score is kept and counts again once the row has a score.
3. **Changing how the rubric scores** lets go of a final score that was still waiting.
   Finished scores keep theirs.
4. **Totals typed before rubrics had levels** still count, even with rows left to score.
5. **Late points still come off** the final score, as with any other score.

## Checks

Run in the cloud, joined with the Canvas rubrics import: typecheck, lint, production build;
1,039 unit tests (one in `safe-fetch.test.ts` can't run there, no network); all 862 database
tests; and the browser tests nearest this work in Chromium, 103 passed, none failed. New:
three tests in `rubrics.test.mjs`, one in `rubric.test.ts`, two in `83-rubrics.both` and
steps in `83-rubric-answers`. `grader.test.mjs` typed totals without scoring the rows, so it
now scores them. `import_course_rubric` and `apply_import_rubrics` go through
`create_rubric` and `save_hand_in`, which this doesn't change.

**Live Dec 24, 2026** (`b7582964`, release 13): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51641996666) passed (browser, Chromium and WebKit: 815 passed, 0 failed; database 862; unit 1,039), and Mac-only 72 passed, 0 failed. Also in this release: the class news form takes no typing until the page is ready.

## Hand test

1. Grade a hand-in with a rubric. With a row left, there's no **Override the score**.
2. Score the last row, press **Override the score** and type a higher score. The big number
   changes and says what the rubric gives.
3. As the Test student, open the hand-in: both numbers are under the rows.
4. Press **Use the rubric's score**. The line is gone for the student.
5. Do the same in **Grade answers** on a quiz question with a rubric.
