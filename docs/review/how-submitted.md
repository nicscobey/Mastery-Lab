# How each assignment is submitted (`claude/how-submitted`)

On main `07e1f1ff`. Not live. The design: `docs/how-submitted-design.md`.

Every place that lists work now says how it's submitted, in a quiet column:
Online, On paper, Online or on paper, or In class. On a hand-in the teacher
chooses, the student's page follows, and papers can be checked in.

## Database

One migration, December 14, 2027, 23:59 (`20271214235900`). It can go first: the
app that is live now works with it.

- Two new columns on hand-ins, `submit_by` ("online" to start with) and
  `submit_note`, and a new table, `hand_in_papers`.
- **Hand-ins already here stay "Online"**, which is how they work today. The one
  exception: a hand-in from Canvas that was on paper there, and that no period
  has yet, becomes "On paper".
- Nothing handed in is changed, moved or removed.
- Views and functions that decide what's Missing, for hand-ins that aren't
  online only. New: `check_in_papers`, `papers_to_check_in`, `set_submit_by`,
  `submit_ways`.

## Decisions

- "Digital or virtual" is read as online or on paper. Not confirmed yet.
- The word shows for everything, "Online" too, since the school asked for all
  assignments.
- "Submit" heads the column for students, "Submitted" for teachers.
- Paper has no "late": the day it was checked in isn't the day it came in.
- A paper assignment past due stays in Past due on the student's Home, as "not
  checked in yet", without the word Missing.
- Canvas imports: what was on paper in Canvas comes in as "On paper".
- Copying a hand-in or a class copies the choice and where to put it, never who
  was checked in.
- In lists on a phone, where a row wraps, the whole words show ("Submit on paper").

## Many schools

`submit_ways()` reads `parent_links`: on that branch it must use
`private.open_parent_links`, and the four new functions need the other-school
tests. Functions both branches change are rebuilt from this one's text.

## Checks

CHECKS_HERE

## Hand test

1. Open a hand-in you haven't given to a class, then Settings. "How do students
   submit it?" is at the top, on Online.
2. Choose On paper and type where it goes. "What students can hand in" goes away.
3. Give it to a period. On Units it says "On paper" in the Submitted column.
4. Choose See as a student and open it. It says to give you the paper and where to
   put it. There is no upload box.
5. As a student, look at Home and its Calendar. Is it easy to see how each thing is
   submitted, without the list looking busy?
6. The day it's due, Units says how many are left to check in. Click that, tick a
   few students, and press "Mark the others missing".
7. In Results, the ones you ticked say "Checked in". Type a score in Grades.
8. In Materials press Select, tick a few hand-ins and choose "On paper" at the
   bottom. Then press Undo.
9. Look at Units and Home on a phone.
