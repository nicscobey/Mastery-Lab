# Review: the hologram table, tried in the atomic structure lab (Dec 25, 2026)

Branch `hologram-table`, from `93ff920d`. **No migration.** The design is
`docs/labs/hologram-table.md`. The questions, answers and scoring are the
same; only the place, the way atoms are handled and a few of Salty's lines
changed.

## Needs Nic's OK

1. The whole lab is in a dark room at the table, not at the titration bench.
2. The room's computer and radio are gone from the scene. Results are in the
   notebook, and the radio is in the Menu.
3. Particles are dragged into the light and out of it. Clicking a pad and the
   − and + buttons still work.
4. Still no gloves and no goggles step.

## Second version (Dec 25, 11:15 PM), from Nic's notes

- The table is round and turns by hand. The pads float over it and stay in
  front, so they never end up behind the atom.
- Salty stands round to the left, facing the middle, with both paws on the
  rail.
- Everything but the atom itself is shared (`shell/hologram/`).
- The lab no longer assumes any chemistry. New: what an element, a charge,
  the three particles and the ≈ sign are; how to read a box on the periodic
  table, with two boxes to find; a Table page in the notebook; why 3+ and +3
  mean the same.
- Fixed: the atomic mass card had dark words on the dark card.

## Shared files changed

- `shell/stage/stage.tsx`: an optional `place` (room, light, background).
  Labs that don't pass it are drawn as before.
- `shell/camera-rig.tsx`: looking around waits while something is held.
- `shell/salty/`: an optional `stand` (where he stands and how he is turned).
  Without it he is where he was.
- `shell/pick.tsx`: a hover label no longer blocks a press on what's under it.

## Checks

- Unit tests: all 343 of the labs' pass, 20 of them this lab's. Typecheck and
  lint: no problems in the labs.
- Played in Chrome start to hand in as two made-up students. One has never
  seen any of it and makes a beginner's mistake at each new idea: 10 of 12,
  about 59 minutes. One rushes: 3 of 12, about 22. The minutes are guesses
  from reading speeds, and the mistakes were planned ahead.
- By mouse: dragging in and out, and turning the table. By finger at phone
  size: dragging in. By keyboard only: the first three parts' start, with the
  periodic table. Coming back later, and free play. No errors.
- **Not checked:** Safari, a real phone or iPad, speed on a real graphics
  card, students, a screen reader, the other labs after the shared changes,
  the app's full tests.
