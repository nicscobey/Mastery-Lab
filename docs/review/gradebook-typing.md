# Type grades and statuses in the gradebook (Nic, Dec 23)

Branch `gradebook-typing`, on top of the navy unit bars and striped tables (`claude/project-thread-gg6uio`), so that
one goes live first or with it. **Live Dec 23, 2026.** The design is in
`docs/gradebook-typing-design.md`. Nic saw it as a working mockup and chose the colored
cells, "Excused" with no score, and blue for Late everywhere.

- Click a cell on **Grades** and type a score, a percent, or EX, MI or LA. The
  Excuse button is gone from the cells.
- Late, Missing and Excused color the whole cell, with the score still showing.
- **Details** beside the table: the grade, status, late points, a note to the
  student, their work, the history, next and previous.
- Undo for each change, paste from a spreadsheet, and the keyboard throughout.
- Late is blue everywhere it shows.

## Migration (database first)

`20270320120000` adds a score typed over a real one, a table for statuses and notes,
a table for the history, and the one function that saves them. No score, grade or
attempt is changed, and no class starts with any. The live app works the same with
the database ahead of it; the new code needs it, so the database goes first.

Spot check after the push (`true`, `true`, then `0`):

```sql
select (select relrowsecurity from pg_class where oid = 'public.grade_marks'::regclass) as marks_protected,
       (select relrowsecurity from pg_class where oid = 'public.grade_log'::regclass) as history_protected,
       (select count(*) from public.grade_marks) + (select count(*) from public.score_changes where kind = 'set') as entered;
```

## Decisions to look at

1. **A score typed over a real one stays** until it's taken away, even if the work is
   graded again. One typed where there was no score gives way to the real one later.
2. **No late points come off a typed score**, unless "Take off …" is then checked.
3. **Marking work Late by hand** takes off one day's (or hour's) worth of the class's
   late policy, and nothing in a class with none.
4. **Missing on a scored cell is only a label**: the score still counts, as in Canvas.
5. **Opening a student's work takes one more step.** Clicking a cell used to open
   it. Now it's in the details ("Open Ana's work"). The details can stay open while
   you move through the table.
6. **A fill, a curve and typing are one system.** Typing clears a student's curve;
   "Undo filled-in scores" in an item's menu also takes back scores typed where there
   was none (it has its own Undo).
7. **An item's own page, Home and Needs attention** still go by the student's own
   work: a Missing you cleared in the gradebook is still listed there.
8. **The student sees** the grade, "Entered by your teacher" and the note on their
   Grades page, and nothing at all until the score is shared.
9. **History starts now.** Changes made before this went live aren't in it.
10. A message with Undo shows for each change, though `docs/ux-principles.md` §5 keeps
    those for bigger actions: a wrong key here changes a grade.

## Checks

- Typecheck and lint: clean.
- Unit tests: 923 passed. `safe-fetch.test.ts` cancels one test in the cloud container, as it
  does on `main`.
- Database tests: all 704 passed (Postgres in the cloud container).
- Browser tests in Chromium for the changed pages: all pass, after fixing what they found
  (Accept late work was missing from the details of a lab graded on completion, and the
  status word was under the 13px minimum).

On `ee79285`: [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51309004017) passed (browser 641 passed, 0 failed),
and Mac-only 63 passed, 0 failed.

**Live Dec 23, 2026**, as one release (`7aad94e`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51354014374) passed
(browser 672 passed, 0 failed; database 734; unit 938), and Mac-only 66 passed, 0 failed.

## Hand test

1. On **Grades**, click a scored cell and type a new score, then Enter. It shows the new
   score with a small navy corner, and the next student's cell is selected.
2. Press **Undo** in the message. The old score is back.
3. Type `la`, `mi` and `ex` in three cells. Are the blue, red and yellow easy to tell
   apart, and is the score still easy to read on the first two?
4. Press **Space**. Are the details clear, and is the table still easy to use beside them?
5. Add a note to a student and save it. On **See as a student** or the student's own
   Grades page, does the grade and the note read well?
6. On your phone, tap a cell. The details come up from the bottom: change the grade there.
