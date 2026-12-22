# Class grade

Branch `class-grade`, from `main` (`90e5971`), not pushed. Design:
`docs/class-grade-design.md`.

- **Teachers:** a Class grade column in Grades (every unit, weighted by the
  class's categories), the same column in the export, and the breakdown on
  each student's page.
- **Students:** a Grades tab on each class: their grade so far, Missing work
  first, their categories, and every graded item in words.
- **Every graded item has a category**, and bigger items count more.

## Migrations

1. `20270217120000_mastery_lab_class_grade.sql`: seven new functions, and one
   new column, `activities.points` (10 for everything until a teacher changes
   it; used for practice and labs only). `duplicate_review` also copies it.
2. `20270217130000_mastery_lab_category_required.sql`: once a class has
   categories, graded work can't be assigned without one or lose its own.
   Triggers on the five assignment tables and on video questions; the same
   check in `set_item_category` and `save_gradebook_categories`.

No stored score, grade or attempt is touched, and nothing already assigned
changes. **The database can go live before the code, and must.** In the few
minutes between, assigning a graded lab or hand-in in a class with categories
is refused with a plain message if it has none, and the old pages have no
picker for it. Deploy at a quiet time.

Spot check after pushing (four rows, all `true`, `false`; then 6; then 0):

```sql
select p.proname,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute') as signed_out
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('my_class_grade', 'student_class_grade', 'class_grade_setup', 'set_item_points')
 order by 1;
select count(*) from pg_trigger where tgname like '%graded_needs_category' and not tgisinternal;
select count(*) from public.activities where points is distinct from 10;
```

## Decided by Nic (Dec 21)

1. **Bigger items count more,** by points, as Canvas does.
2. **Graded work always has a category** once a class has categories.
3. **Students see their class grade as soon as the first score is graded and
   published.** There's no switch to hide it.

## Decisions to look at

1. **Practice and labs are worth 10 points** until you change it: they only
   had a percent. The new Points setting is on the lab's page and in a
   practice's Settings.
2. **"As soon as it's graded":** an assessment, lab or video counts once it's
   handed in and scored, a hand-in once you grade it. **Practice waits for its
   due date** unless the student is proficient in every skill: until then the
   number is progress, not a grade.
3. **A hand-in is always graded,** so it always needs a category. For one that
   shouldn't matter, use a category with a weight of 0%.
4. **Practice and assessments can still be Not graded,** but not once they're
   graded in a period (an assessment, once a student has started it).
5. **Work graded before a class had categories isn't changed.** Grades lists
   it with a picker beside each. That picker no longer has Undo, since graded
   work can't go back to no category; change it on the item's page.
6. **The plain "Average" column is gone from All units** (and its export). A
   single unit still has its Unit average: past-due work, every item the same.
7. **Extra credit for stars counts in the class grade** as points earned on
   top, from its due date. It can pass 100%.
8. **Your number and a student's can differ** until you share a score. Grades
   says "Student sees 85%" when they do.
9. **Left out of this step:** drop the lowest scores, letter grades, quarters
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
- The category rule is in the database, so no page can skip it, and is tested
  as the teacher for each kind (`supabase/tests/category-required.test.mjs`).
  `set_item_points` is for the item's own teacher only.

## Checks

- Typecheck, lint, unit tests and the affected database tests pass on this
  branch. The full database and browser suites run on the release branch.

- Changed on purpose in other tests: `09-grades` and `05-student` (the new
  column, export and tab), the syllabus wording, and test classes that
  assigned graded work with no category now pick one first.

## Hand test

Use a class with students, gradebook categories and some graded work. Two
windows help: one as you, one as a test student.

1. As you, open the class's **Grades**. Each student has a **Class grade**
   right after their name. Does the line above the table explain it clearly?
2. Click a student's class grade. Each category says something like "95 of 110
   points, from 2 graded items". Does the number match what Canvas would give?
3. If a yellow note says some graded items aren't in the class grade, open it
   and pick a category for one. The grades change.
4. Open a lab's page. **In the class grade** has its points and category.
   Change the points: is it clear what that does?
5. Add a new hand-in and go to **Periods & dates**. It asks for a grade
   category, and the button says "Pick a grade category first" until you do.
6. As the student, open the class and the new **Grades** tab. Can you tell in
   a few seconds what your grade is and what to work on?
7. Open **How your grade is worked out**. Would a ninth grader understand it?
8. Find an assessment whose scores you haven't released. The student's page
   says "Your teacher hasn't shared this score yet", with no number.
9. Look at the student's Grades page on a phone. Missing work should come
   right after the grade.
