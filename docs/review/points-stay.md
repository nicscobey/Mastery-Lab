# Points on "Grade answers" stay as given (`claude/points-stay`)

On main 9eccdc85. No database change. Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`).

`82-typed-and-paper-answers` test 7 failed once: it gave 2 points, opened the
page again, and saw 3. That was the test, but looking into it found two real
problems on the page.

## What was wrong

1. **Reloading or closing the page right after clicking points lost them.** The
   button looks pressed at once, and the save takes a moment (two trips when an
   earlier answer was lost). Nothing asked. The older points stayed saved.
   The hand-in grader and the gradebook already asked; this page didn't.
2. **Going to another page and back while points were being saved could show
   the older ones.** The page was read before the save and arrived after it. The
   new points were saved; only the screen was wrong until the page was loaded again.

The test went wrong the first way. "✓ Saved" is on a card all along,
see-through until its save is done, so waiting for the word waited for nothing.
The test then opened the page again and stopped its own save.

## What changed

- Closing or reloading asks first while any points are on their way, also after
  leaving the page for another one in the app (`lib/latest-grade.ts`).
- A save's answer brings the server's time, and so does the page, from just
  before its points were read. A page read before a save doesn't replace the
  points saved here. One read after it does, so another teacher's change shows.
- Tests on this page wait for "✓ Saved" to be visible.

Known limit: another teacher's change made within the moment between those two
times shows on the next load. Saving over it still asks.

## Tests

- `82-points-stay`: both problems, with replies held and let go in the order that
  causes them. Each fails without its part of the fix.
- `lib/test/latest-grade.test.ts`.
- Chromium only, like the other quiz files (the student's quiz runs full screen).

## Hand test

1. As a teacher, open a quiz with a written answer and choose Grade answers.
2. Click some points and reload the page at once. Either the browser asks before
   leaving, or the points are there after the reload.
3. Click other points, go straight to Units and come back. The new points show.
