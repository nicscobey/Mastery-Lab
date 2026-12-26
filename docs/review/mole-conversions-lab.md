# Review: the mole conversions lab, first version (Dec 25, 2026)

Branch `mole-conversions-lab`, from `main` (`05e7e987`). **No migration.**
Nothing in the app opens it, so nothing changes for anyone. The design is
`docs/labs/mole-conversions-lab.md`.

## Different from titration (needs Nic's OK)

1. **No gloved hands.** A scoop moves on its own. Goggles are one click.
2. **The particle counter isn't a real instrument.** Salty says so.
3. **Buttons as well as objects:** − and + for each size of scoop.
4. **One run, no trials.** The dots at the top left are the six parts.
5. **Answers are on a card beside the bench**, not in the notebook, which
   fills itself in.

## Decisions

- One substance at a time: mole ratios are left to the stoichiometry lab.
- The class lab's three substances, but different amounts from it and from
  the problem set, so neither is given away.
- Atomic masses to three decimals and 6.02 × 10²³, as in the class notes.
- Answers may be rounded (within about half a percent). One rounded too far
  is told so.
- No calculator on screen: students are told to have one.
- Water is weighed in the boat, not measured in a graduated cylinder.
- The bench clears itself between samples.
- The challenge's numbers differ from student to student (three of each).

## Improved after playing it as five made-up students (Dec 25)

Nic asked for the labs to be taken as a student and improved. The five are
the ones used for the lessons (Ari, Jules, Sol, Wren, Kit).

| Student | What got in the way | Now |
| --- | --- | --- |
| Ari, has gaps | Covalent, ionic and amu were used with no reminder; mol sounds like molecule | A picture card for the four kinds of substance; one line on each |
| Jules, rushes | Any wrong answer gave the right one to copy; challenge titles named the conversion | One more problem after a miss; the challenge is mixed and unnamed |
| Sol, learning English | Whole examples appeared at once beside several new words | Examples built up one piece per line |
| Wren, afraid of being wrong | No way to be shown without a wrong answer; one chance at the challenge | "Show me how"; the challenge can be redone |
| Kit, asks why | "Elements are made of atoms" isn't true of N₂ or O₂; why g/mol matches amu wasn't said | Both explained |

My guess at the time it takes, from reading and answering speeds, not
measured: Kit and Jules about 20 minutes, Sol 30, Ari 45, Wren 60. The place
is kept, so it can be finished later.

**For Nic to decide:** when the challenge is redone, which score should count?
The report shows both the first and the latest.

## Checks

- Unit tests: 12 of 12 pass (`lib/labs/mole-conversions/test`). A perfect run
  for 200 different students scores 8 of 8, and every help message states the
  right answer.
- Typecheck and lint: no problems in this lab's files. The whole app's checks
  have **not** been run (a branch can't be pushed from here).
- Played in Chrome, with a wrong answer first on each practice card, at
  1280 by 800 and at phone size (390 by 844), in sections that together
  cover most of the lab, then once straight through to handing in: no errors.
- After the improvements, played again: every answer right, straight through;
  misses first; "Show me how" first (first three parts); and the whole
  challenge wrong, then redone. Laptop and phone sizes, no errors.
- Keyboard only with reduced motion (the first part, 1024 by 640), coming
  back after closing the page, and free play: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Open it and choose **Guided, with Salty**. Fill the first frame with
   aluminum. Is it clear what one mole is?
2. In part 2, do the arrows make water's molar mass clear?
3. In part 3, choose the wrong conversion factor on purpose. Does seeing the
   units not cancel help? Does the help make sense?
4. Weigh out 0.400 mol. Do the scoop sizes feel right, or fiddly?
5. In part 5, is it clear that step 1's answer starts step 2?
6. Finish the challenge and hand in. Is the report what you'd want a student
   to see?
7. Redo the challenge from the report. Should students be able to?
8. Try **Free play**, and swap the jars.
9. Is it the right length?
