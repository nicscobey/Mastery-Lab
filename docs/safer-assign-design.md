# Safer Assign

Status: **built** (migration `20270401150000_mastery_lab_unassign.sql`). Nic
approved it on December 23, 2026, from the user experience review.

## Why

Assigning took one click, with every other period already ticked, no word about
a missing due date, and no way back. A wrong click put a test in front of
students.

## The rules

They hold for practice, assessments, labs, videos and hand-ins.

1. **Nothing is ticked in advance.** Until a period is ticked, the button reads
   "Choose periods" and can't be pressed. With one period in the class, that one
   isn't ticked either.
2. **The button says what it will do** (`lib/assign-words.ts`):
   - "Open to Periods 3 and 5 now";
   - "Open to Period 3 on Thu, Dec 10";
   - "Assign to Periods 3 and 5" when the periods open on different days;
   - "Open to 5 periods now" for more than four.
3. **A missing due date is pointed out** next to the button: "No due date is
   set." It's a note, not a block.
4. **Opening right away asks first:** "Open to Periods 3 and 5 now? Students can
   start right away. No due date is set." Work that opens later doesn't ask.
5. **A hidden unit is mentioned:** "Its unit is hidden, so students see it once
   you show the unit."
6. **Undo** is in the message after assigning, and **Unassign** stays on the
   period's row until a student starts.

## Taking it back

`unassign_period(kind, assignment id)` removes one period's assignment, for the
class's teacher only. It refuses, and changes nothing, when:

- a student in that period has started;
- the Test student has started (reset it first);
- a student there has a typed or filled-in grade, a status, a note or an excuse,
  even if they never started (a quiz done on paper);
- the period holds something else that would be lost: a student's own due time,
  a waived late deduction, or a recorded date change.

## Not changed

The **Show** panel on the Units page still starts with every period chosen, and
says so on its button. Nic approved that earlier, and hiding takes it back.
