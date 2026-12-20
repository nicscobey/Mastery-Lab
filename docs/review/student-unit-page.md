# Review: `student-unit-page` (U4)

The student's class page (`docs/units-page-design.md` §4). Branch from
`unit-headings` (U2), so it goes live after R1–R5, U1 and U2. U3
(`unit-links-files`) was built alongside: its review doc still says
"checks to fill in", so it is **not merged** here. Link and File rows
will slot in as two more row kinds when both are live.

## What's built

- **Up next** at the top of the class page: up to three things to do
  now, each a whole-row link with its due date ("Due Mon, Jan 12" or "No
  due date"), a status word, and one button ("Start", "Keep going",
  "Review", …). "Nothing due right now." when there's nothing.
- **Units as the teacher has them**: the same units in the same order,
  items in the teacher's order. Each row is one big link (tap anywhere on
  it), with plain status words: **Not started**, **1 of 2 skills**,
  **Done**, **Late**, **Missing**; resources say **✓ Opened** once read
  (never graded). Only the current unit starts open; the others are
  collapsed, and say **"All N done"** when everything in them is.
- **"Opens Mon, Jan 12"**: practice and labs the teacher scheduled for
  later show in their place in the unit with the date they open, as plain
  text (not a link, nothing about them but the title and date).
  Assessments already showed "Opens …".
- **My skills here**: the unit's skills and the student's level (Not
  started → Developing → Proficient), under the unit's list.
- **Next / Previous** at the bottom of every student item page (practice,
  test/quiz, video, lab, resource): "Next · Practice →" with the title.
  It walks the whole class in order and crosses from one unit to the
  next. **"‹ Unit name"** at the top goes back to the class page with
  that unit open.
- **Phone width**: Up next comes first; rows wrap, nothing runs off the
  side.

### Database (one migration, adds only)

`20270204120000_mastery_lab_student_unit_page.sql`:

- `my_upcoming_work()`: the signed-in student's practice and labs that
  open later, in their period, in shown units, not archived. Returns only
  title, place in the unit and the opening date (no questions, no
  settings). Security definer, `search_path = ''`, only for signed-in
  users.
- `resource_opens` table (student, resource, when): RLS on, a student
  reads only their own rows; nobody writes to it directly.
- `mark_resource_opened(resource)`: records the first open. Refuses
  anyone who can't read the resource (hidden, other class, not signed
  in); a teacher opening their own resource records nothing.

**The database can go live before the code**: it only adds a table and
two functions that nothing old calls.

## Decisions

- **Up next rules**: three items. First what's due from now on, soonest
  first; then anything missed in the **last 7 days** (older misses stay
  in the unit list as Missing, so Up next doesn't fill with old work);
  then open work with no due date, in the teacher's order. Done work and
  work that isn't open yet never show.
- **Button words**: "Start" for something not started, **"Keep going"**
  for practice in progress (instead of "Practice"/"Resume"), otherwise the
  same word the row already uses.
- **Late vs Missing**: past due and never answered = Missing; past due
  but answered = Late. "Past due" is gone from student rows.
- **Scheduled items** show only title and opening date, and only for
  practice and labs (tests and quizzes already had "Opens …").
- **"✓ Opened"** is recorded when the resource page opens (no button),
  never counts toward anything, and the teacher's own visits aren't
  recorded. A resource row then says "Read again →".
- **"‹ Unit"** opens that unit on the class page (`?unit=…#unit-…`), even
  if it's a past (collapsed) unit.
- **Next / Previous skips** headings, text and anything not open yet;
  items in no unit come after the last unit.
- **Lab pages** keep their existing "← Class" link and only gain Next /
  Previous at the bottom (the lab's full-screen header has no room for a
  second back link).
- **Students see "Test" / "Quiz"** as the kind word; teachers still see
  "Assessment".

## Timing: "find what's due tomorrow"

Spec 75 opens the class page and stops the clock when the first Up next
row shows the practice due tomorrow. Target: under 10 seconds.

TIMING_HERE

## Checks

- Typecheck: clean. Lint: clean.
- Unit tests: 629 / 629 (adds `lib/test/student-unit-page.test.ts`, 4).
- DB suite: DB_HERE (adds `supabase/tests/student-unit-page.test.mjs`, 3,
  run as the student: scheduled work only for their period and shown
  units, nothing for other periods/classes/the teacher; opens refused for
  hidden resources and outsiders, direct writes refused).
- Browser: E2E_HERE
- **Full browser suite: pending (run by the main session).**

## What's left

- Practice rows in the unit list still show skill progress ("1 of 2
  skills") rather than "Not started" before the first answer, when the
  practice has skills; Up next shows "Not started".
- U3's Link and File rows: once `unit-links-files` is finished, merge it
  and add them to Next / Previous (they're new row kinds; the stop list in
  `app/ui/student-item-steps.tsx` takes another kind in one place).

## Hand test

Sign in as a student in a class with two units, some practice due this
week, a resource, and one practice scheduled for later.

1. Open the class. **Up next** is at the top with what's due soonest
   first, each with a date, a status word and a button. Does it answer
   "what's due tomorrow?" at a glance?
2. Look at the first unit. Items are in the same order the teacher sees.
   The scheduled practice says "Opens Mon, …" and isn't clickable.
3. Click the empty space at the right of a row (not on its title). It
   opens the item.
4. At the bottom of the item page, **Next · …** and **← Previous · …**
   name the next and previous items. Click Next until you cross into the
   second unit. Does the order feel right?
5. On a resource page, click **‹ Unit name** at the top. The class page
   opens with that unit open, and the resource now says **✓ Opened**.
6. Look at a past unit where everything is done: it's collapsed and says
   "All N done".
7. Narrow the window to phone width (or use a phone). Up next comes
   first; nothing is cut off or needs sideways scrolling.
8. As the teacher, open the same class: nothing about the student page
   changed for you.
