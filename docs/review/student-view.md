# Student view

Branch `claude/project-thread-9q9hmy`, after letter grades, semesters and
quarters. Design: `docs/student-view-design.md`.

**See as a student** is at the top of every class page. It opens the page a
student sees for that one, as the period's Test student, in a magenta frame with
a bar: Switch period, Reset, Leave student view. What you do there is saved like
a student's work, and counts nowhere.

## Migration

`20270228120000_mastery_lab_test_student.sql`: the Test student of each period
(made the first time student view opens there), a rule that leaves it out of
everything a teacher reads unless the page asks for it, new versions of the
functions that count students, and Reset. No stored score, grade or attempt of a
real student changes.

**The database can go live before the code, and must,** after the grading steps'
migrations. Until the code is live there are no Test students, so nothing looks
different. Spot check (`0`, then `true`):

```sql
select (select count(*) from public.test_students) as test_students,
       (select relrowsecurity from pg_class where oid = 'public.test_students'::regclass) as protected;
```

**Supabase's sign-in limit needs no change for student view.** Opening it or
switching period is one sign-in. Password sign-ins count under **token
refreshes** (150 every 5 minutes by default), not under sign-ups. Hitting the
limit says "Student view was opened too many times. Wait a few minutes, then try
again."

## Decisions to look at

1. **Reset clears a whole period:** its work, and extensions, extra attempts and
   excused work you gave the Test student there. "Reset the Test student and
   edit" does the same, in each period where it had started that item, and says
   so first.
2. **Switch period on an item opens the new period's class page,** since an item
   belongs to one period. With one period, there's no Switch period.
3. **No button on pages where you're typing something new** (a new question, a
   new unit's form), so nothing unsaved is lost.
4. **Its row in Grades isn't a link,** since it has no student page. Its scores
   open as usual.
5. **It isn't in a hand-in's or video's Results tab.** Its hand-in opens from
   Grades and in the grader.
6. **Work it's excused from still locks nothing,** but work it has started locks
   the item until Reset, like a student's.
7. **Signing out in student view** signs you out too.
8. The old read-only preview of the Units page is gone; its address goes to
   Units.

## Checks

Unit tests: the wording, the order, and the counts. Database tests run as the
teacher, another teacher, a student and the Test student: who can open it, that
it's in no count, that Reset clears only its work, and that it never holds up or
gets a saved semester grade. Browser: `e2e/96` (Chromium and WebKit), `e2e/97`
(Chromium: a quiz in full screen, and photos), and `e2e/70`.

## Hand test

1. Open a class and press **See as a student**. Is it clear at once that you're
   not in your own account?
2. Open a unit, start a practice, answer two questions. Does it feel like what a
   student gets?
3. Press **Switch period**. Is it clear which period you're in now?
4. Start an assessment and go full screen. Is the bar in the way of anything?
5. Press **Leave student view**. Are you back where you started?
6. Open **Grades**. Is the Test student's row easy to tell from a student's?
7. Open that assessment. Is the note about the Test student clear, and does
   **Reset the Test student and edit** do what you expected?
8. On your phone, open student view and press **Options**. Can you reach
   everything? In Safari, hand in a photo.
