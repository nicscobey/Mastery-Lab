# Drop the lowest (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, after letter grades. Design:
`docs/letter-grades-semesters-design.md`, step 3 of its build order.

- **Class settings › Gradebook categories** has a "Drop the lowest" number for
  each category, 0 to start. A change says "Not applied yet: changes 27
  students' grades" until you press **Apply** or **Undo changes**.
- STEMwise drops the scores that hurt the category most. Missing work can be
  dropped, at least one score stays, and excused, ungraded and unshared work
  never uses a drop. Extra credit doesn't affect which one it is.
- **Grades** labels the cell "Dropped". The student's Grades tab says why, and
  Missing work stays in the Missing list with "Dropped for now. You can still
  hand it in." The syllabus and "How your grade is worked out" say the rule.

## Migration

`20270223120000_mastery_lab_drop_lowest.sql`: two columns on
`gradebook_categories` (how many are dropped, 0; and a change that waits, none),
three functions for the class's teacher, and one more field in the three
functions that give pages the class grade and syllabus. No grade changes until
a teacher applies a number.

**The database can go live before the code, and must.** Spot check (0):

```sql
select count(*) from public.gradebook_categories where drop_lowest <> 0 or drop_draft is not null;
```

## Decisions to look at

1. **Until semesters are built, it drops from the whole year.** With semesters,
   the same number applies to each one.
2. **Without weights,** dropping always helps the category, but can lower the
   class grade a little when that category was the student's strongest. Canvas
   picks by category too. The student's note says it helps "your Quizzes score",
   not "your grade".
3. **The Unit average and a column's average don't drop anything.** They
   describe the unit and the item.
4. **The export keeps a dropped score's number.** The class grade beside it has
   the drop in it.
5. **Up to 20** in one category.
6. **Removing a category and pressing Undo** brings it back with 0 to drop.

## Checks

The choice of which to drop is tested against every combination on 3,000 made-up
sets of scores, and the example in the plan gives 85.5%, a B. Database tests run
as the teacher, another teacher and a student. Browser: `e2e/90`.

## Hand test

1. Open **Class settings**. Type 1 under "Drop the lowest" for a category with
   several scores. Is the "Not applied yet" message clear?
2. Open **Grades** in another tab: nothing has changed yet.
3. Press **Apply**. In Grades, one cell for each student in that category says "Dropped".
4. As a student, open **Grades**. Does the note on the dropped item make sense?
5. Look at a student whose dropped item is Missing. It's still in their Missing list.
6. Open the settings on a phone. The categories table scrolls sideways; is that all right?
