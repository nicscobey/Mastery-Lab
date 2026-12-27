# "Is this question held for a quiz?" stays quick (Dec 27, 2026)

**Live since Dec 27, 2026** (`66317962`).

Branch `claude/faster-held-questions`, on main `15eeea66`. One migration,
`20271212120000` (December 12, 2027). No app change, and no answer changes: which
questions students can practice, and who sees what, stay as they are.

A question written for a quiz is held back from practice until the quiz has closed for
everyone. For every held question, the database worked out the closing time of every
student in every period of the quiz, also long after it closed. So Units, practice,
skill and quiz pages would get slower with every quiz of the year.

Now it goes through only the students who can close later than their period: those with
their own dates or time for that quiz, or extra time in the class. And a period that's
still open holds its questions without going through anyone.

## Numbers

On a private copy: 180 held questions, a closed quiz in five periods, 150 students.

| | Before | Now |
| --- | --- | --- |
| The list of held questions | 2.6 s | 0.14 s |
| Units | 2.8 to 3.4 s | 0.23 s |
| The quiz's page | 2.8 s | 0.31 to 0.34 s |
| A practice | 1.9 s | 0.39 to 0.43 s |
| A skill | 1.6 to 1.9 s | 0.22 s |

## Checks

- `supabase/tests/faster-held-questions.test.mjs` keeps the earlier versions beside the
  new ones and compares every answer: 60 made-up mixes (own dates, extra time, open,
  paused, handed-in and practice attempts, work not given, students who left, the Test
  student, archived and waiting), then step by step in the app (a later date, extra time,
  another attempt, a pause, groups, a student who moves period, leaves and comes back).
  Asked as the teacher, a co-teacher, a helper, another teacher, an admin, a student and
  an observer. All the same.
- The test does notice: leaving out extra time, or students' own dates, fails it.
- Every database test passes, also with `claude/many-schools` merged.
- 77 Chromium tests about quizzes, skills, units and Save changes pass. The full browser
  run is left to GitHub.

## Hand test

None needed. If you like: open Units in your biggest class.

## Undo

Put back the two functions as they were (the migration says where).
