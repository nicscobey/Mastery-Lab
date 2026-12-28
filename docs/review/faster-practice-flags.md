# Needs attention stays quick with many practice answers (Dec 26, 2026)

**Live since Dec 26, 2026** (`36a1a272`).

Branch `claude/faster-practice-flags`, on `main` at `d5c979df`. One migration, no
change to the app's code. Nothing looks different.

Two of the lists behind Needs attention got slower with every practice answer:

- **"Consistently very fast"** compared each answer with every other one, so its
  time grew with the square of their number. The database stops anything at 8
  seconds, and it got there at about 14,000 answers: 150 students with about 95
  each. From then on the class's Home and Students pages wouldn't open.
- **"Struggling"** read every answer to find each student's last 20.

| Answers | Very fast, before | now |
| --- | --- | --- |
| 5,100 | 1.2 s | 0.03 s |
| 10,200 | 4.6 s | 0.05 s |
| 14,500 | 9.0 s | 0.08 s |
| 72,300 | 5 minutes | 0.4 s |

Struggling, with 72,300 answers: 0.55 s before, 0.24 s now.

## Migration

`20271211120000_mastery_lab_faster_practice_flags.sql` replaces the two views
`student_speed_flags` and `student_struggling`: the same names, columns, rows and
access. It changes no saved data. It can go before or after the app. To undo it,
put the two earlier views back.

## Checks

- `supabase/tests/faster-practice-flags.test.mjs` keeps the old views beside the
  new ones and compares every row, on four sets of made-up answers, for the
  class's teacher, co-teachers and helpers of all or some periods, one whose
  last day has passed, a teacher of another class, an admin, students and an
  observer. It covers ties, zero and missing times, dismissed flags, the Test
  student, and a student who wasn't given the work.
- "Struggling" now starts from the progress rows (`assignment_progress`), not the
  answers. No one is left out: an answer can't be saved without its card, a card
  without its session, or a session without a progress row, and none of those can
  be deleted while an answer needs it. Leaving, coming back or moving period keeps
  the row. The test does all three, and checks those links are there.
- 18 more made-up sets, up to 21,600 answers, compared outside the tests: the same.
- Every database test passes, on `main` and on `claude/many-schools` (`d9d256ff`)
  with this migration in place. That branch's own migrations don't touch these views.
- On a slow computer `schools.test.mjs` can reach the 180 second limit. It is then
  cut off half way, and every later file fails with "admin role required". By
  itself it passes.

## Hand test

Nothing new to see. On a class with practice, open its Home and Students pages:
the same students need attention as before.
