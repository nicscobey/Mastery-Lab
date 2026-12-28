# The unlabeled jar: the first investigation lab (Dec 28, 2026)

**Not live.** Branch `investigation-lab`, on `claude/library-test-drafts`.
One migration, `20271214170000` (December 14, 2027, 5 PM). How it works:
`docs/labs/investigation-lab.md`.

## How it differs from the other labs
Nic saw and liked these in the demo (Dec 27); they're on purpose.
- **A notebook stays beside the bench**, because the student is always choosing
  what to do next from what they've found so far.
- **No Salty, no goggles step, no radio, no free play.** The notebook does the guiding.
- **It works on a phone**, and on a computer that can't draw 3D.
- **The student picks the tests and the order.** A wrong tool is refused, with the reason.
- **No score until the teacher reads the proof** (2 of the 10 points).

## What's new for a teacher
- The lab is in the library and the lab list, and can be assigned and graded.
- **Needs grading** lists proofs to read, with a **Read** button. "Save and read the next one"
  goes through them all, oldest first.
- Grades says "To grade" until the proof is read, then shows the score.

## Hand test
As the teacher, then as the test student in another browser.
1. Library: type `white powder`. Open **The unlabeled jar**, press Preview, and do one test.
2. Add it to a class and assign it to one period, graded on the score.
3. As the student: open it from My work, answer the two starting questions, and do **Add hydrochloric acid** on the bench.
4. Close the tab partway through the next test. Open it again from My work: you're where you left off.
5. Finish it: weigh the gas, rule out all but one, write the proof, hand it in. It says your teacher reads it next, with no score.
6. As the teacher: Needs grading shows it. Press **Read**, give 1.5 points and a note, and save.
7. Grades shows the score. Change your mind: open the proof again, give 2, save. Grades follows.
8. As the student: the points and your note are on the report. Start it again: it's a different powder.
9. On your phone: open it and do one test with the notebook's buttons.

## To fix in the graphics (Nic, Dec 27: after the build)
Seen in pictures drawn without a graphics card, at the Low setting:
1. **Stirring and dipping the wires:** the arm comes in from above, bent, and the sleeve covers the beaker.
2. **The fading sleeve** shows bottles through it, like a ghost.
3. **The bubbles** look like solid white beads.
4. **The flame** is a flat, sharp-edged shape, and its glow lands on the bench away from the burner.
5. **The bulb's glow** is too big and too yellow, and tints the box and the wall.
6. **The bench is crowded:** the HCl and Na₂CO₃ bottles stand in front of the wires, and the bottle hides part of the wall outlet, so it looks like a letter.
7. **From the start, the whole bench** has as much cupboard as bench in it, above and below.

## Checked
- Database: every test, with 11 new ones (who can read, points, two teachers at once, redo, late work, co-teachers).
- Unit tests, types and lint. `lib/test/safe-fetch.test.ts` has one failure in the cloud, with or without this branch.
- Browser, in the cloud: `89-investigation-lab` (steps 2 to 8 above, one student at phone width),
  `39-investigation-bench` (a test done by clicking the 3D bench), `12`, `13` and `97-library`.

## Not checked
Safari, a real phone, a real graphics card (speed and looks), the other 3D labs' browser tests
(they need the Mac), and students.

## Before it's live
- Full checks on GitHub and the Mac.
- `claude/live-site-fixes-10` changes how the other labs say that work isn't saved. Whichever goes
  second needs this lab's notebook to do the same.
- The many-schools change needs to cover `lab_readings` and `jar_secrets`.
- Migration first, then the app.
