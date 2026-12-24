# A better Grades page, for students and observers (Nic, Dec 23 and 24)

Branch `claude/grades-page`, on main `8823f1d`. How it works and why:
`docs/grades-page-design.md`.

- **Students:** Grades opens on the grade and what changed it this week, then **What to
  do next**, **What if?**, and every score in four groups. Opening a score shows how the
  class did: a sentence and a bar, with the box plot one tap away.
- **Observers** (they were "parents"): the same page for each student they follow, and a
  **Change student** button. Until now they saw no grades.
- **You:** Class settings has a **Class comparison** switch for each class.

## Migration

`20270601120000_mastery_lab_grades_page.sql`: one column (`courses.show_score_comparison`,
on), one table (`grade_page_views`: what's new since each person's last look, and whether
they hide comparisons) and eight functions. **Database first;** the app that's live now
works with it, and no score or grade changes. Spot check (0):

```sql
select count(*) from public.grade_page_views;
```

## Decisions to look at

1. **"Observer" is the word everywhere on screen.** In the code and web addresses it's
   still `parent` and `family`.
2. **Observers already linked see grades as soon as this is live,** never before the
   student does.
3. **The class comparison starts on** (approved Dec 23: on, with a switch per class). It
   counts all periods of the class, needs 10 scores, and leaves out the Test student and
   students who left. Each person can hide it for themselves.
4. **A class with a grade opens on Grades** from an observer's list, with Overview beside
   it. An observer with one student goes straight to that student.
5. **A score you typed for work never handed in is under Scored** ("Entered by your
   teacher"), not Missing.
6. **Work waiting for a score isn't in the goal's math,** and the page says so.
7. **Pretend scores are never saved.** Leaving the page clears them.

## Checks

Run in the cloud: typecheck, lint, 1,003 unit tests (one in `safe-fetch.test.ts` can't run
there, no network), and all 820 database tests (one guard list needed the new function
that reads a student's own classes; that file passes again). In Chromium, 22 of the 122
browser spec files: the new `87-grades-page`, and the others for grades, semesters,
observers, a class's Overview and settings, the sidebar and the look. **The full browser
suite hasn't run yet:** GitHub's checks and the Mac-only tests come before the deploy.

With 150 students and 30 graded items, each new function answers in under 0.1 seconds.

Older specs changed where the page did: a row now opens to a button for the work, an
observer's class shows its grade, and the words "observer" and "students".

## Hand test

1. As a student with scores, open a class, then **Grades**. Does "What to do next" name
   the right work first?
2. Under **What if?**, pick a grade. Does the percent it asks for look right?
3. Press **Try other scores** and type one. The yellow strip shows the pretend grade.
   Press **Clear scores**.
4. Open a score that 10 or more students have. Read the sentence, then open the box plot.
5. Press **Hide class comparisons**, then open another score. It stays hidden until you show it again.
6. As the teacher, open **Settings** in the class and turn off **Show how the class did on each score**.
   Reload the student's page: it's gone.
7. As an observer with two students, compare the grades you see with each student's own,
   and press **Change student** inside a class.
8. Print the page, or save it as a PDF.
9. Do steps 1 to 4 on a phone.
