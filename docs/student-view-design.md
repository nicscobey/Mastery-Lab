# Student view (approved by Nic, Dec 2026)

"See as a student" at the top of every class page opens the matching student
page as that period's **Test student**: the student's own pages, real saved
work, the same rules. Built on `claude/project-thread-9q9hmy`; what was decided
while building is in `docs/review/student-view.md`.

## The frame and bar

- Magenta frame and bottom bar on every page while it's on, in full screen too:
  "Student view: you're the Test student in Period 3", then **Switch period**,
  **Reset**, **Leave student view**. On a phone: "Student view · Period 3" and
  **Options**. The page ends above the bar.
- Leave goes back to the teacher page it was opened from.
- The browser's other tabs wait with "You're in student view". Nothing on them
  is lost.
- It ends by itself after a long break: you're back in your own account.
- Drafts aren't there (a student can't see them). **Preview as student** stays.
- No periods yet: the button is off, with "Add a period first".

## Where the Test student shows

| Place | What it does |
|---|---|
| Grades | Last row of its period, once it has done something: "Test student · doesn't count" |
| Assessment results, live view, hand-in grader | Last, in no count |
| Averages, graded counts, skill reports, students, race, goals, star extra credit, export, printed lists, saved semester grades | Never |
| Needs attention, emails, family codes | Never |

Work can be excused for it, and its grades follow letter grades, drop lowest
and semesters.

## Reset

- Asks first, says what it removes, starts on Cancel: **Clear Period 3** or
  **Clear all periods**. It can't be undone. Students' work is never touched.
- An item only the Test student has started says so and offers **Reset the Test
  student and edit**. Once a real student starts, it locks as always.

## Later

- "Pretend it's…" a date.
- Reset one item.
