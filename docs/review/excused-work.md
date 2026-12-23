# Excused work (Nic, Dec 22)

**Live since Dec 22, 2026** (`2b143b4`), with the other five steps.

Branch `claude/project-thread-1px87w`, from `main` (`40966c4`). Design:
`docs/letter-grades-semesters-design.md`, step 1 of its build order.

- **Excuse** any graded work: practice, labs, assessments, hand-ins and
  videos. In Grades, point at the cell and press Excuse, or select it and type
  **EX**. It's also on each item's results and in the hand-in grader.
- Excused work is out of the points earned and possible, never Missing or
  Late, and out of class averages. **A score is kept:** you see "Excused
  (scored 62%)", and **Stop excusing** brings it back.
- **Students** see "Excused" on Home, their class, their Grades and the item's
  page. They can't hand in the work or start the assessment. Practice and
  videos stay open; nothing done there counts. **Families** see "Excused" too.
- **Export:** EX.

## Migration

`20270221120000_mastery_lab_excused_work.sql`: one new table (who is excused
from what), one function for the class's teacher, and new versions of the
gradebook and student views and of the functions that start or hand in work.
Existing columns stay as they are; each view gets one more, `excused`, at the
end. **No stored score, grade or attempt changes**, except when a teacher
excuses someone partway through an assessment: they're asked first, and it's
handed in as with "Submit for student".

**The database can go live before the code, and must.** Nobody is excused until
a teacher presses the new button, so the site works the same in between.

Spot check after pushing (0; then one row, `true`, `false`; then 0):

```sql
select count(*) from public.excused_work;
select has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute') as signed_out
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'set_work_excused';
select count(*) from public.test_gradebook_cells where excused;
```

## Decisions to look at

1. **Excused follows the student and the item, not the period.** A student who
   changes periods stays excused.
2. **Only graded work can be excused.** Work that isn't graded counts for
   nothing already.
3. **A lab** can still be done on the student's own from Labs, for practice.
4. **A score you haven't shared:** the student sees Excused, and no number.
5. **Videos** use the switch they already had. One excused for everyone has to
   be changed on the video's page, and Grades says so.
6. **Work already handed in** can still be read and graded; it just doesn't count.

## Checks

For all six steps together, with the new look (`2b143b4`):

- Cloud runs [51206291501](https://github.com/nicscobey/Mastery-Lab/actions/runs/51206291501)
  and [51211952889](https://github.com/nicscobey/Mastery-Lab/actions/runs/51211952889):
  every job green. The first: "572 passed, 0 failed".
- Mac-only tests: 62 passed, 1 failed. The failure was the density lab's speed
  (28.6 frames a second, needs 30). Run again alone, the speed test failed for
  both labs while the Mac was overloaded, then passed on a quiet Mac: 47 frames
  a second in both. Nothing was changed between the runs.
- After the database went live, the spot checks of all six steps came back as
  written, except the count of excused cells, which the read-only login can't
  run. Nobody was excused, so it is 0.

## Hand test

1. Open **Grades** in a class with scores. Point at a scored cell. **Excuse**
   appears. Press it: the cell says "Excused (scored …)" and the class grade changes.
2. Click **Undo** in the message at the bottom. The score is back.
3. Tab to another graded cell and type **EX**. It's excused.
4. On a phone, open Grades. Excuse is under each graded cell without pointing.
   Does the table still feel readable?
5. Open the hand-in grader for an excused student. Is it clear the score won't count?
6. Sign in as that student. Home, the class and Grades say "Excused", and the
   item's page explains it. Is the wording right for students?
7. Back in Grades, press **Stop excusing**. The student's score or Missing returns.
