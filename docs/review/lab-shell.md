# Review: lab-shell (queue L2, shared lab shell)

Branch `lab-shell`, from `lab-fast-start` (L1, not live yet), so the two
go live together. Design: `docs/labs/unified-lab-ux.md`, "Making the labs
smoother", change 3. No migrations; nothing changes in the database.
Titration's chemistry, scoring, saved attempts and how they're read don't
change.

**Nothing should look or work differently.** This batch moves titration
onto one shared lab shell that density (L4) and every later lab will
mount. Students and teachers should see exactly the same titration lab.

## What changed

- **One folder for what every lab shares: `app/ui/labs/shell/`.**
  - `stage/stage.tsx` (`LabStage`): the 3D canvas, the room and its light,
    the camera, Salty, the hover label, the frame-rate meter, the "ready"
    check and the finishing effects. A lab brings only its equipment, its
    hands, where the camera goes, and where Salty can point.
  - `camera-rig.tsx`: the camera and look-around (drag, scroll, arrow
    keys), keeping the task's object out from behind Salty's bubble and
    the tracker. A lab gives each view's look-around limits as data.
  - `room/`, `salty/` (with `salty-on-stage.tsx`: Salty, his portrait and
    the in-view check), `radio/`, `hands/`, `hud/`, `guide/` (the guide
    store).
  - `start-card.tsx`, `lab-menu.tsx`, `lab-dialog.tsx` (dialogs, the
    Controls list, the "Your turn" nudge), `save-note.tsx` (the
    not-saving note and Leave lab's question).
  - Hooks: `use-full-screen.ts` (full screen, loading, Start, leaving),
    `use-lab-settings.ts` (graphics and radio, remembered between labs),
    `use-actions.ts` (one hand action at a time), `use-attempt.ts`
    (starting or resuming an attempt, saving as the student works and when
    the page is hidden or closed, handing in).
- **One Salty script engine for every lab.** `lib/labs/core/guide.ts` is
  titration's engine made general: each lab brings its own snapshot,
  things to point at and controls to highlight. Titration's
  `lib/labs/titration/guide.ts` now just names its own types. A test runs
  a made-up second lab's script on it (`lib/labs/core/test/guide.test.ts`).
- **One set of server actions for saved attempts.**
  `lib/labs/core/attempt-server.ts` starts, hands in and loads an attempt
  for any lab, with the same checks on what the page sends (valid ids,
  guided-only assignments, the tab that's saving) and the same signed
  scores. `lib/lab-attempt-actions.ts` is titration's three-line wrapper;
  density's near copy will use it in L4.
- **Titration's own folder, `app/ui/labs/titration/`:** its equipment
  layout, hands and hand actions, the computer and results table, the
  report, the test panel, and `titration-lab.tsx` (was `prototype.tsx`),
  now about 350 lines shorter (1,689 → 1,342). Shared equipment models are in
  `app/ui/labs/equipment/`.
- **Shared files moved:** the room's lighting and textures to
  `public/labs/room/`, the hands to `public/labs/hands/`, the credits to
  `public/labs/CREDITS.md`, and the room's source pictures to
  `scripts/labs/source/room/`.

## Decisions

1. **Each lab keeps its own hands component for now.** The hand poses and
   fitting (`shell/hands/`) are shared; the component that animates them
   is titration's, because its motions are titration's (the stopcock, the
   swirl, the dropper). L4 gives density fitted hands for its own
   equipment and moves what both use into the shell.
2. **Hands draw after the camera moves each frame.** The stage has a slot
   for this (`afterCamera`), so the hands never lag a frame behind the
   view, as before.
3. **Salty's targets are named by each lab.** Salty takes any lab's names
   for what he can point at; "student" is always the camera.
4. **Three lines carry a lint exception.** After the start card moved into
   the shell, the React lint started checking the whole titration page and
   flagged a random number, a clock reading and a timestamp in click
   handlers as if they ran while drawing. They don't, so each has a
   one-line exception saying so. The React Compiler isn't used in builds.
5. **The keyboard, Controls list and bottom controls stay in titration.**
   L3 replaces the bottom controls and the click rules for every lab, so
   they move into the shell then, not twice.

## Checks

All on this branch, with `lab-fast-start` (and so `main`) merged in.

- Typecheck, lint and the production build: clean.
- Unit tests: 387 pass, 0 fail.
- Database suite: 311 pass, 0 fail.
- Browser, Chromium, full suite: 242 passed, 1 failed, 1 didn't run
  (19 min). The failure was `31-practice-page` test 4 (test 5 waits on
  it): in a full run, earlier specs change the test class's schedule,
  and "Due in 2 classes" lands after winter break. Rerun once on its own:
  10 of 10 pass, here and on `skill-status-speed` (which has `main`'s
  practice page). It doesn't touch the labs.
- Browser, WebKit: 15 of 15 pass.
- **Titration looks the same.** The free-play bench was photographed on
  `lab-fast-start` and on this branch, twice each, from production builds.
  Two pictures from the same build differ by 2.7–3.2 (out of 255) on
  average, from the trees outside the window. Pictures from the two
  branches differ by 2.0–3.0, which is within that noise. By eye they're
  the same.

## Can the database go first?

There's no database change.

## Hand test

Open titration from a class's Labs page as a student (or a teacher's
Preview). Everything should look and work exactly as it does on the live
site today.

1. The start card: same title, briefing, buttons and "Back to the lab
   page" link.
2. Click **Guided, with Salty**. The lab opens in full screen; the loading
   card, then **Start**. Salty waves from the left and talks; the room,
   bench and lighting look as before.
3. Drag to look around and scroll to step in and out. Open **Menu**:
   change Graphics to Low and back to Auto, and change the Radio. Both
   behave as before.
4. Do the first few steps (goggles, fill the burette, read it). The hands
   move smoothly with the camera, with no jitter as the view changes.
5. **Menu → Leave lab**: the question says your progress is saved. Leave,
   then open the lab again: you're back where you left off, with "Welcome
   back" from Salty.
