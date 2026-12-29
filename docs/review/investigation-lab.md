# The unlabeled jar: the first investigation lab (Dec 28, 2026)

**Live since Dec 28, `6a6083b8`.** Branch `investigation-lab`, on `claude/library-test-drafts`.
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

## Graphics
Fixed after the first build, from pictures drawn without a graphics card at the Low setting:
- **Stirring:** the rod leans on the rim toward the right hand, so the arm stays off the beaker. The wires
  rest on the rim by their bar, and the hand lets go.
- **Bubbles** are clear with a bright rim, and **the flame** has soft edges (`soft.ts`). The bulb's glow is smaller.
- **HCl and Na₂CO₃** stand at the back, out of the way of the arm and the wires.
- **Sodium's flame** stayed pale orange at High on a real graphics card (the bright wall showed through). It's nearly solid yellow now, at Low and High; without sodium it stays blue.
- **The first view** looks down more, so there's more bench and less cupboard.

Still so-so: the sleeve is see-through where it fades (shared by every lab, as Nic asked); on a wide
screen the cupboards under the bench still show in the first view.
Waiting for Nic's own list.

## When work isn't saved
As in the other labs (live-site-fixes-10, merged in here): the notebook says so, "Leave the lab" tells
the truth, a student who's been signed out signs in on the same page, and "Start a new attempt instead" asks
first. On a phone the note has a line of its own under the buttons.

## After the first retest
- A redo waiting to be read took the read score out of Grades and My work. It keeps counting now.
- Two teachers, or two tabs, with one proof: the second is told someone read it already, not "busy".
- A teacher who's been signed out is told so when a reading can't save; the note stays on the page.
- A student can find the powder's name with the browser's developer tools (docs/labs/investigation-lab.md §3). Left as it is.

## Checked
- Database: every test, 13 of them this lab's. One checks that co-teachers, helpers and past classes still see
  every lab's scores in Grades: an earlier version of part 6 rebuilt that view from old text and hid them.
- Unit tests, types and lint. `lib/test/safe-fetch.test.ts` has one failure in the cloud, with or without this branch.
- Browser, in the cloud: `89-investigation-lab` (steps 2 to 8 above, one student at phone width, no connection,
  signed out before and during the lab, two tabs), `39-investigation-bench` (a test done by clicking the 3D bench), `12`, `13` and `97-library`.

## Not checked
Safari, a real phone, a real graphics card (speed and looks), the other 3D labs' browser tests
(they need the Mac), and students.

## Before it's live
- Full checks on GitHub and the Mac.
- `claude/live-site-fixes-10` (b1f84e30) is merged in here.
- The many-schools change needs to cover `lab_readings` and `jar_secrets`, and keep what part 6 of this
  migration changes in the views `lab_gradebook_cells` and `my_lab_assignments`: change them where they stand, never from old text.
- Migration first, then the app.
