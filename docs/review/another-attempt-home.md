# Another attempt shows on Home (part of `claude/shared-browser-start-2`)

No database update. Live since Dec 30, 2026 (`07e1f1ff`).

A student whose teacher gave them another attempt at a quiz or test saw nothing about it on Home: it had been handed
in, so Home left it out. Now it's there until they've taken it or it closes:

- **Open now:** with "attempt 2", when it closes, and Start, which goes straight to that attempt's start page.
- **For later**, when the teacher set a time for it (or the wait between attempts isn't over): on the day it opens.
- The calendar, All my work and the line under the greeting ("1 quiz open") count it too.

Also: a quiz or test the teacher opens later for one student said the class's opening time on Home and the calendar.
It says theirs now.

## Decisions (NOT confirmed by Nic; easy to change)

- Only an attempt the teacher gave **this student** shows. Where a quiz lets everyone try more than once, unused
  attempts don't show on Home, so students who already did well aren't nagged. The class page still offers them.

## Hand test

1. As a teacher, open a quiz a made-up student has handed in, and choose Allow another attempt.
2. As that student, open Home. The quiz is under Open now with "attempt 2". Press Start: it says Attempt 2.
3. Take it and hand it in. It's gone from Home.

## Checked (Dec 30)

- A new test in `29-attempts` (for later, open now, started, handed in, and a quiz everyone may take twice) passes in
  Chromium and fails without the change; the rule has a unit test.
- Nearby, Chromium, on a fresh test database, together with the Esc change: Home, its calendar, attempts, quests,
  leaving a quiz and signed-out quizzes, 110 of 110.
- Not run: Safari's engine, the full suite, the Mac-only tests.
