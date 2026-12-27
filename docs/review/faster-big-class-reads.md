# A big class with many quizzes stays quick (Dec 27, 2026)

**Live since Dec 27, 2026** (`66317962`).

Branch `claude/faster-big-class-reads`, on `claude/faster-held-questions`. Two
migrations, no app change. No grade, score or permission changes.

With 150 students and 30 quizzes, a teacher's Home, Dashboard, Students and one
student's page asked for the list of missing work, which took longer than the 8 seconds
the database allows. So they said "This page didn't load", every time I tried.

## What changed

1. `20271213120000`: four small permission checks ("which classes were given away",
   "does this person teach this class") are asked tens of thousands of times for one
   list. Written in sql, the database worked out how to run them again each time. Now
   they're written in plpgsql, with the same rule, and it works that out once. It never
   keeps an answer: who is asking and the tables are read at every call.
2. `20271213130000`: the list of missing work looks first at whether there's an attempt,
   before it works out any score; and one quiz's results count only that quiz, not
   every quiz the teacher gave.

Each can be undone by itself. The undo is the "before" file named in the migration.

## Numbers

On a private copy: 150 students, 30 graded quizzes, 72,000 practice answers.

| | Before | Now |
| --- | --- | --- |
| Home | didn't load (8 s) | 0.85 s |
| Dashboard | didn't load (8 s) | 0.5 s |
| Students | didn't load (8 s) | 0.6 s |
| One student | 8.2 s | 0.6 s |
| Needs attention | didn't load (8 s) | 0.6 s |
| Grades | 6.8 s | 3.2 s |
| Grades, download | 6.4 s | 3.1 s |
| One quiz's results | 4.1 s | 0.14 s |
| A quiz's page | 0.9 s | 0.4 s |

## Checks

- `supabase/tests/faster-big-class.test.mjs` undoes and redoes the change inside one
  transaction and compares everything a person can read: every table and view, the
  class grade with its hidden scores, and the four checks. For the teacher, co-teachers
  and helpers of all or some periods, one whose last day has passed, a teacher of
  another class, one who gave a class away, an admin, a student, one who left, one who
  moved period, the Test student, an observer and nobody signed in.
- One list in the class grade (hidden scores) can come in another order. The app keeps
  it as a set, so nothing shows it; the entries are the same.
- Access that ends stops at once, also in the middle of the person's own transaction.
  Many people in turn on one connection each get their own answer.
- Breaking a rule on purpose (classes given away, a dismissed quiz, a tie between two
  wrong answers) fails the test each time.
- The same comparison for 40 people of the browser tests' data: 8,080 the same. For the
  big class: its 4,530 quiz cells, 234 missing rows and six quizzes' results the same.
- Every database test passes (1,011), also with `claude/many-schools` merged (1,022).
- 188 Chromium tests pass: students, grades, quizzes, co-teachers, admin pages, student
  view, Home and Needs grading. The full browser run is left to GitHub and the Mac.

## Hand test

None needed. If you like: Home, a class's Students, and a quiz's results show what they
did before.
