# Quarters and the other semester choices (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, after closing a semester. Design:
`docs/letter-grades-semesters-design.md`, step 6, the last of its build order.
Your school doesn't need any of these, and nothing changes until an admin
applies one.

**Admin › Semesters › How semester grades work,** for every class, or for one
class under "Classes with different settings":

- **Grades are given for:** semesters; semesters and quarters; the whole year.
- **When a new semester starts:** grades start over, or carry on all year.
- **Semester grade, with quarters:** all the work together, the average of the
  quarters, or shares such as 40/40/20 with an exam.
- **Year grade:** none, or the average of the semesters.
- **Late work after a semester closes:** can be handed in, or no more hand-ins.

A change is saved as it's made and does nothing until **Apply**.

With quarters, Grades opens on the current one with the semester's grade beside
it. "Counts in" lists the quarters (and the exam, if it has a share). Each
quarter gets "My grades are ready" and Close, like a semester. Teachers see the
choices in Class settings but can't change them.

## Migration

`20270226120000_mastery_lab_quarters.sql`: columns for the choices, the quarter
dates and a teacher's pick; the functions above; and new versions of the ones
that say where work counts. Every choice starts as what's live before it, so no
grade changes. No stored score is touched.

**The database can go live before the code, and must.** Spot check (`true`,
then 0 and 0):

```sql
select (select semesters = '{}'::jsonb from public.school_grading) as school_unchanged,
       (select count(*) from public.course_grading where semesters <> '{}'::jsonb) as classes_changed,
       (select count(*) from public.term_dates where q1_ends_on is not null) as with_quarters;
```

## Decisions to look at

1. **A part with no grade yet is left out,** and the others share its part. Early
   in Semester 1, a 40/40/20 grade is just Quarter 1's.
2. **The exam is whatever work the teacher marks** under "Counts in". Without an
   exam share, that work goes back to counting by its date.
3. **A closed quarter's saved grade is the one its semester uses.** If a student
   can't see that saved grade yet, their semester grade uses the scores they
   can see, so it can differ from the teacher's until everything is shared.
4. **"Carry on all year" turns off shares and the year grade,** since Semester 2's
   grade is already the whole year's.
5. **Semesters, quarters or the whole year can't be switched while a semester is
   closed.** Reopen it first, so a closed grade never disappears.
6. **"No more hand-ins" covers graded hand-ins, labs and assessments** that
   counted in the closed semester. Practice stays open.
7. **Quarters need their own two dates.** They're filled in from the school
   calendar, or estimated, and used once an admin presses "Use these quarters".

## Checks

Unit tests work out every combination on paper-checked numbers. Database tests
run as the admin, teacher and student: who may change what, where work counts,
closing one quarter, and refusing late work. Browser: `e2e/93`.

## Hand test

1. In **Admin**, give one class different settings: semesters and quarters, and
   shares of 40/40/20. Is each choice clear before you press Apply?
2. Under that class's dates, check the quarter dates and use them.
3. Open the class's **Grades**. Is it clear which grade is the quarter's and
   which is the semester's?
4. On an assessment's page, set **Counts in** to the semester exam.
5. As a student, open **Grades** and pick Semester 1. Does "What it's made of"
   make sense?
6. Go back to the school's settings for that class.
