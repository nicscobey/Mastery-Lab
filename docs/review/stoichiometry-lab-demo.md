# Review: the stoichiometry lab, playable version (Dec 25, 2026)

Branch `stoichiometry-lab-demo`, from `main` (`05e7e987`). **No migration.**
Nothing in the app opens it, so nothing changes for anyone. The design is
`docs/labs/stoichiometry-lab.md` (its last section is this version).

## Different from titration (needs Nic's OK)

1. **No gloved hands.** The dish, scoop and acid bottle move by themselves.
2. **Buttons as well as objects:** scoop, squeeze and hot plate settings
   also have buttons at the bottom.
3. **Answers are on a card beside the bench**, not in the notebook, which
   fills itself in.
4. **One run, no trials.** The dots at the top left are the seven parts.
5. **The dish is weighed empty and subtracted**, with no tare.
6. **The score is the three problems at the end** (eight answers), not
   technique.

## Decisions

- Mole tables, XS for excess, 3 significant figures, and "the reactant that
  makes less product is limiting", as in the class notes.
- Moles and molar mass get one line of review, not a lesson.
- The worked example is a different reaction (ammonia), so the student's own
  answers aren't given away.
- The prediction comes before the reaction, so there's something to test.
- Heating and cooling run 10 times faster than real time.
- A blue glaze inside the dish, so the salt can be seen.
- The new equipment stays in this lab's folder, not the shared one.

## Taken as the five students (Dec 25, 2026)

Nic asked for the labs to be taken as a student and improved. Ari, Jules,
Sol, Wren and Kit (the made-up test students) each took it in the page.
What got in the way, and what changed:

| Problem | Now |
|---|---|
| Six lines of worked example before the first box (Ari, Wren) | One step shown, then the same step with the student's own numbers, three times |
| No way back to the example while working (Ari, Sol, Wren) | "Look at the ammonia example again" on the card, with Salty's words |
| Stuck meant guessing (Wren) | "Show me how", and "I'm stuck" on the last problems |
| One slip on a last problem and it was over | Another one like it, and the better one counts. The report also gives the first try |
| One early slip made every later answer wrong | The right steps from a wrong number still count |
| A subscript used as a coefficient wasn't named (Ari) | The help says which subscript, and what it counts |
| The mole ratio was given on the student's own table (Jules) | It shows ? over ? until they've worked it out |
| Why moles and not grams? Why isn't 1.90 g of powder 1.90 g of salt? (Kit) | The first is explained; the second is a new question |
| Mole, reactant and product used without a reminder (Ari, Sol) | Said in the lab, and in the notebook's words from the start |
| Problem 2 never said what to find (Sol) | It asks, and gives formulas beside names |
| Leaving the lab for a calculator (phone, Chromebook) | A calculator on the card |

A pretend student can't show that a lab teaches. Only real students can.

## Checks

- Unit tests: 22 of 22 pass (`lib/labs/stoichiometry/test`). A careful run
  for 120 different students gets every problem right, with a yield between
  94% and 100.5%.
- Typecheck and lint: no problems in this lab's files. The whole app's
  checks have **not** been run (a branch can't be pushed from here).
- Played in Chrome in sections covering every step, start to hand in, with a
  wrong answer first on every practice card, at 1280 by 800; most of it
  again at phone size. No errors. Keyboard only (reduced motion) through the
  first acid; leaving and coming back; starting over; free play: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Open it and choose **Guided, with Salty**. It should look like the
   titration room.
2. In part 2, watch the ammonia example. Do the arrows show where each
   number goes?
3. Answer one card wrong. Does the help make sense to a student?
4. In part 3, hold **Squeeze acid** and watch the table. Is it clear why the
   salt stops going up?
5. In part 5, is drying it twice worth the time?
6. Finish and hand in. Is the report what you'd want a student to see?
7. Try **Free play** and heat the dish on High.
8. Is it the right length?
