# Scores like 1.1 were refused (`claude/two-decimals`)

On `claude/points-stay-2` (3236ac2d). No database change. Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`).

Typing 1.1 for an answer said "Use at most 2 decimals" and didn't save. So did
135 of the 1,001 scores from 0 to 10: 2.2, 2.3, 4.1, 8.2. The check compared
the number times 100 with that rounded, and to a computer 1.1 × 100 is
110.00000000000001.

## Where it was wrong

One shared check now, `atMostTwoDecimals` in `lib/two-decimals.ts`:

- a typed score: Grade answers, the hand-in grader, group scores and a rubric's
  own score (`lib/grader.ts`)
- what handed-in work is worth (`lib/clean-settings.ts`), and its older rubric
  rows (`lib/hand-in/settings.ts`)
- what a question on a quiz or test is worth (`lib/test-rules.ts`): the box went
  back to the old number with no message
- what star extra credit is worth (`lib/star-extra-credit.ts`)

## Looked at, and right already

- Scores typed in the gradebook, weights, and late-work percents: read as text.
- A rubric's rows on Grade answers and in the grader: right, now on the shared check.
- The rubric editor, the rubric spreadsheet and the Canvas import: they round.
- The database: its checks use exact decimals (`numeric`).

## Tests

- `lib/test/two-decimals.test.ts`: all 1,001 scores, every amount to 1,000, and
  every three-decimal number under 10 refused, for each place above.
- `82-points-stay` 7: 1.1 for an answer, and a question worth 2.2.
- `89-co-teachers` 4: 8.2 in the hand-in grader.

## Hand test

1. On Grade answers, type 1.1 for an answer and press Tab. It says "✓ Saved".
2. Type 1.234. It says "Use at most 2 decimals."
3. In a draft quiz, make a question worth 2.2 points and reload. It's still 2.2.

## Checked (Dec 30)

- Chromium: `82-points-stay`, `82-typed-and-paper-answers`, `83-rubric-answers`,
  `85-two-graders` and `89-co-teachers`, 30 of 30. WebKit: `89-co-teachers`, 9 of 9.
- Unit tests: 1,547 pass; the safe-fetch one can't finish in the cloud container.
  With the old comparison put back, all three new ones fail.
- Not tried in a browser: group scores, a rubric's own score, what handed-in
  work is worth, and star extra credit. They have the unit tests.
- Not run: the full suite, and the Mac-only tests.
