# Papers, five follow-ups

Branch `claude/papers-follow-up`, live since December 31, 2026
(release 12, main `d01e8ae6`).

1. **Units opens faster.** Its count of papers to check in is worked out all at
   once. With 20 paper hand-ins and 150 students: about 350 ms before, 25 ms
   now, and 7 ms once they're all in. The counts are the same.
2. **Papers with no score are in Needs grading**, on Home, the class's page and
   the helpers' page, with **Type scores**, which opens Grades on that work. A
   semester's "left to grade" counts them. Files keep their Grade buttons, and
   work handed in both ways shows both.
3. **Unit work says "Done"** for scored work done in class, not "Handed in".
4. A line in `e2e/89-how-submitted` waited for a bar by a name that doesn't
   exist, so it checked nothing. It waits for the real one now.
5. **A score typed in Grades counts as a paper's score.** It didn't: where there
   was no score yet, Grades stores it as "Fill in empty scores" does, and the
   pages for papers looked only for the other kind. The two are told apart now
   (`score_changes.by_hand`), so a filled-in 50 for missing work still doesn't
   say a paper came in. "Undo filled-in scores" leaves typed scores alone.

## Database

`20271214235930_mastery_lab_papers_to_grade.sql` (December 14, 2027, 23:59:30),
before the app. It adds the column `score_changes.by_hand` (false for every score so far),
which `set_grade_entries` fills in, and teaches `private.paper_state` to read it.
It changes three functions that only read, `papers_to_check_in`,
`work_to_grade` (one more column, `papers`) and `private.term_left`, and adds
`private.paper_to_grade`. No stored score changes. Until the new app is up, the
old one can show a period's button twice for work handed in both ways.

Needs grading is asked for on every teacher's page. Its part for papers takes
about 5 ms with 3,000 papers in and scored.

**Many schools** must start from this text of all five functions.

## Decisions to look at

1. A paper waits from when it was checked in, not from when the work was due.
2. A typed zero is a score, as it is for files.
3. Work done in class never waits: nothing says who did it.
4. In Grades, a paper with a typed score is no longer under Needs grading.
5. Scores typed before this release, on work changed to **On paper** later, don't
   count as checked in: which were typed and which filled in isn't known. Check
   in papers, Everyone, settles it.
6. As before, "Curve scores" leaves out scores typed where there was none, so
   papers can't be curved. Worth changing if teachers ask.

7. A paper from a student who joined after the due time counts in a semester's
   "left to grade", but isn't in Needs grading. Files have the same difference.

## Hand test

1. In Materials, set a hand-in to **On paper** and assign it.
2. Open Check in papers and tick two students. On Home, Needs grading lists it
   with 2 papers.
3. Press **Type scores**. Grades shows only that work.
4. Type both scores. On Home, it's gone from the list.
5. Set another to **In class**, type a score, share it, and open the unit as a
   student: it says **Done**.
