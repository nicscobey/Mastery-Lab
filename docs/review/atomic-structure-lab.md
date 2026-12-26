# Review: the atomic structure lab, first version (Dec 25, 2026)

Branch `atomic-structure-lab`, from `main` (`05e7e987`). **No migration.**
Nothing in the app opens it, so nothing changes for anyone. The design is
`docs/labs/atomic-structure-lab.md`.

## Different from titration (needs Nic's OK)

1. **No gloved hands.** A clicked particle flies from its dish to the atom.
2. **No goggles step.** There is nothing to spill or splash.
3. **Buttons as well as objects:** − and + under the builder. Building
   sulfur by clicking a dish alone would take dozens of clicks, and there
   would be no way to take one out.
4. **One run, no trials.** The dots at the top left are the eight parts.
5. **Answers are on a card beside the atom**, not in the notebook, which
   fills itself in.

## Decisions

- Read "a lab" as a 3D lab like titration, not a lesson.
- Shells are drawn as rings, as in the class notes, with a button that
  shows a cloud instead.
- Isotopes and atomic mass were added on Nic's ask (Dec 25), from the day 2
  notes, as part 5. Radioactive decay and half-life are left out.
- Boron is the practice atomic mass, and lithium, copper or gallium the
  mystery one, so the problem set's bromine and neon aren't given away.
- Rounding is allowed: within 0.005 for a relative mass, 0.02 for an atomic mass.
- Mass is shown as "≈ 2 amu"; the mass number is the exact count.
- The seven mystery questions give one check each, then the answer is
  explained. Practice before them has no limit and costs nothing.
- After playing it as the five made-up students (Dec 25): one new problem
  after a miss or Show me how; nucleus, electron cloud and amu are explained
  before the first card asks about them; one harder puzzle (a hidden ion);
  the Why page; calculations typed into the boxes; the right answer is no
  longer always in the same place in the isotope question.
- Aluminum, chlorine and magnesium ions are shown with their full outer
  shell, and Salty says "more stable", not "wants".
- Shells after the third aren't covered: potassium and calcium's last
  electrons are drawn in a fourth ring in free play, as 2, 8, 8, 2.

## Checks

- Unit tests: 19 of 19 pass (`lib/labs/atomic-structure/test`): a perfect
  run for 200 different students scores 12 of 12, and every help message
  states the right number.
- Typecheck and lint: no problems in this lab's files. The whole app's
  checks have **not** been run (a branch can't be pushed from here).
- Played in Chrome start to hand in as the five made-up students, on their
  own screens (Chromebook, laptop, phone), with their typical mistakes. All
  finish and there are no errors. Mystery score, and estimated minutes from
  guessed reading speeds: Ari 10 of 12, 37; Jules 3 of 12, 19; Sol 12 of 12,
  32; Wren 11 of 12, 58; Kit 12 of 12, 14. Their choices were planned ahead,
  so the scores show how the lab reacts, not how much it teaches.
- Keyboard only (reduced motion) through the first three parts, coming back
  later, and free play: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Open it and choose **Guided, with Salty**. It should look like the
   titration room.
2. Add a proton, a neutron and an electron. Is it clear which display
   changed, and why?
3. Answer a question wrong in part 3 or later. Does the help make sense to a
   student, and is the second problem welcome?
4. In part 4, look at the notation card. Do the arrows show where each
   number comes from?
5. In part 5, look at chlorine's atomic mass. Is it clear where each number
   comes from? Then work out boron's.
6. In part 6, take away aluminum's three electrons. Can you see the outer
   shell go, and the charge change?
7. Finish and hand in. Is the report what you'd want a student to see?
8. Try **Free play**: build anything up to calcium.
9. Is it the right length?
