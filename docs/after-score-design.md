# After a score

Status: **built 2026-12-24** on `claude/after-score`, joined with the new Grades page on
`claude/release-10`. Nic approved the drawings and the
build on 2026-12-24, with one change: the teacher decides on each quiz or test whether
practicing earns points back, and the course has a default for it.

When a quiz or test score comes out, a student sees which skills cost them points, and
can practice just those skills with new questions.

## What a student sees

On the result page, under the score:

1. **Skills that cost you points,** the most points first: points lost, points earned out
   of possible, and the question numbers once answers are shown. Skills with nothing lost
   are named in one line. Points lost on "Only on this assessment" questions are said in
   one line, since they have no skill. This shows whether or not the practice is on.
2. **Practice what you missed,** when the teacher has it on, with what it's worth: "It
   doesn't change your grade", or how many points can come back and until when.
3. **The questions that cost points,** with "Show all 20" for the rest.

"Retake for practice" stays, as the second button, when the practice is there.

### The practice

- One question at a time, taking turns between the skills. The question looks and works
  exactly as in practice (`app/ui/practice-card.tsx` draws both).
- **New questions only:** never one from this quiz or test, one that was on a paper of
  theirs, or one held for another quiz or test. A skill needs 5 of those to be
  practiced; otherwise the page says there aren't enough questions yet.
- **A skill is finished at 4 of the last 5 right,** on different questions, starting from
  zero. Four right in a row is enough. Finished stays finished.
- Switching away swaps the question, with no penalty, as in practice. So does opening
  the page again.
- Salty follows the class's Quest look and the student's plain look. No stars.
- The answers count toward the levels in My skills, by practice's own rule.
- Closed while another attempt is going, so it can't help with one in progress.

### Points back

- Finishing a skill earns back a quarter, half or all of what that skill cost.
- **The time** is 3 days, 1 week, 2 weeks or no limit, counted from the later of the
  score coming out and the teacher turning points back on. It ends at 11:59 PM, school
  time. After that a student can still practice.
- Both numbers are kept: "91 on the test, and 4.5 earned back". The score never goes
  over 100%. A late deduction still applies, and is said on its own line.
- None on a score the teacher set (on the results page, or typed over it in Grades), on
  excused or Not graded work, or once the semester is closed.
- The points are worked out each time they're read, never stored. Changing the share
  changes points already earned, so the setting warns first and says how many students.

### On the Grades page

- **What to do next** lists each score with skills still to practice: what finishing them
  adds to the class grade, the points and until when. When it adds nothing, it says how
  many skills instead, and comes after the work that does.
- **An opened quiz or test score** names the skills that cost points, says which are
  practiced, and has the same button. It's read when the score is opened.
- **An observer** sees both, about the student, with nothing to open. They can't practice,
  and see nothing before the student does (`observer_missed_skills`,
  `observer_missed_work`).

## What the teacher sees

- **Settings › Grading and results:** the switch, then "Does it change their grade?" No
  (the start), or Yes with the share and the time. It's one setting for the whole quiz or
  test, for all its periods.
- **Course defaults › Assessments:** the same, for new quizzes and tests. Off and No to
  start. Existing ones don't change.
- **A period's results › By skill:** who lost points on each skill, who has practiced and
  finished, and a button to turn it on or off after scores are out. A student's score says
  how much of it was earned back.

## Empty, loading and error states

- Nothing lost: "No points lost on any skill".
- Score not out: nothing about skills, as nothing about the score.
- No question comes: the message, and Try again. An answer that couldn't be sent stays on
  screen to send again.
- If the skills can't be read, the score and answers still show.

## Who can see what

- `missed_practice_cards` and `missed_practice_skills`: the student's own and their
  teacher's, read only. Every write goes through a function that checks the caller.
- The right answer leaves the database only with the feedback on a recorded answer.
- The Test student is in no count.

## When a class is copied, or an assessment duplicated

A duplicate keeps the three settings; its time starts again. No student work is copied.
A new class starts from its own course defaults.
