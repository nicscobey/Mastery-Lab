# The score so far, while a quiz or test is being graded (Dec 29, 2026)

**Joined for release 9** in `claude/release-9`, with the lock for leaving a quiz (`leaving-a-test.md`). The two meet when a locked-out student has
answers the teacher grades: `supabase/tests/leaving-and-score-so-far.test.mjs` and
`e2e/83-leaving-and-score.both.spec.ts`. Each migration now drops its own helper at the end, so both can
run one after the other in the same session.

Branch `claude/score-so-far`, on `claude/release-after-next` (`971534f6`). **Live since Dec 29, 2026, evening** (release 9, `9eccdc85`). Nic approved the
drawings and the build on Dec 28, 2026. The rules are in
`docs/assessments-design.md` §7.4.

- **Students:** when a quiz or test has questions their teacher grades, they see their points on the
  questions scored right away ("36 of 40 points"), and how many are still being graded.
- **It isn't in the class grade** until the teacher finishes that student's paper. No percent, no letter.
- **Teachers:** Results says "36 of 40 so far" and "2 answers to grade, 10 points" for each student, and
  releasing before the grading is done says who sees what.

## Migration

`20271214235500_mastery_lab_score_so_far.sql`. It only adds: a score so far on the student's result and
class grade, and three new functions (`my_score_news`, `test_scores_so_far`, `my_test_hand_graded`).
Three functions change (`private.results_released`, split in two with the same answer;
`get_assessment_result`; `my_class_grade`), read where they stand and stopped with an error if the text isn't
the one expected. No tables, and no stored score changes. **Database first:** the app that's live now
works with it and shows nothing new. The new app doesn't work without it.

A partial score can't leak from the database: a student's result has points only for the questions that
score themselves. Points or comments already given on the others, the right answers, and which ones were
right stay out until the paper is finished. `my_class_grade` still counts nothing for it.

## Decisions to look at

1. **A written answer left blank** scores 0 by itself, but the student sees it as "still being graded"
   until the paper is done, so the count can't hint at a score. The teacher's count leaves it out.
2. **Handed in late:** one more sentence, "It was handed in late, so points may come off the final score."
3. **Before starting,** when scores show right after submitting, the page says they'll see a score so far
   first (or, when every question is graded by hand, that the score comes later).
4. **Observers' Home** still lists only final scores. They see the score so far in Grades.
5. **No Home news** about a part score that was already on the screen right after submitting.
6. **"About attempt 1"** heads what's below when a newer attempt is still being graded.
7. **Several attempts, one still being graded:** Home says "Your score now, from attempt 1, is ready. Attempt 2 is
   still being graded", not "final". When the average counts, the finished attempt's score stays on the test page,
   and the class grade waits for the average.
8. **Every attempt graded:** the page shows the score that counts ("Your score" while another attempt is still offered,
   on Home too, then "Your final score"), the same number on the quiz page, in Grades
   and for the observer, to one decimal place. With the average, the attempts are listed under it, and grading any of
   them is news again. Right after submitting a second attempt, the page says which attempt it is and which one counts.
   Handed in late, the big score is after the deduction under every rule, with "Handed in late: 10% off. Before that,
   it was 7 / 7 points · 100%." under it. Everywhere, a late deduction is said as a percent ("10% off", "Late −10%"),
   never as points, also where Grades shows scores as points.
9. **The start page** also says "a score so far" when scores show after closing, or when the teacher releases them.

## Checks

Run in the cloud: typecheck, lint and production build; 1,514 unit tests (new: `score-so-far.test.ts`; one in
`safe-fetch.test.ts`, untouched here, can't finish there); the database suite (new: `score-so-far.test.mjs`,
now 14 tests, asking as the student, a classmate, an observer and teachers): 1,156 passed and 5 are skipped there.
Two didn't pass in that one run, and both pass in a run of their own: `faster-big-class` ran out of time on the
busy computer (36 of 36 alone), and one new test was being changed while it ran. The definitions with and without
the migration were compared: only the three functions above differ.

In the browser: 156 tests in Chromium (`15` to `17`, `22`, `29`, `82` to `87` nearest this work, `98`), and 36 in
WebKit (`83-score-so-far.both`, `83-after-score`, `87-class-grade`, `87-grades-page`, `98-home-news`), none failing.
The pictures at computer and phone width were compared with the approved drawings. Not run: the whole browser
suite, and GitHub's checks.

**After the separate retest** (which passed on `8bf069e7`), decision 7 was added. Run again: the unit tests, the 14
database files that read a result (two new tests), this work's browser file in both engines (9 tests each), and 24
tests of Home, News and the page after a score in Chromium. None failing.

## Hand test (about 5 minutes)

Use a made-up class with a test that has a few multiple choice questions and one written question, with
Show scores on "When you release them".

1. On the test's Settings, under Show scores, read the green line about the score so far.
2. As the student, take the test and submit. No score shows yet.
3. As the teacher, open the period's results. The student has points "so far" and an answer to grade.
4. Press **Release results** and read what it says before you agree.
5. As the student, open Home. It says part of the score is ready, without the number.
6. Open the test. You see the points so far, the bar, and the question still being graded.
7. Open Grades. The test is under Waiting for a score, "Being graded", and isn't in the class grade.
8. As the teacher, grade the written answer.
9. As the student, open Home, then the test. You see the final score, with its two parts.
10. Open Grades again. The test now counts.
