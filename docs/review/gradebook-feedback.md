# Gradebook feedback (Nic, Dec 22)

Branch `claude/project-thread-g6ai23`, from `main` (`6712b54d`, with `1fb682b` merged in). Design:
`docs/class-grade-design.md` (rules 1 and 8, Filters, Points or percent).

- **Averages** (class grade and Unit average) count work once it's handed in,
  graded and shared, whether or not its due date has passed.
- **Filters:** students, items, status, type, category and due dates, several
  at once, with search. Export CSV follows them.
- **Period names** stay visible when the table is scrolled right.
- **Points or percent** for each item, with a default in Class settings.
- **Group by period** can be turned off: one list by name, remembered for the
  class. On to start with, as today.
- **Item names** at the top link to the item's page.
- **Dropdown arrows:** every dropdown in the app uses one arrow with room
  around it. An earlier polish pass fixed only buttons that open menus.
- **Also fixed, found by the checks:** in the hand-in grader, a score typed the
  moment the page opened could vanish without saving. The boxes now wait until
  the page is ready. It was there before this branch.
- **More contrast** on Grades and Units is in `docs/roadmap.md` for later.

## Migrations

`20270219120000_mastery_lab_grade_view.sql`: two columns that say how scores
are written (`courses.grade_view`, `activities.grade_view`), both starting as
today, and two functions for the class's teacher. No score, grade or attempt
is touched.

`20270219130000_mastery_lab_grades_by_period.sql`: one column for Group by
period (`courses.grades_by_period`, on to start with) and one function for the
class's teacher. Again no score, grade or attempt is touched.

**The database can go live before the code, and must.**

`faster-my-tests` went live on Dec 22, just before these. They change none of
the functions it replaced. The dry run before a deploy should list only these
two; anything else, stop.

Spot check after pushing (`mixed` and `true` only; then 0; then three rows, each `true`, `false`):

```sql
select distinct grade_view, grades_by_period from public.courses;
select count(*) from public.activities where grade_view is not null;
select p.proname,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute') as signed_out
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('set_course_grade_view', 'set_item_grade_view', 'set_course_grades_by_period') order by 1;
```

## Decisions to look at

1. **Your class grade is now the same number the student sees.** Before, yours
   included scores you hadn't shared. Now "1 score not shared" is under it.
2. **An item's own average** (bottom of its column) still counts scores you
   haven't shared, so you can see how a class did before sharing.
3. **Missing work, unchanged:** past its due date with nothing handed in, it
   counts as 0%, or as the class's missing-work grade if you set one.
4. **Practice under way** still waits for its due date, unless the student is
   proficient in every skill: until then it isn't finished.
5. **Filters never change a grade or an average.** "P2 average" is always all
   of Period 2.
6. **The class's default starts as today:** points for assessments, percent for
   the rest. The other choices are Percent and Points.
7. **Export CSV keeps percents**, whichever way the page shows scores.
8. **Group by period is remembered for the class**, not for one visit. Off, the
   average for each period isn't shown, only the one for all periods.
9. **Periods** are still picked with the chips, one or all, not several.

## Checks

- **On GitHub, for every push:** typecheck, lint, unit tests, build, the
  database suite and the browser suite. Results:
  https://github.com/nicscobey/Mastery-Lab/actions?query=branch%3Aclaude%2Fproject-thread-g6ai23
- **New tests:** averages and filters (unit), the three new functions as teacher,
  student and another teacher (database), and filters, points or percent,
  grouping, scrolling and links (spec 09), and the grader's boxes while the page
  is still loading (spec 85).
- **Not run yet:** the Mac-only tests (3D labs, photo hand-ins in WebKit). They
  run before a deploy.

## Hand test

1. Open **Grades** and scroll right. The period names stay at the left.
2. Look at a student with a graded, shared quiz that hasn't closed yet. It's in
   their Unit average and Class grade.
3. Click **Status**, check Missing and Late, then **Students** and pick two.
   Is it clear what's on, and how to turn it off?
4. Click an assignment's name at the top. Its page opens.
5. Switch one column to **Points**. Is the switch easy to find without being in
   the way?
6. In **Settings › Grades page**, pick Points. The other columns follow.
7. With all periods showing, uncheck **Group by period**. Is one list, with the
   period under each name, easy to read? Check it again to go back.
8. Open any text editor, and look at Text color, Highlight and Box. The arrows
   have room. Do any other dropdowns look odd?
