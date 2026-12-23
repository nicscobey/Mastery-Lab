# Closing a semester (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, after semester dates. Design:
`docs/letter-grades-semesters-design.md`, step 5 of its build order.

- **When a semester ends,** the class's Overview says "Semester 1 has ended. 14
  things aren't graded yet and 22 scores aren't shared", with a link to Grades.
  There, the teacher presses **My grades are ready**.
- **Admin** gets a "Semester 1 has ended" card: which classes are ready, and
  how much is left in the others, as counts. Close every ready class, or one.
- **A closed semester** shows the grade saved then, in Grades, on the student's
  page, on the student's Grades tab and in the export. If work graded later
  would change it, the teacher sees "closed with 85.5% B, would now be 88% B+"
  and **Ask to update**. An admin says yes or no.
- **On the student's class page,** units whose work all counted in a closed
  semester fold up under "Semester 1 · Closed". They still open.
- **Reopen** works for one class or all of them. The teacher then says their
  grades are ready again.

## Migration

`20270225120000_mastery_lab_close_semesters.sql`: four new empty tables (what's
ready and closed, the saved grades, the items a closed semester keeps, and
requests), ten functions, and new versions of six from semester dates.
Nothing is closed or saved by it, and no existing score is read differently.

**The database can go live before the code, and must.** Spot check (all 0):

```sql
select (select count(*) from public.semester_closings) as closings,
       (select count(*) from public.semester_grades) as saved,
       (select count(*) from public.semester_grade_requests) as requests;
```

## Decisions to look at

1. **The grade that closes is the one saved when the teacher pressed "My grades
   are ready".** Admins can't see other teachers' grades, so the teacher's own
   page works them out. If something changes before the admin closes, the
   teacher sees "3 grades have changed since you saved them" and can save again.
2. **An admin can't close a class whose teacher hasn't said it's ready.**
3. **Saving includes scores that aren't shared.** The student sees "Not shared
   yet" in place of a closed grade until every score in it is shared.
4. **What counted in a closed semester stays in it,** even if its due date moves.
   "Counts in", "Runs" and the semester dates can't change for that class until
   the semester is reopened.
5. **Changing the dates before closing** clears "ready", because different work
   may count.
6. **Reopening keeps the earlier saved grades** in the database, marked as
   replaced. No page shows them yet.
7. **A student who left** keeps their saved grade, listed under the closed
   semester in Grades. The student can't see the class any more.
8. **Only students' pages fold closed units.** The teacher's Units tab stays as
   it is, since past units already sit apart there. The current unit never folds.

## Checks

Database tests run as the admin, the class's teacher, another teacher and a
student: who may do each step and in what order, that a student can't read the
saved rows, that an unshared score holds the grade back, and that only an
admin's yes changes a closed grade. Browser: `e2e/92`.

## Hand test

1. In **Admin**, give one class its own dates with Semester 1 ending today.
2. Open that class's **Overview**. Is the message about the semester clear?
3. In **Grades**, press **My grades are ready**.
4. In **Admin**, close the class. Is it clear what's ready and what isn't?
5. Back in Grades, change a score. Does "Would be different now" make sense?
6. Press **Ask to update**, then answer it in Admin.
7. As a student, open **Grades**. Is it clear that this is the final grade?
8. As a student, open the class page. Is "Semester 1 · Closed" clear?
9. Reopen the class, and go back to the school's dates.
