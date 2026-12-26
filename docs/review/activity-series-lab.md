# Review: the metals lab, first version (Dec 25, 2026)

Branch `unit-6-labs`, from `main` (`05e7e987`). **No migration.** Nothing in
the app opens it, so nothing changes for anyone. The design is
`docs/labs/activity-series-lab.md`.

## Different from titration (needs Nic's OK)

The same four as the ionic equations lab: **no gloves or goggles step** (acid
and silver nitrate would need both), **buttons as well as objects**, **answers
on a card**, and **one run, no trials**.

## Decisions

- **Changed Dec 25 (Nic):** equations are balanced by counting atoms in full
  formulas, as in the notes. Electrons crossing over stay as a picture only;
  no question, help or table uses them. The electron balancing moved to its
  own redox lab.
- Mystery questions avoid the notes', the problem set's and the lab's own
  reactions. The activity series is on the card for four of the seven, as on
  the class's sheet.
- About 1,800 to 2,200 words of reading. My guess is 20 to 40 minutes.

## Played as the five made-up students

| Student | Score | What got in the way | Now |
| --- | --- | --- | --- |
| Ari, has gaps | 4 of 11 | The balancing help didn't say where 6 comes from | It shows it: the smallest number 3 and 2 both go into |
| Jules, rushes, on a phone | 3 of 11 | The results table covered the window while testing metals | On phones it stays in the notebook |
| Sol, learning English | 10 of 11 | "Zinc sulfate" as the coat wasn't answered | The note says where the zinc sulfate is |
| Wren, afraid of being wrong | 10 of 11 | Nothing: Show me how covers every practice card | |
| Kit, asks why | 11 of 11 | Nothing | |

Also changed: the first mystery always reacted, so guessing worked. Now it may
not. Made-up students find dead ends; they can't show that it teaches.

## Checks

- Unit tests: 11 of 11 pass (`lib/labs/metals/test`), 200 seeds played
  through; every equation balances, and every atom and charge in the window is
  accounted for. The ionic equations lab's 19 still pass.
- Typecheck and lint: no problems in this lab's files. The whole app's test
  suite has **not** been run (a branch can't be pushed from here).
- Played in Chrome start to hand in at 1366 by 768, 1280 by 720 and 375 by
  720, and the second half at 900 by 600: no errors.
- Keyboard only: the first three parts, and equations to the third mystery.
  Practicing a part again, free play and clicking a strip: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Choose **Guided, with Salty** and put the zinc in the copper sulfate.
   Choose **Look closer**. Does the picture help, with electrons only shown?
2. Rank the five metals. Is the table enough to do it?
3. On the balancing cards, do the arrows help?
4. Answer a card wrong. Does the help make sense to a student?
5. Watch magnesium in acid, and chlorine in potassium bromide.
6. Hand in. Is the report what you'd want a student to see?
7. Try **Free play** with copper in silver nitrate.
8. Is it the right length for one sitting?
