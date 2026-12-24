# The Grades page for students and observers (Dec 24, 2026)

Asked for by Nic on Dec 23: a grades page far better than Canvas's, with "What if"
and how the class did on each score. **Decided by Nic:**

- An **observer** is anyone a student lets see their work: a parent, a guardian, a
  tutor. The app says "observer", as Canvas does, never "parent" or "family". One
  observer can follow several students.
- Observers see everything their student sees, "What if" and the class comparison
  included (replaces the roadmap's earlier "without What if").
- A teacher can turn the class comparison off for a class. It's hidden when only a
  few students have a score.
- The comparison is one sentence and a simple bar first; the box plot is one tap away.

## 1. The page, in order

1. **The grade so far:** percent, letter, the change since last week and the score
   behind it, and each category. Picking a category shows only its scores.
2. **What to do next:** missing work that can still be handed in, then practice under
   way, each biggest gain first. The gain for missing work is at the most it can earn
   now, by the late policy; when the teacher decides that, there's no number.
3. **What if?** Pick a grade to finish with. It says the one percent that would get
   there on everything still to come, and what that is in points. "Try other scores"
   and "Put these in the list" open a box beside each item, and a yellow strip shows
   the pretend grade beside the real one. Pretend scores live in the open page only.
4. **All scores:** Missing, Waiting for a score, Scored, Still to come. A row opens to
   the class comparison, what it counts for and a button to the work. The teacher's
   note shows without opening it. New scores since the last visit say "New".
5. **How the grade is worked out,** folded.

A closed semester shows its final grade and scores, without 2 and 3.

## 2. One calculation

`lib/class-grade.ts` still works out every grade. `lib/grade-inputs.ts` holds what one
student's grade is worked out from, and `gradeFrom` runs it again with some percents
swapped; with nothing swapped it is the grade. The change since last week, the gains,
the goal and the pretend grade (`lib/what-if.ts`) are all that one function, so none
can disagree with the real grade.

- **Since last week:** the grade without scores that came in within 7 days, and with
  older scores as they were before the teacher changed them.
- **The goal:** the lowest whole percent that gets the letter shown on screen. Work
  waiting for a score isn't counted, and the page says so.
- **Still to come** includes tests and labs that haven't opened, in units students can
  see; the teacher may add more, and the page says that too.

## 3. How the class did

`my_score_comparison` answers with five numbers and how many scores there are, never
anyone's score. It counts every period of the class, one score a student, only scores
shared with that student, and never the Test student or someone who left. Fewer than
10 scores: it says so and gives no number. It's asked for only when a score is opened,
so the page stays light. Never on the class grade itself. Each person can hide it for
themselves, on every score.

`private.score_that_counts` is `itemGrade` (lib/class-grade.ts) in SQL. Both are tested
against the same 225 cases (`supabase/tests/fixtures/score-cases.json`), so changing
one without the other fails a test.

## 4. Observers

- **Your students:** a panel for each, with their classes, grades and what's missing.
  With one student it goes straight to them.
- **Change student** is a button on the student's page and on every page of a class.
- The same Grades page, in words about the student, with nothing of theirs to open.

`observer_grades_page`, `observer_score_comparison` and `observer_class_grades` check
the link, then ask the student's own function as that student, so an observer can't
see anything the student can't, or sooner. Nothing is recorded as the student.

In the code and the database the role is still `parent` and the addresses `/family`:
only the words people read changed.

## 5. Not built

- Marking which score a change came from on a chart over time.
- Observers' weekly summary, sign-up and invitations by the school office (Nic: only
  the office invites; docs/roadmap.md).
- "What if" for several classes at once.
