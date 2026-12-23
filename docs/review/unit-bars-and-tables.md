# Navy unit bars and striped tables (Dec 23, 2026): live

Branch `claude/project-thread-gg6uio`, on top of the second release (`99bc214`).
**No migrations of its own.** Appearance only. Nic picked 41A for Units and 43
for tables.

## What's built

- **Units, for teachers and students:** an open unit has a navy bar with a
  white name, and a navy edge. Closed units stay white. Weeks run edge to edge
  with no box around each: a darker gray heading with a green line, then rows.
- **Tables:** one shared style. Rows go white, gray, white. Rows that name or
  total others (a period in the gradebook, "All periods", a unit's name in a
  student's skills) are navy with white words. A table with none has navy
  column headings.
- **Students list:** no yellow rows. The reason is a yellow label instead.

## Decisions

1. Only the colors and spacing changed. The mockups also show things the site
   doesn't have today, such as a unit's dates in its bar and "32 students"
   under a period's name. Those aren't added.
2. "No unit", when open, has the navy bar too, with a smaller name.
3. The gray and white count starts again under each unit's name, as it does
   under each period.
4. In the live view of an assessment, a student who needs a look keeps the red
   row and a paused one the yellow row, because that's the page's purpose.
5. Tables that had nothing around them (dates, categories, bell times, the
   letter scale, the syllabus's weights, a rubric) now have a thin edge, so
   the navy headings don't float.
6. Left alone: printed pages, lab notebooks and reports, tables typed into a
   page, and the small month calendars.

## Fixed along the way

- Pointing at the chosen List or Week by week made its words vanish (white on
  pale gray). They stay white on navy.
- Ticked rows show gray again while you're selecting.
- A very long unit name no longer stretches "Move to…" off a phone's screen.
- A week's dates fit on one line on a computer. On a phone or tablet they sit above the
  week's name, which has the whole width (names were cut off).

## Checks

On `e30cb6e`: GitHub run 51294379029, 628 passed, 0 failed; on the Mac, 63
passed, 0 failed. The hosted database needed nothing. New tests are in
`e2e/88-look.spec.ts`: bar colors open, closed and printed; rows edge to edge;
the gradebook's rows after each period; the Students list after a search; and
the student's units.

## Hand test

1. Open **Units**. The open unit's bar is navy. Is it easy to tell the unit,
   the weeks and the items apart?
2. Close it. It turns white. Drag a unit and an item: the gold line shows.
3. Open **Grades** with **Group by period** on. Scroll down and across: the
   period row is navy, and names stay solid over the scores.
4. Turn **Group by period** off. The whole list alternates.
5. Open **Students**. Headings are navy, and "Needs attention" has yellow
   labels.
6. Open a student, then look at their skills.
7. Look at Units and Grades on your phone, and as a student.
