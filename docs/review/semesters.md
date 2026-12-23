# Semester dates (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, after drop the lowest. Design:
`docs/letter-grades-semesters-design.md`, step 4 of its build order.

- **Admin › Semesters** has the school's four dates, filled in from the school
  calendar ("Semester 1 ends", "End of First Semester"), or an even split
  marked "Estimated". Nothing changes until an admin presses **Use these
  dates**. One class can have its own dates, and either can go back.
- **Grades** gets Semester 1 / Semester 2 at the top and opens on the current
  one. The table, the class grade, the letter, dropped scores and the export are
  all for that semester. The student's Grades tab works the same way.
- **Counts in** is on every graded item's page: "Semester 1 (from its due
  date)", or the semester you pick.
- **Runs** is on the New class and Edit class forms: all year, or one semester
  only, which keeps one grade.

## Migration

`20270224120000_mastery_lab_semesters.sql`: a table for the dates (empty), three
columns that start as today's behavior (`courses.runs` all year,
`activities.counts_in` none, `school_calendars.term_events` empty), six
functions, and new versions of the class grade functions and the calendar sync.
No score is changed. No class grade changes until an admin uses dates.

**The database can go live before the code, and must.** Spot check (all 0):

```sql
select (select count(*) from public.term_dates) as dates,
       (select count(*) from public.courses where runs <> 'year') as one_semester,
       (select count(*) from public.activities where counts_in is not null) as picked;
```

The school calendar's semester events arrive with its next daily sync, so the
dates may say "Estimated" until the day after the deploy.

## Decisions to look at

1. **The break counts in Semester 2.** Anything due after Semester 1's last day
   is Semester 2.
2. **Semester 1 stays the current one until Semester 2 starts,** so Grades
   opens on it all through the break.
3. **An item with no due date** uses the day it opens.
4. **Choosing a semester in Grades shows all units,** since units can belong to
   one semester.
5. **An item due in different semesters in different periods** shows in both,
   and a cell from the other one says "Counts in Semester 2".
6. **Extra credit for stars** counts with its practice.
7. **The admin sees how many students and classes a change reaches,** not how
   many grades change. They don't see students' work, and that count needs it.

## Checks

Unit tests cover reading the calendar's words and the even split. Database tests
run as the admin, the class's teacher, another teacher and a student, and cover
the last minute of the semester, the break, a student's extra days and one
class's own dates. Browser: `e2e/91`.

## Hand test

1. Open **Admin**. Are the filled-in semester dates right, and is it clear where
   they came from?
2. Press **Use these dates**, then open a class's **Grades**. It opens on
   Semester 1.
3. Switch to Semester 2 and back.
4. Open an item due near the break, then **Settings**. Does "Counts in" make sense?
5. Pick the other semester there. The item moves in Grades.
6. As a student, open **Grades**. Is it clear which semester the big number is for?
7. In **My Classes**, press **Edit class**. Is "Runs" clear?
