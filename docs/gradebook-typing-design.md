# Type grades and statuses in the gradebook

Status: **built Dec 23, 2026, being checked; not live.** Nic asked for the
gradebook to work like Canvas's, better, with the rarely used Excuse button out of
the cells. Nic decided (Dec 23): whole cells are colored like Canvas's, so a Late or
Missing cell still shows its score; an excused cell shows only "Excused"; Late is
blue everywhere.

## In a cell

- **Click** selects it, and a second click (or Enter, F2, or just typing) types in
  it. On a touch screen a tap opens the details, where the buttons are big.
- **It takes** points (`8`, `8/10`), a percent (`80%`), or a status: `EX`
  Excused, `MI` Missing, `LA` Late. The same three are in a small list under the
  cell. More than twice what it's worth is refused, with the reason.
- **Enter** saves and goes down, Shift+Enter up, Tab right, Shift+Tab left, the
  arrows move. **Space** opens the details. **Delete** goes back to the student's
  own score. **Esc** cancels. **Paste** fills cells from a spreadsheet, all of it
  or none of it. **Ctrl or ⌘ + Z**, or Undo, takes back one change at a time.
- It saves by itself, says so above the table, and each change has a message with
  Undo. (`docs/ux-principles.md` §5 keeps messages for bigger actions. A grade is
  one: a wrong key here changes a student's grade.)
- **Colors:** Late blue, Missing red, Excused yellow, the whole cell, the same on
  white and gray rows. The word is always there too, never only the color. A small
  navy corner means the teacher entered it.
- Work that isn't graded, or that a student wasn't given, can't be typed over. Its
  details still open the work.

## The details

Beside the table, a sheet from the bottom on phones: the grade, the status,
"Take off … for being late" when the class has a late policy, a note to the
student (the one editor, Short), a link to their work, the history, and buttons to
the next and previous student and item.

## What counts

- **The student's own score is never changed.** What a teacher enters sits beside
  it (as with `docs/grade-changes-design.md`), and "Go back to it" brings it back.
- **Typed over a real score:** it stays until the teacher takes it away, even if
  the work is graded again.
- **Typed where there was no score:** the student's real score takes over once
  there is one. This is the rule Nic set for filled-in scores. The same goes for a
  status picked there.
- **The number typed is the number that counts.** No late points come off it, and
  a curve the student had is cleared. A curve made afterward adds to it.
- **Late** takes off what the class's late policy says: for work that was late,
  what it already took; for work marked Late by hand, one day's or hour's worth.
  With no policy, nothing comes off. The amount is kept with the grade, so a later
  change to the policy doesn't change it.
- **Missing** with no score counts as the class's missing grade, or 0. On a scored
  cell it's only a label: the score counts (as in Canvas). Typing a score in a
  Missing cell takes Missing away; typing 0 keeps it.
- **None** on Missing work leaves it out of the grade.
- **Late work in a class with no late policy** still counts as 0, as before. The
  cell shows the score and "Counts as 0", and the details can count it.
- **Excused** is what the Excuse button did, which stays on results pages. The
  score is kept and comes back. Excusing an assessment a student has open asks first.

These are in `lib/score-changes.ts` (`withChange`), `lib/grade-entry.ts` and their
tests. To change the "stays" rule for typed-over scores, change `typedScore`.

## Where it shows

Grades, its filters and sorting, the export, the class grade and letters, "Message
students who…", and the student's Grades page, which says "Entered by your
teacher" and shows the note. A score not shared yet tells the student nothing, note
included. An item's own page, Home and Needs attention still go by the student's own
work, as with filled-in and curved scores. A closed semester doesn't change by
itself: the teacher uses "Ask to update".

## For the build

- `score_changes` has a third kind, `set`. `grade_marks` holds the status and note;
  `grade_log` is the history, written by triggers, so changes made anywhere are in
  it. `set_grade_entries` saves one cell or many, all or nothing.
- `lib/grade-grid.ts` keeps the table's state outside React, so typing redraws one
  cell. It shows a change at once, saves one batch at a time, and asks for the
  page again when nothing is waiting.
