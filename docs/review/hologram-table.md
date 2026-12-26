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

## Shared files changed

- `shell/stage/stage.tsx`: an optional `place` (room, light, background).
  Labs that don't pass it are drawn as before.
- `shell/camera-rig.tsx`: looking around waits while something is held.
- `shell/pick.tsx`: a hover label no longer blocks a press on what's under it.

## Checks

- Unit tests: 19 of 19 pass. Typecheck and lint: no problems in the labs.
- Played in Chrome start to finish with a mouse (11 of 12, one wrong on
  purpose), the first three parts with only a keyboard, coming back later,
  free play, dragging in and out with a mouse, and dragging in with a finger
  at phone size. No errors.
- **Not checked:** Safari, a real phone or iPad, speed on a real graphics
  card, students, a screen reader, the other labs after the shared changes,
  the app's full tests.
