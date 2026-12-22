# Class grade

Status: built on branch `class-grade`, not live. First step of "Canvas
course features, done better" in `docs/roadmap.md`: the overall grade for
teachers, and a Grades page for students. Letter grades, quarters, dropping
the lowest scores, "What do I need?", what-if and grade overrides build on it
later.

## What people see

**Teacher, Grades tab.** A **Class grade** column right after the student's
name, whatever unit is shown, with a line above the table saying how it's
worked out and a link to Settings. When scores the student can't see yet make
their number different, "Student sees 84%" is under it. Clicking it opens the
breakdown on the student's page. The export has the same column.

**Teacher, one student's page.** The class grade at the top, each category
with its weight, average and number of graded items, and how many scores
aren't shared yet.

**Student, Grades tab on each class.** One big number, "Class grade so far",
and what isn't in it yet. Missing work comes first, with links. Then each
category, and every graded item, newest first, with its status in words.
"How your grade is worked out" opens an explanation in plain words.

Clicks: a student gets to their grade from their class in 1 click. A teacher
sees every class grade on opening Grades (0 more clicks), and why in 1.

## The rules

One calculation (`lib/class-grade.ts`) is used everywhere, on the grades the
Grades table already shows. Nothing new is stored, and no score changes.

1. **What counts:** exactly what already counted in the averages: graded
   work once it's past the student's own due date. Missing counts as its
   grade (0% without a late policy); Excused doesn't count.
2. **A category** is the average of its items that count. Every item in it
   counts the same, however many points it has.
3. **Weighted:** categories count by their weights. One with nothing graded
   yet is left out and the others share its part. Weights that don't add up
   to 100 are shared out in proportion.
4. **Not weighted, or no categories:** every graded item counts the same.
   That's what the syllabus tells students. Settings said "total points",
   which practice and labs don't have; it now says the same as the syllabus.
5. **No category:** once a class has categories, an item in none is "Not
   graded" and doesn't count, as Settings says. Labs and hand-ins had no
   place to pick a category, so Grades lists graded items that aren't counted,
   each with a category picker beside it (and Undo).
6. **Extra credit for stars** adds its points to its category's average, over
   100 too, from its due date, and only once that category has graded work.
   Not weighted, that average then counts once per item in the category.
7. **Scores not shared yet** count in the teacher's number, never in the
   student's. The database blanks them before anything is sent. A graded
   hand-in looks the same as an ungraded one until it's shared.
8. A student who changed periods keeps their earlier work. One who joined
   after something was due isn't Missing for it.
9. Shown to one decimal place, dropped when it's zero.

## How it's read

The gradebook views show rows only to the class's teacher. `my_class_grade`
checks the caller is a student who is active in the class, reads those views
as that teacher for the caller's own rows only, puts the caller's identity
back, and blanks unshared scores. That keeps one set of grading rules, where
a second student version could drift. `student_class_grade` and
`class_grade_setup` are for the class's teacher only.

## Empty, loading and error states

- Student: "No graded work yet…"; "No grade yet" when nothing is due; an
  earlier year's class says grades show the current year only. Removed or
  archived: the same page as the other tabs.
- Teacher: "None yet" in the table; "Nothing graded is past due yet" on the
  student's page.
- Loading is the class pages' skeleton. If grades can't be read, the app's
  error page shows; no number is ever guessed.
- The category picker says "Saving…", then a toast with Undo, or a red message
  beside the item.

## Next school year

Categories and weights copy with the class, as today. There's nothing else to
copy: grades are worked out from this year's work.
