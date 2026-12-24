# Co-teachers, helpers and private notes

Status: **built 2026-12-24** on `claude/co-teachers`. Nic approved the drawings on
2026-12-24.

## 1. Who's on a class

| | Main teacher | Co-teacher | Helper |
| --- | --- | --- | --- |
| See students, work and grades | yes | yes | yes |
| Grade, comment, excuse | yes | yes | yes |
| Watch a test, give more time | yes | yes | yes |
| See student groups | yes | yes | yes, to look at |
| Make and assign work, who gets it, change groups, dates, news, show scores | yes | yes | no |
| Class settings | yes | only with every period | no |
| Add or remove teachers, archive the class | yes | no | no |

- A class has one main teacher. They can hand the class over; then only the new one can
  hand it back.
- Each other person has every period or chosen ones, for all year or until a last day.
  Students of other periods are never shown to them.
- Only teachers who are already at the school can be added. The office invites new people.
- Nobody has to accept. They see "… added you" once, and can leave.
- Someone removed, or past their last day, loses the class at once. What they did stays.

## 2. How the rules work

Every row still carries one owner, `teacher_id`: the class's first teacher, also after
it's handed over. That way the app's tables and functions could stay as they were.

- **Who's on a class:** `class_staff`, and `class_staff_periods` when it isn't every one.
- **Changing things:** a teacher function starts with
  `private.act_teacher(level, jsonb_build_array(every id it was given))`. It returns the
  owner to act for, or refuses. The levels are `see`, `grade`, `edit`, `skill` (a skill,
  which can be shared between classes) and `all` (class settings). `private.refs` says
  which class and period each id belongs to.
- **Reading things:** one more select policy on each table, and `private.may_see_class`,
  `private.may_see_student` and `private.shares` inside functions.
- **Who did it:** `done_by` on scores and dates, filled in by the database.

**A new teacher function or table has to join in.** `supabase/tests/co-teachers.test.mjs`
fails until a function asks with every id it's given (or is on the list of those that
don't, with the reason), and until a table is in `private.refs` (or on that list). It also
tries every id, as every role, at every level, and reads every table as each person.

In the app, `requireClassTeacher(courseId, "see" | "edit" | "settings" | "main")` returns
the signed-in person and `teacherId`, the owner. Ask for the class's data with
`teacherId`; use `user.id` for what's their own. `EditorsOnly` hides what a helper can't use.

Staying with the owner or the person, on purpose:

- Canvas import: the class's first teacher only.
- Calendars, uploads, saved comments and unsaved changes are each person's own.
- Dismissing a student or a reported question is for the whole class.

## 3. My Classes and Home

Classes you help with are listed beside your own, with your role and whose class it is.
Their work to grade is on your Home unless you turn that off in My Classes.
Questions students report go to the main teacher and co-teachers, who can fix them.

## 4. A helper's pages

Dashboard, Units, Students (Groups to look at, not change) and Grades, for their periods, with a line on top saying what
they can do. Units is a list to open, not to change. Opening an item shows its results and
what students see. There are no class codes, no "See as a student", and no list of a
student's observers and their emails.

## 5. Grading together

- The class's other teachers show in the list while they have a student's work open. **Next
  student** skips them. It's a note, not a lock: you can open it anyway.
- Results say who gave each score. A hand-in's score keeps every change and who made it.
  One person's changes within ten minutes are one line. A student's own score in a group
  hand-in is in that student's history.
- None of this shows in a class with one teacher.

## 6. Private notes

- On a student's page. Each note is **Only me** or **Teachers in this class** (those who
  have the student's period, helpers too). It starts as Only me.
- Students and observers can't read them, in any way, and they're never in "See as a
  student". Only the author can delete one.
- **Show while I grade** puts a note beside that student's work, for you only.
- Shared notes can count as school records that a family may ask to see. The panel says so.

## 7. "Your teachers"

Students and observers see the main teacher and co-teachers with the contact details each
one chose, and helpers by name and period only. A helper's address isn't sent to the page.

Everywhere else one teacher is named (an observer's class list, new scores, class news, Admin),
it's the main teacher, also after a handover.

## 8. Limits

- Groups are the class's: a list "only you see" is seen by its co-teachers, and says so.
  Deleting a set of groups reaches every period, so it takes a teacher who has them all.
- Merging two classes doesn't carry the other class's teachers over.
- A skill shared from a class someone isn't on can be used, not changed.
- "Is grading this now" is checked every 30 seconds, so two people can open the same work in
  that time.
- Nobody is emailed when they're added; it's in the app only.
