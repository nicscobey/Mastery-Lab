# Lab arms from the student's own point of view (branch `first-person-arms`)

Nic, 2026-12-25: the left arm always comes from the lower left corner and the
right arm from the lower right; the fade-out can stay.

- **What changed:** the shared arms (`app/ui/labs/shell/hands/`), so both labs
  that show arms, titration and density, follow the rule in every view and
  hand action. Before, the arm hung from above when adding indicator or
  pouring, came from the left when emptying the cylinder, and came from the
  left edge at the stopcock.
- **How:** `reach.ts` turns the hand round what it holds (round tools fit from
  any side) and bends the wrist the rest of the way. One long sleeve replaces
  the forearm and upper arm.
- **Also:** the resting hands stay in the corners on wide and phone screens;
  the sleeve hides when its hand is out of the picture, so it never crosses
  the burette's scale in the close-up; the camera for filling the burette
  stands a step further back; the NaOH bottle goes round in front of the
  burette on the way back too.
- **Not changed:** steps, scoring, saved work, the database.
- **Checked:** unit tests for every lab, type check, lint, and pictures of
  every hand action (software-drawn Chrome, laptop, wide and phone shapes).
- **Not checked:** Safari, a real graphics card, the browser tests
  (`e2e/30-lab-grips`, `e2e/36-density-lab` need the Mac).
- **Labs with no arms:** the other eight don't show arms. If one gets them, it
  uses these.

## Second round (2026-12-26, branch `arms-touch-ups`)

Playing titration and density on the Mac showed five things that looked wrong:

- **Goggles:** the hand dissolves as the goggles come up to the eyes, instead
  of filling the screen with an open wrist. The forearm is closed at its end.
- **Fingers:** new fitted poses close the fingers round the pipette, the metal
  samples and the graduated cylinder (`PIPETTE_HOLD`, `ROD_HOLD`,
  `CYLINDER_HOLD`).
- **Indicator:** a new dropper grip comes in from the right with the hand
  above the bulb, so the glass shows below it; two closer camera shots; and
  the two drops are now drawn, falling and landing (`indicator-drops.tsx`).
- **Wrist:** at most about 28 degrees while pouring into and emptying the
  cylinder, and 42 while filling the burette. The bend is shared between two
  places on the arm.
- **Sleeve:** it runs all the way to its corner and fades little by little.

**Still so-so:** while the NaOH is poured, the hand and arm cover most of the
bottle; picking up the goggles bends the wrist about 70 degrees; on a phone
held upright, the pipette is mostly out of the picture.

**Checked:** 369 lab unit tests, type check, lint, and pictures of every hand
action (software-drawn Chrome; laptop, wide and phone shapes; Low, a few on
High). **Not checked:** Safari, a real graphics card, `e2e/30-lab-grips`,
`e2e/36-density-lab`; their pictures will differ and need a look.
