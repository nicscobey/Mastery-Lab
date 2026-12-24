# Full rubrics: how they work

Nic asked for what Canvas's rubrics do (Dec 23, 2026) and approved the drawings on
Dec 24. Review notes and hand test: `docs/review/rubrics.md`.

## A rubric

Rows, each with a name, points and 2 to 8 levels. Rows can have different numbers of
levels. A level has a name, a score (or a range, such as 1 to 2) and an optional
description. A row can also be points only, or a comment only. A whole rubric can be for
feedback, without points. Up to 20 rows. It's stored as one JSON value
(`lib/rubric.ts` reads and checks it; `private.valid_rubric` checks it in the database).

**Making one** (`app/ui/rubric/new-rubric.tsx`): name the rows; level names, points and
the number of levels fill in from one setting. Anything changed by hand stays. Three are
ready made, with their descriptions written: Lab report; Claim, evidence, reasoning; and
Presentation. "Start my next rubric this way" keeps the settings (`rubric_starts`).

## Where they live

- **A class's rubrics** (`public.rubrics`): `/classes/[id]/rubrics`, reached from Class
  settings and Units. Each class has its own copy. "Put away" hides one without touching
  work that uses it.
- **Sharing** (`rubric_shares`): with nobody, every teacher at the school, or chosen
  teachers. They can look and take a copy. They can't change it, and never see scores.
- **Spreadsheets** (`lib/rubric-csv.ts`): CSV in the columns Canvas uses, both ways.
- **On work, always a copy:** `hand_in_rubrics` for a hand-in, and inside the question's
  settings for a typed, paper or file question. Changing the class's rubric changes no
  work until the teacher presses "Update" on the rubric's page, and never a question
  students have already been given.

## Scoring

One click a row, or a number key; each number of a short range is its own button.
Any points can be typed, and points above the row's are extra. A comment can go on
each row (`app/ui/rubric/score-rows.tsx`).

- **A hand-in** counts as graded once every row is scored. The rubric sets the hand-in's
  points, unless it's for feedback only; then the teacher types a score, or none.
- **A question** gets the rows' share of what it's worth there: 7 of 8 on a question
  worth 4 is 3.5. Never more than it's worth.
- **The teacher's own score** ("Override the score", `app/ui/rubric/own-score.tsx`): offered
  once every row is scored, for the times a student gets some grace. The final score
  counts, the rows stay as they are, and students see both numbers. "Use the rubric's
  score" takes it back. It's kept next to the score (`hand_in_grades.own_total`,
  `assessment_answer_grades.own_points`). If a row loses its score, the final score waits
  until the row has one again. On a question it can't go over what the question is worth.
- **How the class did on each row** (`lib/rubric-results.ts`): average, students at each
  level and the lowest row, on the hand-in's Results.

## Changing one after grading

Changes to wording apply to everyone. A change to how it's scored asks first:

- **Keep:** the scored work stays as it is, out of what it was. The rubric it was scored
  with and its points are kept with the score (`hand_in_grades.scored_with`, `out_of`),
  and all grade math uses them.
- **Grade again:** the earlier score counts until every row has a new one
  (`hand_in_grades.regrade`). Rows that didn't change stay filled in.

The teacher can do either for one student, in the grader.

## Students and observers

- Before: the whole rubric, unless the teacher turns that off.
- After the score is out: each row's points, the level reached, what full points takes and
  the comment. "Show every level" opens the rest. On a test, with the score, even when
  the answers aren't shown.
- When the teacher overrode the score, a line under the rows says what the rubric gives and
  what the teacher changed it to. The copy with comments says it too.
- **Scoring themselves** (hand-ins, off by default): after handing in and until the score
  is out. The teacher can show it while grading. It never changes the grade.
- Observers see the same rows inside the opened score on Grades. They're read when it's
  opened (`observer_hand_in_rubric`).

## Later

Rubrics from a Canvas course (with the Canvas import), and linking a row to a skill.
