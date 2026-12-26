# Lab arms from the student's own point of view (branch `first-person-arms`)

**Live since Dec 26, 2026** (`059cd535`).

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

## Third round (2026-12-26, after the Mac play-through)

- **Sleeve:** the arm's line now runs through the lower corner itself from
  wherever the hand is (`cornerFor`), in every shot of both labs. Before, a hand
  high on the right had its sleeve leave by the side. The dropper and pipette
  shots stand a little differently so the hand has room.
- **Drops landing:** a small splash and two blue rings that spread to the glass,
  with the flask clear of Salty's bubble and the Stopcock bar.
- **Bottom of the screen (`bottom-dock.tsx`, every lab):** the controls sit in
  the middle when there's room, move over when Salty's bubble needs it, and go
  above it when there's none. They can't cover "Click to continue".
- **Checked:** all lab unit tests, types, lint, pictures of both shots, and
  the real bubble and controls measured at eight screen sizes (390 to 1920
  wide) in Chrome. **Not checked:** Safari and the browser tests.

## Fourth round (2026-12-26): arms in every lab

Nic asked for arms in the labs that had none.

- **Titration:** the NaOH bottle stays in sight beside the hand as it pours.
- **Stoichiometry:** the right hand picks up the goggles, dish, scoop, tongs and
  acid bottle. The balance and the powder wait until the hand gets there.
- **Hologram labs (all eight):** one shared pair of hands
  (`shell/hologram/hologram-hands.tsx`). In mole conversions the hand also
  scoops and puts the goggles on, by a click too. Clicking a pad in the other
  labs, and turning the table, don't move the hand.
- **"Preview: nothing is saved."** is just "Preview" on a phone, clear of the
  Notebook button. A screen reader still gets all of it.

**Speed:** in Chrome drawing without a graphics card (Low, 1280 x 800),
stoichiometry is no slower. In the hologram labs the hands first made a picture
take 10 to 13% longer, nearly all of it for the light on each pixel of the
gloves and sleeve. There it's now worked out at the corners of the shapes
instead (`shell/hands/dim-light.ts`), and looks the same: about 4% longer, at
rest (atomic structure, 128 ms without hands, 134 with) and while holding
something (metals, 145 and 151). **To measure on a real graphics card before release.**

**Checked:** 389 lab unit tests, types, lint, pictures in all the labs on a
laptop shape and some on a phone shape. **Not checked:** Safari, a real
graphics card, the browser tests; pictures of the labs will differ on purpose.

## Fifth round (2026-12-26): short arms

Nic found the arm "awkwardly long" at the hologram table, and asked for a simple
gradient that fades it out from the wrist. That replaces the long sleeve of the
second and third rounds, in every lab. The arm still points to its own corner.

- The fade is measured across the picture, so the arm is as short on a phone,
  where it comes toward the student, as on a laptop.
- What's behind the fading sleeve (the light, glass, water) shows through it.
- **Checked:** every hand action in titration, density and stoichiometry on a
  laptop shape, titration and density on a phone shape, five hologram labs, and
  389 lab unit tests. **Not checked:** as in the fourth round.
