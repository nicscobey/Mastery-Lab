# Class grade

Status: built on branch `class-grade`, not live. First step of "Canvas
course features, done better" in `docs/roadmap.md`: the overall grade for
teachers, and a Grades page for students. Letter grades, quarters, dropping
the lowest scores, "What do I need?", what-if and grade overrides build on it
later.

## What people see

**Teacher, Grades tab.** A **Class grade** column right after the student's
name, whatever unit is shown, with a line above the table saying how it's
worked out and a link to Settings. It's the same number the student sees; "1
score not shared" is under it when something waits. Clicking it opens the
breakdown on the student's page. The export has the same column.

**Teacher, one student's page.** The class grade at the top, each category
with its weight, points and number of graded items, and how many scores
aren't shared yet.

**Student, Grades tab on each class.** One big number, "Class grade so far",
and what isn't in it yet. Missing work comes first, with links. Then each
category, and every graded item, newest first, with its status in words.
"How your grade is worked out" opens an explanation in plain words.

Clicks: a student gets to their grade from their class in 1 click. A teacher
sees every class grade on opening Grades (0 more clicks), and why in 1.

## The rules

One calculation (`lib/class-grade.ts`) is used everywhere, on the grades the
Grades table already shows. The only thing stored is a practice's or lab's points; no score changes.

1. **What counts:** graded work, as soon as it has a score. An assessment, a
   lab or a video counts once it's handed in and scored, a hand-in once it's
   graded, and practice once it's due, or sooner when it's proficient in every
   skill. Work still under way waits for its due date. Then Missing counts as
   its grade (0% without a late policy); Excused doesn't count, and any graded
   work can be excused (`docs/letter-grades-semesters-design.md`). (Nic, Dec 21:
   students see their grade as soon as the first score is graded and
   published.) The Unit average in Grades follows the same rule, with every
   item counting the same (Nic, Dec 22; it used to wait for the due date).
2. **Points, as in Canvas:** a category is the points earned out of the points
   possible in its items that count, so bigger items count more (Nic, Dec 21).
   A late deduction comes off the points earned.
3. **What an item is worth:** an assessment, the total of its questions; a
   video, its graded questions; a hand-in, its points. Practice and labs have
   a percent, not points, so they have a **Points** setting, 10 to start.
4. **Weighted:** categories count by their weights. One with nothing graded
   yet is left out and the others share its part. Weights that don't add up
   to 100 are shared out in proportion.
5. **Not weighted, or no categories:** all the points together.
6. **Every graded item has a category** (Nic, Dec 21), once the class has
   categories. The database refuses to assign graded work without one, to turn
   an item graded, to bring back an archived one, or to take the category away
   from work that's graded in a period. Labs and hand-ins have a category
   picker for it; the assign step asks when it's missing. Practice and
   assessments can still be **Not graded**, which counts for nothing, and a
   video with no graded questions needs none. Work that was graded before the
   class had categories isn't touched: Grades lists it, with a picker beside
   each, and it counts from then on.
7. **Extra credit for stars** adds points earned to its category, never points
   possible, so a grade can pass 100. It counts from its due date, and only
   once that category has graded work.
8. **Scores not shared yet** count in nobody's class grade or Unit average,
   the teacher's included (Nic, Dec 22). They do count in the item's own
   average at the bottom of its column, so a teacher can see how a class did
   before sharing. The database blanks them for students before anything is
   sent. A graded
   hand-in looks the same as an ungraded one until it's shared.
9. A student who changed periods keeps their earlier work. One who joined
   after something was due isn't Missing for it.
10. Shown to one decimal place, dropped when it's zero.

## Filters (Nic, Dec 22)

Under the class grade line on Grades: **Students** and **Items** (each with a
search box), **Status**, **Type**, **Category** and **Due dates**, next to the
unit picker and the period chips that were there. They cover what Canvas's
gradebook filters do (assignment groups, modules, sections, status,
submissions, start and end dates, and search by student or assignment).

- Any number at once. Choices inside one filter add up ("Missing or Late");
  different filters narrow each other. Each one that's on is a chip with ×.
- Status keeps the students, then the items, with at least one match.
- **Filters hide rows and columns. They never change a grade or an average.**
- They live in the address, so a reload and Export CSV match the screen.
  Students are ids there, never names.
- Changing unit clears the Items filter; the rest stay.
- Empty: "Nothing matches these filters. Clear filters".

## Points or percent (Nic, Dec 22)

Each graded item is shown as **percent** or **points**, from its menu, saved for
that item. Class settings › **Grades page** has the class's default: points for
assessments and percent for the rest (as before), Percent, or Points. An item
with its own choice keeps it when the default changes; choosing what the class
already does clears it. It only changes how a score is written: no score,
average or export changes, and students don't see it. Class grade and Unit
average are always percents. A new class starts with the first choice.

## An item's menu (Nic, Dec 22)

Headings have no due date: on a block schedule it differs by period. Each
item's heading has its kind, name, points and a button that opens its menu, as
in Canvas (`app/ui/grades-column-menu.tsx`):

- **Its due date in each period** (assessments: when it closes).
- **Sort by:** student name, score (low to high, high to low), or missing,
  late, excused or not shared first. Within each period when they're grouped;
  no score goes last; ties are by name. It's in the address with the filters,
  so a reload and Export CSV match, and a "Sorted by" tag above the table goes
  back to names. Changing unit clears it.
- **Show scores as** percent or points.
- **Grade this work** or **See results:** the period with work waiting, else
  the first one shown.
- **Message students who…** are missing it, haven't started, or scored below
  or above a percent. It opens an email with them in Bcc, as elsewhere;
  STEMwise sends nothing, and no score is in the subject.
- **Share scores** (assessments and hand-ins): how many aren't shared, and the
  page that shares them, period by period. That page already warns when
  students are still working, so the menu doesn't share by itself.
- **When students see scores:** the item's setting.

Next, each shown to Nic before it's live: **Fill in empty scores**, **Curve
scores** (both change grades: preview and Undo) and **Hide scores from
students**.

## Group by period (Nic, Dec 22)

With all periods showing, Grades has a **Group by period** checkbox, saved for
the class and on to start with, as before. Off, it's one list by name: each
student's period is under their name, and only the all-periods average is at
the bottom. Export CSV follows the same order. No grade or average changes.
With one period picked, or a class with only one, there's nothing to group, so
the checkbox isn't there.

## How it's read

The gradebook views show rows only to the class's teacher. `my_class_grade`
checks the caller is a student who is active in the class, reads those views
as that teacher for the caller's own rows only, puts the caller's identity
back, and blanks unshared scores. That keeps one set of grading rules, where
a second student version could drift. `student_class_grade` and
`class_grade_setup` are for the class's teacher only.

## Empty, loading and error states

- Student: "No graded work yet…"; "No grade yet" when nothing has a score; an
  earlier year's class says grades show the current year only. Removed or
  archived: the same page as the other tabs.
- Teacher: "None yet" in the table; "Nothing has a grade yet" on the
  student's page.
- Loading is the class pages' skeleton. If grades can't be read, the app's
  error page shows; no number is ever guessed.
- An item's menu: "Couldn't load the students…" if their emails and scores
  can't be read, "No students to message." when nobody fits, and "All shared"
  or "No scores yet" in place of a share link.
- The category picker says "Saving…", then a toast, or a red message
  beside the item.

## Next school year

Categories and weights copy with the class, as today. There's nothing else to
copy: grades are worked out from this year's work.
