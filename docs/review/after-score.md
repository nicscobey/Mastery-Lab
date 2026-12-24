# After a score: skills that cost points, and "Practice what you missed" (Dec 24, 2026)

Branch `claude/release-10`, on `8823f1d`: this, the new Grades page
(`docs/review/grades-page.md`) and the Canvas import fix for matching questions, joined. How it works and why:
`docs/after-score-design.md`. Deploy approved by Nic (Dec 24), once built and tested.

- **Students:** under the score, the skills that cost them points and the questions that
  did. When you turn it on, **Practice what you missed**: new questions on just those
  skills until each is right 4 times out of the last 5.
- **You decide on each quiz or test** whether they can practice, and whether it earns
  points back (a quarter, half or all of what the skill cost) and for how long. Course
  defaults have the same choices. It all starts off.
- **Results › By skill** shows who lost points and who has practiced, and can turn it on
  after scores are out.

- **Grades page:** What to do next lists the skills to practice and what they'd add, and
  an opened score names the skills that cost points. Observers read the same.

## Migrations

`20270610120000_mastery_lab_after_a_score.sql`: three settings on assessments (plus when
points back was turned on), two new tables for the practice, six new functions, and new
versions of the functions behind the counted score, course defaults, duplicating, skill
levels and question pictures. **Database first;** the app that's live now works with it,
and nothing changes until a teacher turns it on. Spot check (0):

```sql
select count(*) from public.assessments where practice_missed or points_back <> 0;
```

`20270611120000_mastery_lab_missed_on_grades.sql`: two functions that let a linked
observer read what the student does. In order: `20270601120000` (the Grades page),
`20270610120000`, `20270611120000`, all before the app.

## Decisions to look at

1. **One setting for the whole quiz or test,** for all its periods. The drawing said
   "Turn it on for Period 2".
2. **Students see the skills even with the practice off.**
3. **The time to earn points back starts** when the score comes out, or when you turn
   points back on, whichever is later. It ends at 11:59 PM.
4. **Changing the share changes points already earned.** The setting warns first.
5. **A skill needs 5 other questions** to be practiced: not on the quiz, not on a paper
   of theirs, and not held for another quiz or test.
6. **None on a score you typed in,** on excused or Not graded work, or in a closed semester.
7. **Results open on the questions that cost points,** with a button for all of them.

## Checks

Run in the cloud: typecheck, lint, production build, 1,001 unit tests (new:
`after-score.test.ts`; one in `safe-fetch.test.ts` can't run there, no network), all
819 database tests (new: `after-a-score.test.mjs`), and the browser specs nearest this work in
Chromium: three runs with 180, 78 and 124 passing (some in more than one), the one failure
fixed and passing. Not the whole browser suite (new: `83-after-score.both`, which covers a phone's
width both ways). `82-placed-answers` now opens "Show all" first, because a question with
full points is behind it. The full database run failed in five
files; each was looked at, and each file passed when run again. The inventory lists, the
Test student list and the starting defaults needed the new functions and settings (the three
new functions that read the class list were checked: two ask about one student, one leaves
the Test student out). `skill-status-speed` compares skill levels with the old definition,
which can't count this practice, so it now compares every student without any.
`passage-draw`'s random draw picked the same passage 8 times, about 1 run in 128.

**After joining the three branches:** typecheck, lint and production build; 1,011 unit
tests (the same one can't run there); all 832 database tests in one run, none failing; and
119 browser tests in Chromium, none failing (`82-placed`, `83-after-score`, `86` to `93`,
`96` to `98`, `99-canvas-grade-setup`). Joining also fixed one thing: a score typed over a
quiz or test in Grades no longer promises points back.

**Live Dec 24, 2026** (`291424f`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51562048125) passed (browser 762, 0 failed;
database 832; unit 1,011), and Mac-only 72 passed, 0 failed. One Units test (`02-units` 14a)
failed the first time and passed when run again: it reloaded the page before a save had
finished. All 42 functions on the live database match the migrations, no stored answer or
score changed, and points back is off everywhere.

## Hand test

1. Open a quiz or test students have finished, then a period's results. Under **By
   skill**, press **Turn it on**.
2. In its **Settings**, under Grading and results, set "Does it change their grade?" to
   **Yes**, with Half and 1 week. Press **Save changes**.
3. Press **See as a student**, take the quiz and miss a few on purpose. (If its answers
   show later, close it.)
4. On the result, do the skills and points lost look right? Do the question numbers go to
   the questions?
5. Press **Practice what you missed**. Get one wrong, then press **Next question**. Does
   the next one come from the other skill?
6. Switch to another tab and back. Is there a new question, and a note that says why?
7. Finish a skill (4 right). Does it say how many points came back?
8. Press **End session**. Does the score show both numbers?
   Before you finish them all, open **Grades**: is the practice under What to do next, and
   are the skills in the opened score?
9. In the class's **Settings › Course defaults › Assessments**, turn it on. Does a new
   quiz start with it, and an old one stay as it was?
