# Work for only some students, and student groups: how they work

Nic asked for this on Dec 24, 2026, and approved the drawings the same day. Review
notes and hand test: `docs/review/some-students.md`.

## 1. The words

- **Who gets it:** everyone, everyone except some, or only some students, for each period.
- **Not given:** what Grades shows for work a student wasn't given. Never "Missing".
- **Different dates for some:** a few students with their own open or due time.
- **Make-up:** the same test on another day, or a different version in its place.
- **Tables and teams** are groups students see. **A list** is only the teacher's.

## 2. Who gets it, in the database

`supabase/migrations/20270802120000_mastery_lab_who_gets_it.sql`, `lib/who.ts`

- `work_recipients`: one row for work that isn't simply for everyone: the choice
  (`except` or `only`) and the list or group it keeps up with, if any. No row: everyone.
- `work_not_given`: **the truth.** One row for each student without a piece of work.
  Everything that shows, counts or opens work asks this table
  (`lib/not-given.ts` where a page counts the class list itself).
- **Joining later:** "Everyone" and "Everyone except" include someone who joins the
  period later. "Only some" doesn't. If it keeps up with a list or group, whoever is added
  to it gets the work too, until it's due.
- **In Grades** a student without the work has no row in the `…_gradebook_cells` views, so
  it can't be Missing, averaged, dropped or curved.
- The **Test student** is always given everything, and counted nowhere.
- `work_who_next` holds the choice made while assigning, and the assignment takes it as
  it's created, so nobody sees the work in between.

**Taking it away** from someone who has started asks first and names what they've done.
Answers and scores are kept, hidden from the student and not counted; giving it back
brings them back. A test in progress is paused, and goes on with the same time left.

## 3. Different dates

- `work_student_dates` holds a student's own opening time and, on practice, their own
  grade lock. Their own due time stays in the table each kind of work already had.
- A test keeps a whole window of its own, so it needs a due time. Elsewhere an empty time
  means "Same as everyone".
- On practice, labs, videos and hand-ins a student's own due time is later than the
  period's, never earlier. A practice's due time only moves later once it's set.

## 4. Groups

`supabase/migrations/20270801120000_mastery_lab_student_groups.sql`, `lib/groups.ts`,
`lib/mix-groups.ts`, `app/ui/groups-board.tsx`

- A **set** (`student_group_sets`) is a class's "Lab tables" or "Project teams", with its
  own groups in each period. Kinds: `tables` (the teacher makes them), `pick` (students
  pick their own) and `list` (one group, never shown to students; it can't become shared).
- **Mixing** (`mixGroups`) deals students out by level, then swaps two at a time while that
  helps: first nobody with someone they're kept apart from, then the levels, then new
  partners. Levels come from a test, or the class grade. A student with no score
  counts as in the middle. What it makes is a draft until the teacher saves it.
- **Keep apart** (`student_keep_apart`) belongs to the class, and only the teacher sees it.
  Moving two of them together by hand is allowed.
- **Two people changing groups at once:** a save says what the groups were, and is refused if
  they've changed since, so nobody's change is lost without a word.
- **Teams students pick:** start one, join one with room, or switch, until 11:59 PM on the last
  day. Then the teacher can place whoever is left.
- **A class for next year:** groups aren't brought along, since the students are new.

## 5. One hand-in for a whole group

`supabase/migrations/20270803120000_mastery_lab_group_hand_ins.sql`

- `hand_ins.group_set_id`: whose groups hand in together; null: each student hands in their
  own. Changing it later leaves work that's handed in as it is; it's for what comes next.
- Anyone in the group hands in for everyone. The first hand-in keeps who was in the group
  (`hand_in_groups`), so moving tables later changes nothing about finished work.
- **How it's stored:** whoever pressed the button has the version (the source); each of the
  others has a copy that points to it. Everything that reads "this student's newest
  version" (Grades, late points, Home, News, observers) works as it did.
- **Grading:** the teacher marks and scores the source once, and triggers bring the score to
  every copy. `hand_in_grades.member_total` is one student's own score in place of the
  group's. **Wasn't there** excuses that student.
- Copied or imported hand-ins go back to "Each student", since groups belong to a class.
- 3D labs stay one for each student.

## 6. On the page

- **One pop-up** (`app/ui/who.tsx`) for practice, assessments, labs, videos and hand-ins,
  while assigning and afterwards. It starts from a list, a table or a score ("Missed Unit 4 test").
- The Assign button counts: "Open to 3 students in Period 2 now".
- **Results:** a line under each period says who it wasn't given to
  (`app/ui/not-given-note.tsx`), so nobody looks lost.
- **Grades:** "Not given" in the cell. Its panel gives the work or takes it away, with Undo.
  The Groups filter shows one table or list.
- **Make-up for 3 students** (`app/ui/make-up.tsx`) is on a test's results.
- **A list** has "Give these 5 some work", which opens the work's dates with them chosen.
- **Students** see their groups on the class's Overview, and a note on Home when there's a
  team to pick.
