# Review: the hologram table, tried in the atomic structure lab (Dec 25, 2026)

**Live since Dec 26, 2026** (`059cd535`).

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

## Metals and redox (Dec 26)

- The activity series and redox labs are at the table. Their chemistry, steps,
  questions and scoring are unchanged; Salty's lines that named the window now
  name the table.
- The magnified metal was flat. It's now a block of atoms with ions round it in
  all three directions, so it can be looked at from any side.
- Students drag a strip (or a beaker) into the light, or click it, or use the
  buttons. Electrons still cross by themselves.
- The room's computer and radio aren't in these two labs any more; results are
  in the notebook, and music is still in the Menu.
- Checked: 355 lab unit tests; both labs played to the report by script as four
  made-up students with no page errors; mouse and finger drags; parts of each
  lab by keyboard only; atomic structure again after the shared camera change.
- Not checked: Safari, a real phone or iPad, real graphics speed, students, a
  screen reader, the app's full tests.

## Ionic equations, gas laws and balancing (Dec 26)

- All three are at the table. Chemistry, steps, questions and scoring are
  unchanged; lines that named the window now name the light or the table.
- Ionic: bottles, a spot plate, a crystal and water on the pads; the ions
  drift in a round tank.
- Gas: an upright cylinder whose piston is its lid (it was on its side), a
  balloon on a bottle, and a can that crumples, all round.
- Balancing: a model of each particle is dragged into the light to add one, or
  dragged out to take one away. The two-pan scale still runs the reaction.
- Checked: 355 lab unit tests; each lab played to the report by script, at
  laptop and phone size, and as made-up students (ionic 3, gas 5, balancing 3);
  mouse drags in all three, a finger drag in gas laws; parts of each by
  keyboard only. No page errors.
- Not checked: Safari, a real phone or iPad, real graphics speed, students, a
  screen reader, the app's full tests.

## Molecules (Dec 26)

- The flat window is gone. Shapes, bonds, single molecules and pairs float over
  the table and turn with it. Chemistry, steps, questions and scoring are
  unchanged; Salty's lines about the viewer and the dishes now say the table and
  the pads.
- Atoms and lone pairs are dragged in, and can be dragged out again. The two
  charged plates stand beside the light and don't turn with the table, so + is
  always on the left. A polar molecule swings back once it's let go; a nonpolar
  one stays exactly where it was left.
- The room's computer and radio aren't in this lab any more, as at the other
  tables.
- Checked: played to the report by script four ways (wrong first, "Show me
  how", first answer every time, and at phone size); mouse drags in and out, on
  a bond and on the table with the field on; two stretches by keyboard only.
  355 lab unit tests. Gas laws played again, since they share pieces. No page
  errors.
- Not checked: finger drags in this lab, Safari, a real phone or iPad, real
  graphics speed, students, a screen reader, the app's full tests.

## Mole conversions (Dec 26)

- The jars and the real balance stand on the table. Drag from a jar to the
  balance, or click the jar, or use + and −.
- The flat counter is gone. Each mole is a box in the light, and the particles
  rise into it from what's on the balance: atoms, molecules or formula units,
  drawn as such. The box turns gold when it's exactly full.
- The questions, amounts and scoring didn't change. The computer page is gone;
  the notebook has the same table.
- Checked in Chrome: whole runs at laptop and phone size, with mistakes, with
  "Show me how", and with the challenge failed and redone; the first two parts
  and moles to mass by keyboard; dragging a scoop, and turning the table.
- **Not checked:** dragging with a finger, Safari, a real phone or iPad, speed
  on a real computer, real students, a screen reader.

## Joined with the faster labs and the new arms (Dec 26)

- Branch `labs-joined`: `claude/project-thread-l0fwt2` (42ca01c9), then
  `first-person-arms`, then `hologram-guided`. No migration.
- The moved labs use the shared `RoundedBox`. The hologram table's room is a
  few flat surfaces of its own, so it doesn't use `StaticGroup`.
- `shell/hologram/layout.ts` is now `places.ts`: Next.js took the name for a
  page layout, which failed the typecheck.
- Pieces drawn a frame on Low (the limit in `e2e/41` is 500): atomic
  structure 71, metals 70, redox 70, molecules 76, ionic equations 80, gas
  laws 84, balancing 104, mole conversions 113. Stoichiometry, on its bench, 275.
- Checked in the cloud: typecheck, lint, 1,309 unit tests, the production
  build; whole guided runs of all eight labs in Chrome; the checks of
  `e2e/39-first-version-labs`, on the demo page; dragging with a finger in
  metals and atomic structure; pictures of titration's and density's arms.
- **Not run:** the app's own browser tests (they need a local Supabase, which
  the cloud couldn't download) and the database suite. GitHub runs both on a
  push, except the 3D lab specs, which need the Mac.

## After the MacBook Pro run (Dec 26)

- GitHub: 965 browser tests passed, 0 failed. Mac-only: 105 passed, 0 failed.
  All eight hologram labs open and work in Safari's engine, and run at 60
  frames a second on Low in Chrome.
- **Fixed since that run:** on Medium and High the glow was about a third
  dimmer than on Low, in every browser, because the finishing effects add
  light up differently. The hologram table no longer uses them, so every
  setting now looks the same.
- **Fixed since that run:** a drag that started near the middle of the table
  barely turned it. It now turns as the hologram does.
- Those two fixes are checked in the cloud's Chrome only.
