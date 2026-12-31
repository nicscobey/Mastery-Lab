# Fill in empty scores, curve scores, hide scores

Status: **built Dec 22, 2026, being checked; not live.** Nic said "looks good" to the menu
these sit in (`docs/class-grade-design.md`, "An item's menu") and sees how each
works before it goes live. Built after letter grades and semesters are live,
because they change the same grade views.

## What the first two share

- **The real score is never overwritten.** The change is kept beside it, with
  who made it and when, so Undo always brings back exactly what was there.
- **A preview first:** each student's score now and after, and "Changes 12
  students' scores". Nothing is saved until **Apply to 12 scores**.
- **Undo** in the message right after, and later as "Undo curve" or "Undo
  filled-in scores" in the item's menu. Scores the teacher typed one by one in Grades
  stay (`score_changes.by_hand`).
- **One period or all of them:** what Grades is showing, and the preview says which.
- **A closed semester doesn't change by itself.** The teacher uses "Ask to
  update", as with late work.
- Excused work is never touched. Unshared scores stay unshared.
- In Grades, a curved score says "Curved" under it, and what it was. A filled-in one has
  the small corner that marks what the teacher entered (`docs/gradebook-typing-design.md`).
  The student sees the new score, with the word.

## Fill in empty scores…

- Type a score, in points or percent. It starts at 0.
- **Who:** students who are missing it (chosen to start), or everyone with no
  score. Work waiting to be graded, or that a student has open, isn't empty.
  Neither is a score the teacher typed for a student, a zero too. The database keeps it as
  well, so Undo can't take away one typed after the fill.
- **If a student hands it in later, their real score takes over** once it's
  graded, with any late policy (decided by Nic, Dec 22).

## Curve scores…

- **Add the same to everyone** (such as 5 points), or **make the highest score
  100%**, which adds what the top student lost to everyone.
- Nobody goes over 100% unless the teacher checks "Allow more than 100%".
- Missing work and filled-in scores aren't curved.
- A score graded afterward isn't curved by itself. The menu says "3 scores aren't
  curved" and offers to include them.
- Canvas's bell curve isn't here: it can lower a student's score.

## Hide scores from students

- For assessments and hand-ins, one period at a time. Practice, labs and videos
  show scores as students work, so there's nothing to hide.
- Asks first: "Hide Period 2's scores? 28 students have been able to see theirs.
  Their class grade leaves this out until you share it again."
- Hides the score, the comments and the answers from the student. (The family
  page shows no scores.) **Share scores** brings them back.
- It holds even when the item's setting would show scores by itself, until the
  teacher shares them.

## For the build

- One table for changes to a score (`score_changes`), beside the score. The class
  grade is worked out in one place (`lib/class-grade.ts`), which applies them, so
  Grades, the export, letters, the student's own grades and a semester being
  closed all agree. An item's own page still shows the score as graded.
- Late work in a class with no late policy normally counts as 0. Where a score
  was filled in, the late work's own score takes over instead.
- Only the item's teacher can write a change. A student is told of theirs with
  their class grade, and never for a score that isn't shared yet.
- Test as the student: a hidden score, comment or answer reaches no page or
  function, including a paper that was already open.
- Test with: late policies, drop the lowest, extra attempts, a student who moves
  period, a curve then a regrade, a fill then a hand-in, a closed semester.
- Copying a class copies none of this.
