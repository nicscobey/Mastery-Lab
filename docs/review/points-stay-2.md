# Points on "Grade answers", the rarer cases (`claude/points-stay-2`)

On `claude/points-stay` (c6012818). No database change. Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`). From the
retest of that branch.

## What was wrong, and what it does now

1. **Points put back to what the page opened with.** Opened at 3, gave 1, and a
   co-teacher (or your second tab) gave 3 again: back on the page it showed 1
   until a reload. The page compared what it read with what it had read last,
   not with the screen. Now each newly read page is compared with the screen.
   The browser's Back didn't read the page again at all; now it does
   (`useFreshOnBack`).
2. **A few other pages while points were saving.** The page is dropped after a
   few others, so coming back opened a new one on the older points, for good.
   Points on their way are now remembered outside the page
   (`lib/latest-grade.ts`). The new page shows them with "Saving…", and nothing
   more can be given on that answer until they're in. If they don't save, it
   shows what is saved and says so.
3. **Points or a comment still in a box you haven't left** were lost on a reload
   with no question. Now it asks, until they're saved or back to what they were.
4. **"Graded by you" stayed** after a co-teacher changed the points. It now names
   whoever gave the points on the screen.

Also: if a save fails while something newer has been typed, the newer one is
tried at once, so the page never shows points that nothing is saving.

Known limits: a comment half typed is dropped if another teacher changed that
same answer in the meantime and you leave and come back. Leaving a box by a
click saves it, so this takes leaving with the keyboard or the browser's Back.
A save that fails while you're on another page says so only once you're back.

## Tests

- `82-points-stay` 3 to 6, and `89-co-teachers` 4 for "Graded by".
- `lib/test/latest-grade.test.ts`.
- `82-points-stay` runs in Chromium only, like the other quiz files.

## Hand test

1. Open a quiz with a written answer, choose Grade answers, and give points.
2. Open the same page in a second tab, and give different points there.
3. In the first tab go to the quiz and back. It shows the second tab's points.
4. Type a comment and, still in the box, reload. The browser asks first.
5. Click outside the box, wait for "✓ Saved", and reload. Nothing asks, and the
   comment is there.

## Checked (Dec 30)

- Chromium: `82-points-stay`, `82-typed-and-paper-answers`, `83-rubric-answers`
  and `89-co-teachers`, 26 of 26. `85-lost-reply`, `85-two-graders` and
  `85-two-windows` passed before the last change (Back reads the page again),
  which only this page uses.
- WebKit: `89-co-teachers`, 9 of 9. The other three don't run there.
- Unit tests: 1,544 pass; the safe-fetch one can't finish in the cloud container.
- On c6012818's app, `82-points-stay` 3 to 6 and `89-co-teachers` 4 fail.
- Not run: the full suite, and the Mac-only tests.
