# Canvas grade setup and hand-ins (I1)

First batch of "import a full Canvas course". The import already brings pages,
quizzes, banks and units. This adds how the course is graded, and turns graded
assignments into hand-ins.

## What comes over

| In Canvas | In STEMwise |
| --- | --- |
| Assignment groups | Grade categories, with their weights and "drop the lowest" |
| Groups weighted by percent, or not | The class's "weighted categories" switch |
| Late policy | The class's late policy. Canvas says what's taken off, STEMwise what's left, so "missing: 100% off" becomes "missing counts as 0%" |
| Assignments handed in online | Hand-ins, with instructions and points |
| Graded on paper, or with nothing to hand in | Hand-ins too, so they have a place in Grades. Scores are typed there |
| Outside tools, assignments that aren't graded | Resources, as before |
| Points | Points on practice and hand-ins. An assessment keeps the points of its questions; the report says when Canvas's were different |
| Due dates | Kept with the item, for the teacher only. They fill in Due when the teacher assigns it, if still to come |

## Rules

- **Nothing is made until Import**, and nothing shows to students until the
  teacher assigns it.
- **A class with its own categories keeps them**: names, weights, drop rules and
  whether they're weighted. A Canvas group with the same name goes in the one
  that's there. A new one starts at 0%.
- **A class's own late rules stay** unless the teacher ticks Canvas's.
- **Groups worth 0% come over as 0% categories**: that's how Canvas keeps work out
  of the grade, and graded work here needs a category before it can be assigned.
  Not in a class whose own categories aren't weighted: there it would count, so
  it starts as "No category".
- **Empty groups** are left out by default.
- **At most 20 categories**, and no two with one name. Import waits until it's
  sorted out, and says why.
- **Late off, missing on, in Canvas** means late work keeps full credit there,
  so it does here (0% off).
- **Published, graded assignments in no module** start ticked: Canvas shows them
  on its Assignments page anyway.
- **An assignment an older import made into a resource** also gets a hand-in. The
  resource stays, and the report says so.
- **Due dates move to this school year** by whole weeks, keeping the time of day,
  when the teacher asks for that. Showing several items at once never uses them.

## Where it is

`lib/canvas-course/grade-setup.ts` (reading and suggesting), `plan.ts`
(hand-in or resource), `app/ui/course-import-grades.tsx` (the review's card),
`lib/canvas-due.ts` (filling in Due), and the migration
`20270405120000_mastery_lab_canvas_grade_setup.sql` (`private.apply_import_grades`
runs once, as the import finishes).
