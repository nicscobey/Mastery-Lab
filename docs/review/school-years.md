# School years, new classes and past classes (Dec 24, 2026)

Branch `claude/school-years`, on `main` (`b3d919c`). How it works: `docs/school-years-design.md`.
Drawings approved by Nic (Dec 24). **Going live is not approved yet.**

- **Admins** set up next year early, make its classes from this year's list or a
  spreadsheet, close semesters and years, and can reopen them.
- **Teachers** find every class they've taught under My Classes, and copy a past class, some
  of its units or one thing into a new class, with Undo.
- **Closed classes** open for everyone who was in them, and nothing in them changes.
  Students see scores and notes, not test questions, unless the teacher shows them.
- **Students and observers** find past years below this year's classes.

## Migrations

Four, in this order, all after the live `20270702120000`:
`20271015120000_mastery_lab_school_years.sql`, `20271016120000_mastery_lab_admins_make_classes.sql`,
`20271017120000_mastery_lab_copy_class.sql`, `20271018120000_mastery_lab_closed_classes.sql`.

**Database first, and the app right after.** The app that's live now keeps working with all
four, except that a teacher who isn't an admin can no longer make a class: until the new
app is up they see an error instead of the page saying who to ask. Nothing stored changes:
no class starts out closed, and no score, grade or answer is touched. Spot check, before
anyone closes a year (should be 0):

```sql
select count(*) from public.courses where closed_at is not null;
```

**Joining co-teachers.** These migrations replace whole functions, written from `main`. Any
function co-teachers changes first loses that change if ours runs later unmerged. Found so
far: `update_course`, `work_to_grade`, `teacher_dated_work`, `teacher_news_events`,
`can_read_question_passage`, `can_see_question_picture` (merged on `claude/admin-classes`,
take them from there). Also check `set_course_runs`, `apply_semester_rules`,
`admin_semester_rules`, `my_upcoming_work`, `get_assessment_result` and `my_missed_skills`.

**Left for that joining:** `copy_course` needs both classes to have the same `teacher_id`. A
class handed to a new teacher keeps its first teacher's, so the new one couldn't copy it.
New rows should take the new class's `teacher_id`, and `copy_class` and
`class_copy_choices` should accept any class the person teaches with all its periods. On
`main` alone a class can't be handed over, so nothing is wrong there.

## Decisions to look at

1. **Classes move to "Past years" by themselves on July 1.** Closing is a separate step for
   an admin, because it locks the class.
2. **Closing a year closes every class in it.** It says what's still open first. One class
   can be reopened without the rest.
3. **"Ask to change a grade"** is the only way a teacher changes a closed grade. An admin
   says yes or no, and sees the reason. Students never see the reason.
4. **Reminders to teachers** about grades go to their News, not by email.
5. **Copied units arrive hidden,** and dates move by whole weeks. A date that would already
   have passed is left off, so nobody starts with missing work.
6. **Class news is copied as drafts.** Students, their work and grades never are.
7. **Undo a copy** works until a student has started something from it.
8. **One thing** goes to the unit with the same name, or to a new hidden unit.
9. **To add a period,** an admin makes the same class again with the new period. Teachers
   can rename and archive periods, not add them.
10. **Changing when a class meets** warns first, because it changes which semester grades
    count.
11. **Past classes leave** a student's Home, menu and News, and a teacher's to-do lists.
    A student's Classes page now shows the grade beside each class.
12. **A closed class has no Overview tab for students,** which the drawing had: it would
    only show what's coming up. Old class news isn't shown to students there.
13. **A single period a teacher archived** still says "archived". That didn't change.

## Checks

Run in the cloud: typecheck, lint and production build; all 875 database tests; the unit
tests (one in `safe-fetch.test.ts` can't run there, no network); and every browser test in
Chromium except the 3D lab files, which need the Mac. Two database tests and seven browser
tests expected the old pages or "past years show nothing"; they now expect the new ones,
and pass. New: `school-years.test.mjs`, `copy-class.test.mjs`, `school-years.test.ts`,
`my-classes.test.ts`, `class-copy.test.ts` and `95-school-years.both`.

**Not run yet:** Safari (WebKit), and `--mac-only` (the 3D labs and photo hand-ins). Both
need the Mac before this goes live, and everything again once it's joined with the releases
before it.

## Hand test

1. As an admin, open **Admin**, **School years**, and press **Set up 2027–28**. The dates are
   filled in from this year's. Save.
2. Press **+ New classes**, start from this year's list, leave one row without a teacher, and
   make them.
3. As a teacher, open **My Classes**. The new class is under next year, marked Empty. Press
   **Copy in a past class** and copy everything.
4. Open its Units. Everything is hidden and dated a year later. Press **Undo**, then copy one
   unit instead.
5. As an admin, on **School years**, close both semesters of a past year, then the year.
6. As its teacher, open the class: a line on top says it's closed. Try **Copy** on one item.
7. On its Grades, press **Ask to change a grade**. As an admin, change it on School years.
8. As a student from that class, open **Classes**, then the class under past years. Open a
   test: you see the score, not the questions.
9. As the teacher, open the closed class's **Settings** and choose to show questions. The
   student sees them now.
10. As an admin, press **Reopen** on the year.
