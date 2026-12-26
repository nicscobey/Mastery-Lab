# Review: the molecule lab, first version (Dec 25, 2026)

Branch `molecule-lab`, from `main` (`05e7e987`). **No migration.** Nothing
in the app opens it, so nothing changes for anyone. The design is
`docs/labs/molecule-lab.md`.

## Different from titration (needs Nic's OK)

1. **No gloves and no goggles step.** There is nothing to spill.
2. **Buttons as well as objects**, for everything on the bench.
3. **Dragging the model turns it**, instead of looking around the room.
   Dragging anywhere else still looks around.
4. **Answers are on a card beside the viewer**, not in the notebook, which
   fills itself in.
5. **One run, no trials.** The dots at the top left are the seven parts.

## Decisions

- One lab for all four topics, as asked. About 2,500 words of reading:
  my guess is 30 to 50 minutes. Salty points out a good place for a break
  after part 3, and the place is saved at every step.
- "Electron domains", as in the notes; the wet lab says "electron groups".
- It overlaps the wet lab with model kits: CO₂, H₂O, CH₄, CH₃Cl and NH₃
  are all worked out here. Use it after that lab, or swap the molecules.
- Mystery molecules avoid the problem set's.
- The electric field makes a polar molecule turn all the way. Real ones
  lean only a little, and Salty says they keep tumbling.
- "Boiling" is shown as one pair coming apart at the boiling point.
- London dispersion is taught as the weakest force for molecules of about
  the same size. Salty says part of the gap between CH₄ and CH₃Cl is size,
  then uses water and methane (18 and 16) as the fair test.
- The class key says London forces are strongest in nonpolar molecules.
  The lab says they're the *only* force between nonpolar molecules.

## Played as the five made-up students (Dec 25)

| Student | What got in the way | Now |
| --- | --- | --- |
| Ari, has gaps | Lines and dots in a Lewis structure never explained; "covalent" names came late | Explained on the card and by Salty; each bond type is named as it's seen |
| Jules, rushes | The first choice was often right, and a wrong try cost nothing | Right answers moved; a miss brings one new problem |
| Sol, learning English | Sayings ("tug-of-war", "doesn't care"); a card titled only with three temperatures | Plain wording; bars that show which pair came apart when |
| Wren, afraid of being wrong | No way to see how without a wrong answer; the mystery intro sounded like a test | Show me how; Salty says each one gets explained |
| Kit, asks why | CH₄ against CH₃Cl isn't a fair comparison; the opening question (why water is a liquid) was never answered | The fair test; a card that follows water from Lewis structure to liquid, then asks for methane |

Then played again as each of them, to the end or through the parts
that had changed: nothing important left. Made-up students find dead ends;
they can't show that it teaches.

## Checks

- Unit tests: 18 of 18 pass (`lib/labs/molecules/test`).
- Typecheck and lint: no problems in this lab's files. The whole app's
  test suite has **not** been run (a branch can't be pushed from here).
- Played in Chrome start to hand in at 1280 by 800, with a wrong answer
  first on every practice card: no errors. Every part also at phone size
  (390 by 780), and part of it at 900 by 600.
- Keyboard only, with reduced motion: parts 1 and 2, and the arrows and
  field steps. Coming back later and free play: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Choose **Guided, with Salty** and build the first three shapes. Is it
   clear why the atoms spread out?
2. Drag the model. Does it turn the way you'd expect?
3. On the H–Cl card, do the arrows show where each number goes?
4. Draw CO₂'s arrows and turn on the field; then water's. Is it clear why
   one turns and the other doesn't?
5. Warm the three pairs. Does the order of the forces come across?
6. Answer a card wrong. Does the help make sense to a student?
7. Hand in. Is the report what you'd want a student to see?
8. Try **Free play**.
9. Is it the right length for one sitting?
