# Letter grades (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, after excused work. Design:
`docs/letter-grades-semesters-design.md`, step 2 of its build order.

- **A letter beside the class grade** in Grades, on the student's page, on the
  student's own Grades tab, in the export ("Letter grade") and, as the scale,
  in the syllabus. Single items and categories keep their percent.
- **Admin › Grading:** the school's letter scale (plus and minus, plain, or
  your own) and rounding. A change waits until **Apply**, and **Undo changes**
  forgets it. One class can have different settings; only what's changed there
  is different, and it can go back to the school's.
- **Class settings › Letter grades:** the teacher's switch, on to start, and
  the scale, marked "Set by your school".

## Migration

`20270222120000_mastery_lab_letter_grades.sql`: two small settings tables only
an admin can read, `courses.show_letters` (on), the admin's and teacher's
functions, and new versions of the three functions that give pages the class
grade and syllabus, each with one more field. No stored score or grade changes.

**The database can go live before the code, and must.** Spot check (12, `true`; then 0):

```sql
select jsonb_array_length(settings -> 'scale'), settings -> 'round_up' from public.school_grading;
select count(*) from public.course_grading;
```

## Decisions to look at

1. **Apply says how many classes and students use the setting, not how many
   letters change.** The plan showed "changes 212 students' grades". Working
   that out would mean reading other teachers' grades, which admins can't do.
2. **The letter comes from the number on screen.** With "Don't round", 89.96%
   shows as 90% and is an A−, so a student never sees 90% beside a B+.
3. **"Go back to the school's settings" happens right away,** without Apply.
4. **A period's average** has no letter.
5. **The scale isn't kept per school year yet.** Semester dates bring school years in.

## Checks

Unit tests cover every cutoff of both scales, 89.45 and 89.44, and worked-out
grades that computer arithmetic puts just under a cutoff. Database tests run as
the admin, teacher, another teacher and student. Browser: `e2e/89`.

## Hand test

1. As a teacher, open **Grades**. Each class grade has a letter. Is it easy to
   read beside the percent?
2. Open **Class settings › Letter grades**. Turn the switch off: the letters
   are gone from Grades. Turn it back on.
3. As a student, open **Grades**, then "How your grade is worked out". Is the
   letter scale clear?
4. As an admin, open **Admin › Grading**. Pick "Plain A to F". It says "Not
   applied yet". Press **Undo changes**.
5. Pick a class and press **Use different settings**, then "Make your own".
   Is the table easy to edit?
6. Open the same pages on a phone.
