# Class grade

Branch `class-grade`, from `main` (`90e5971`), not pushed. Design:
`docs/class-grade-design.md`.

- **Teachers:** a Class grade column in Grades (every unit, weighted by the
  class's categories), the same column in the export, and the breakdown on
  each student's page.
- **Students:** a Grades tab on each class: their grade so far, Missing work
  first, their categories, and every graded item in words.

## Migration

`20270217120000_mastery_lab_class_grade.sql`: six new functions, nothing else.
No table, column, view or existing function changes, and no stored score or
grade is touched. **The database can go live before the code, and must:** the
new pages need these functions.

Spot check after pushing it (three rows, all `true`, `false`):

```sql
select p.proname,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute') as signed_out
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('my_class_grade', 'student_class_grade', 'class_grade_setup')
 order by 1;
```

## Decisions to look at

1. **Every item in a category counts the same**, whatever its points. The
   first builder design and Settings said "total points" for classes that
   don't weight, but practice and labs have no points, and the syllabus
   already told students every item counts the same. Settings now matches.
2. **Items with no category don't count** once a class has categories
   ("Not graded", as Settings says). Labs and hand-ins had no category picker
   at all, so Grades now lists what isn't counted, with a picker beside each.
3. **Students see the class grade as soon as this is live**, in every class.
   There's no switch to hide it. Say so if you want one.
4. **The plain "Average" column is gone from All units** (and its export), so
   there's one overall number. A single unit still has its Unit average.
5. **Extra credit for stars now counts in the class grade**, from its due
   date, as points added to its category's average. It can pass 100%.
6. **Your number and a student's can differ** until you share a score. Grades
   says "Student sees 85%" when they do.
7. **Left out of this step:** drop the lowest scores, letter grades, quarters
   and "What do I need?" (still in the roadmap). Parents don't see grades.

## Security self-review

- Each new function checks the caller, sets `search_path = ''`, and is granted
  only to signed-in people; the three helpers are granted to no one.
- `my_class_grade` reads the gradebook views **as the class's teacher**, for
  the caller's own rows only, then puts the caller's identity back. It's the
  one unusual part. It keeps a single set of grading rules. Tested: identity
  restored, and the student still can't read those views themselves.
- Tested as the real roles (`supabase/tests/class-grade.test.mjs`, 9 tests):
  unshared quiz and hand-in scores never reach the student; other students,
  other teachers and removed students are refused; work in a hidden unit or
  not open yet isn't named; late joiner, moved student, extra credit.

## Checks

- Typecheck, lint and the production build pass. Unit tests: 776 pass (11 new).
- Database suite: 614 pass (9 new; the permissions list updated).
- New browser spec `87-class-grade` (Chromium and WebKit): 11 pass.
- **Full browser suite:** 544 passed, **2 failed**, 18 skipped, in 48
  minutes, with other work running on the same Mac. Both passed when rerun
  once on the same build:
  - `28-late-policy` (turning the policy off): the save took 8 seconds and the
    page said "STEMwise is busy right now".
  - `41-lab-speed` (density): 29.7 frames a second, needs 30; 34 on the rerun.

  Neither is code this branch changes. A deploy still needs one full run with
  0 failed.
- Changed on purpose in `09-grades` and `05-student`: the new column, the new
  export column, the missing All units average, and the new student tab.

## Hand test

Use a class with students, gradebook categories and some past-due work. Two
windows help: one as you, one as a test student.

1. As you, open the class's **Grades**. Each student has a **Class grade**
   right after their name. Does the line above the table explain it clearly?
2. Pick a student and check the number against what you'd expect from your
   category weights.
3. If a yellow note says some graded items aren't in the class grade, open it.
   Is it clear what to do? Pick a category for one: the grades change, and the
   message at the bottom offers **Undo**.
4. Click a student's class grade. Their page shows each category with its
   average. Is anything you'd want to know missing?
5. As the student, open the class and the new **Grades** tab. Can you tell in a
   few seconds what your grade is and what to work on?
6. Open **How your grade is worked out**. Would a ninth grader understand it?
7. Find an assessment whose scores you haven't released. The student's page
   says "Your teacher hasn't shared this score yet", with no number. Your
   Grades says "Student sees ..." under that student's grade.
8. Look at the student's Grades page on a phone. Missing work should come
   right after the grade.
