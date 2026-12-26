# Review: the gas laws lab, first version (Dec 25, 2026)

Branch `gas-laws-lab`, from `unit-6-labs` (`760c6b1`). **No migration.**
Nothing in the app opens it, so nothing changes for anyone. The design is
`docs/labs/gas-laws-lab.md`.

## Different from titration (needs Nic's OK)

The same four as the Unit 6 labs: **no gloves or goggles step**, **buttons as
well as objects**, **answers on a card**, and **one run, no trials**.

## Decisions

- The three laws are found first and named after: Gay-Lussac's, Charles's,
  Boyle's. Then one equation holds them all.
- Celsius to kelvins is taught here. The notes give kelvins only.
- No two-condition problems (P₁V₁ = P₂V₂): the notes don't have them.
- The virtual lab's own problems aren't used.
- About 1,500 to 2,100 words of reading. My guess is 15 to 35 minutes.

## Played as the five made-up students

| Student | Score | What got in the way | Now |
| --- | --- | --- | --- |
| Ari, has gaps | 4 of 8 | A calculator answer without parentheses (179781) was "can't read" | Any number can be typed, and the note says to add parentheses |
| Jules, rushes, on a phone | 2 of 8 | Nothing stopped them; guessing doesn't pay | |
| Sol, learning English | 6 of 8 | Nothing | |
| Wren, afraid of being wrong | 7 of 8 | Nothing: Show me how covers every practice card | |
| Kit, asks why | 7 of 8 | Nothing | |

Also changed: the arrows went over the numbers in PV = nRT; the bottle covered
the pressure; one card on a phone had a long table. Made-up students find dead
ends; they can't show that it teaches.

## Checks

- Unit tests: 11 pass (`lib/labs/gas/test`), 60 sets of questions played
  through. All 268 lab unit tests pass, with the shared page's changes.
- Typecheck of the whole app and lint of the lab folders: no problems. The
  whole app's test suite has **not** been run (a branch can't be pushed from
  here).
- Played in Chrome start to hand in at 1366 by 768, 1280 by 720 and 375 by
  720: no errors. Practicing a part again and free play: work.
- Keyboard only: from the second part to the last mystery question.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer (the
  test computer draws in software), real students, a screen reader.

## Hand test

1. Choose **Guided, with Salty** and heat the gas. Choose **Look closer**. Are
   the flashes clearly pressure?
2. Lock the piston and heat it. Is it clear why the volume can't change?
3. Put the balloon in ice water, then crush the can. Do they match your demos?
4. On the PV = nRT card, do the arrows help?
5. Type a wrong number. Does the note make sense to a student?
6. Hand in. Is the report what you'd want a student to see?
7. Try **Free play**: pin the piston, add gas, squeeze.
8. Is it the right length for one sitting?
