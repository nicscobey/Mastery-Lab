# Needs grading

Branch `needs-grading`, on top of student view and look 38. Nic picked the
layout from
mockups on Dec 22 ("A: list at the top").

- **Home** has a **Needs grading** list at the top, across all classes: each
  piece of handed-in work without a score, the longest waiting first. Each
  period has its own button with a count ("Grade Period 2 (12)") that opens the
  first student still to grade.
- **A class's Overview** has the same list for that class, and it follows the
  period buttons at the top. "See them in Grades" opens Grades on its Needs
  grading filter.
- **Counts** on the Grades tab, beside each class in the My Classes list, and "21 to grade"
  on the row in Units.

## Migration

`20270310120000_mastery_lab_work_to_grade.sql`: one new function,
`work_to_grade()`, that only reads. No table, stored score or grade changes.

**The database can go live before the code,** after student view's
(20270228120000), which it needs. Spot check (`true`):

```sql
select has_function_privilege('authenticated', 'public.work_to_grade()', 'execute')
   and not has_function_privilege('anon', 'public.work_to_grade()', 'execute') as ready;
```

## Decisions to look at

1. **Only hand-ins are listed,** because practice, labs, videos and assessments
   score themselves. Essays should join the list when they're built.
2. **What counts** is exactly what Grades calls Needs grading: the student's
   newest version has no score. A note alone isn't a score; a zero is. Work
   handed in again after a score counts, and is marked "handed in again".
   Excused work, removed students, archived work and the Test student don't.
   Papers that are checked in with no typed score are listed too, since
   `papers-follow-up.md`: files open the grader, papers open Grades.
3. **"Waiting since"** is when the oldest of that work was handed in.
4. **The first 6 pieces of work show;** the rest open under "N more to grade".
5. **"21 to grade" in Units opens the hand-in's Results,** where every period is
   listed, since the work can be in several periods.
6. If the counts can't be read, the pages still open: the list says to refresh,
   and the counts are left out.

## In the new look (38)

The counts beside each class are in the list My Classes opens, and in the menu
on phones. The round count is white on the navy top and the phone menu, and navy
on white and gray: `.to-grade-count` in `app/look.css`.

## Checks

Unit tests: grouping and order. Database tests: the counts match Grades' own
Needs grading, and leave out excused work, the Test student, removed students and
other teachers' classes. Browser: `e2e/98` (Chromium and WebKit). It opens the
grader from Home, grades, checks every count goes down, checks a phone, and
checks the "Nothing to grade right now" message.

Also fixed, found by the cloud checks: in student view, switching period right
after a page opened could leave the "Switched to Period 2" words unsaid for
screen readers. `e2e/96` now tests it. The dragging tests in `e2e/07` and
`e2e/94` now wait for "Saving…" to finish before they reload the page.

## Hand test

1. As a student in a test class, hand in a photo for a hand-in.
2. As the teacher, open Home. **Needs grading** is the first list, with that work
   in it and a button for its period.
3. Press My Classes: the class has the same count beside it.
4. Press the period's button. The grader opens on that student.
5. Give a score, then go to the class. The count on the Grades tab went down by
   one, and so did the menu's.
6. Open Units. The hand-in's row says how many are left to grade, if any.
7. On your phone, open Home. The list is easy to read and to press.
