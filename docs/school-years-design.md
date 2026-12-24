# School years, new classes and past classes: how they work

Nic asked for this and approved the drawings on Dec 24, 2026. Review notes and hand
test: `docs/review/school-years.md`.

## 1. What was decided

- Only admins make classes. A teacher sees a class once they've been added to it.
- It must be clear how a teacher copies a past class into the new one.
- A closed class can still be opened by everyone who was in it.
- Only admins close or reopen a year.
- After closing, students see scores and notes. They see test questions only if the
  teacher shows them, for the class or for one test.

## 2. The words

| Word | Means |
| --- | --- |
| Next year | A year being set up. Its classes can be made early. |
| This year | The year today is in; it changes on July 1. |
| Past year | It's over. Its classes move to "Past years" by themselves. |
| Closed | An admin closed it. Everything opens and nothing changes. |

A closed class is locked, not archived: `courses.closed_at`. Archiving stays what it was,
one period at a time.

## 3. School years (Admin › School years)

`/admin/years` has a card for each year that isn't closed, then past years. Dates, how
semester grades work and quarters are on `/admin/years/dates?year=`, for any year, so a
semester left open on July 1 can still be closed and next year can be set up early.

**Next year** (`/admin/years/next`) asks for the terms and dates, and suggests this year's
moved on by 52 weeks, so weekdays stay.

**Closing a semester** shows each class and whether its teacher said the grades are ready.
**Closing a year** says what's left first (`private.year_left`): open semesters, work still
to grade. It closes each class (`private.close_course`), and reopening
(`reopen_school_year`, `reopen_closed_class`) puts it back.

## 4. New classes

`/admin/classes/new` is a table: name, teacher, periods, and when it meets. Start from a
year's list or paste from a spreadsheet. A class with no teacher waits as a
`planned_classes` row, and only becomes a class when it's given one. Making the same
class again adds its new periods to it.

**Meets:** all year, one semester, or only some quarters (`courses.runs` and
`courses.quarters`). Work and grades count only in the terms it meets.

Teachers' own ways in (`create_course`, `create_class`) now need an admin.
`/classes/new` explains who to ask.

## 5. My Classes

Grouped by year: next year, this year, finished this year, past years (`lib/my-classes.ts`).
With more than three classes, one box finds a class from any year by name, period or year.
An empty class's main button is "Copy in a past class", and Home shows new classes too.

## 6. Copying a class

From the new class ("Copy in a past class") or from the old one ("Copy into…"): everything,
or chosen units. `private.copy_course` does the work; `copy_class` is the teacher's.

- **Comes along:** units, notes, skills and their questions, practice, assessments, videos,
  hand-ins, resources, rubrics, and class news as drafts. Settings, when the class is empty.
- **Never:** students, their work, or grades.
- Copied units arrive hidden. Dates move by whole weeks to the same place in the new year;
  one that would already have passed is left off.
- Questions are copies, so a change in one class doesn't reach the other. Files and
  pictures are shared.
- **One thing** goes to the unit with the same name, or to a new hidden one.
- **Undo** works until a student has started something from the copy
  (`class_copies`, `class_copy_items`).

## 7. A closed class

- **Nothing changes.** One trigger, `a_closed_class`, on every table that belongs to a
  class refuses writes from anyone, whatever page or function they come from.
- **Teacher:** the same tabs, read-only, with a line on top saying so. "Ask to change a
  grade" sends the grade and the reason to the admins, who change it or keep it.
- **Student:** Unit work, My skills (if it had any), Grades and Syllabus. Each item shows
  the score and the teacher's notes, and has no button to hand in or retake.
- **Questions:** put away by the database (`private.questions_put_away`), not only by the
  page: results, question pictures and reading passages all check it. The class setting is
  `show_questions_after_close`; one test can differ.
- **Observer:** what their student sees.
- **Reports, news, to-do lists and the menu** leave past classes out.

A past year that isn't closed yet is listed with the past years too, but its classes
still work as before (late work follows each class's own late policy) until an admin
closes the year.
