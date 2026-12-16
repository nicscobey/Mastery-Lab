# Review: lab-tests (queue L5, shared lab tests and smoother pours)

Branch `lab-tests`, from `density-shell` (L4, not live yet). Not pushed.
No database change.

## What changed

- **One browser test for every lab** (`e2e/39-every-lab.spec.ts`). It
  runs the same checks on titration and density, from the design doc's
  list:
  - the start card;
  - Salty;
  - look-around;
  - the radio;
  - the Menu and its Controls list;
  - Leave lab (it asks first);
  - one key acts (the goggles go on);
  - a wrong move gives its reason;
  - a close-up and Back to bench (B);
  - finishing asks first;
  - phone width (nothing off the edge, the Menu clear of Salty);
  - a student's attempt saved and back after a reload.

  It drives each lab the way a keyboard user would (Tab to a thing, read
  its label, Enter), so it needs none of the lab's test hooks. A new lab
  adds one entry (its title, a wrong move, a close-up) and must pass.
- **Pictures of each lab** (`e2e/40-lab-screens.spec.ts`): the start
  card, the bench and the notebook, from where the lab starts the camera,
  compared with saved pictures. A second test checks that every lab has
  titration's layout: the Menu, the save note and Salty in the same
  places.
- **A speed check for each lab** (`e2e/41-lab-speed.spec.ts`). It measures
  three things: the time from Enter the lab to Start being ready, the
  longest freeze in the first 8 seconds, and the frame rate. The numbers
  are below.
- **Pours no longer redraw the whole lab.** While the stopcock is open,
  the liquid changes up to 20 times a second. Before, each change redrew
  the whole titration page and every object on the bench. Now the amounts
  live in a small store outside React (`shell/live-store.ts`), and only
  the burette, the flask, the waste beaker, the drops and the reading box
  follow each drop. The page itself redraws each whole mL, when the level
  crosses 0.00, or when the burette runs dry. Salty still sees every drop,
  as before.
- **Density's balance clock** no longer redraws the lab every second when
  nothing on screen changes. It now redraws only when the balance display
  changes.
- **The goggles' blue edge** is one shared piece (it looks the same).
- **A bug the new pictures caught (already on `main`):** pressing **4** to
  go to titration's computer also typed "4" into the reading box, because
  the box takes the cursor while the key is still down. Fixed in both
  labs (titration's 1–4, density's 1–3), and the picture test now checks
  the box is empty.

## Decisions

1. **Salty sees every drop, as before.** His reactions (and the attempt
   log, which scoring reads) are worked out from the liquid as it is at
   each drop, not from the page's last redraw. Nothing about scoring
   changes.
2. **Saving reads the liquid at the moment it saves**, not from the last
   redraw, so a save never holds an older amount.
3. **The screen-reader description of the reading** updates each whole mL
   while the burette runs, and to the drop once the stopcock is closed. The
   test panel (`?dev=1`) still follows every drop.
4. **Picture tolerance:** the start card may differ in 1% of its pixels,
   the 3D room in 4%. The trees outside the window are never drawn quite
   the same twice; a missing room, a black screen or a moved panel is far
   more than that.
5. **Speed limits are loose on purpose:** Start ready within 60 seconds on
   the test server (it builds pages as they're first opened), no freeze
   over 1.5 seconds, and at least 30 frames a second. They catch a lab
   that got much slower, not small changes. A busy computer can fail
   them; then rerun when it's quiet.
6. **The shared test's wrong moves:** for titration, indicator into an
   empty flask; for density, a sample onto the balance before the
   goggles.

## Speed (this Mac, test server)

From the full run (`e2e/41-lab-speed.spec.ts`):

| Lab | Enter → Start ready | Longest freeze after Start | Frames a second |
| --- | --- | --- | --- |
| Titration | 8.1 s | 0.9 s | 44 |
| Density | 5.4 s | 0.2 s | 40 |

Both meet the 30 frames a second target here. The test server builds
pages as they're opened, so the real site loads faster. With the
computer busy (load 13–19, from other programs), two earlier tries
swung from 9 to 44 fps for the same lab, so read these as rough. One
real Chromebook test would still help set the targets.

## Checks

All on this branch, with `density-shell` (and so L1–L3 and `main`)
merged in.

- Typecheck, lint and the production build: clean.
- Unit tests: 424 pass, 0 fail.
- Database suite: 320 pass, 0 fail.
- Browser, Chromium, full suite (with the three new specs): 263 passed,
  2 failed, 1 didn't run (38 min), with the machine busy.
  - `40-lab-screens`, titration's notebook: its saved picture had been
    taken before the computer screen appeared, and the run showed the
    "4" bug above. Both are fixed and the pictures saved again; then 8 of
    8 pass, twice.
  - `23-school-calendar`: a timeout. Rerun once on its own: 10 of 10.
- After the key fix: the lab specs that use keys (e2e/34, 36, 38, 39),
  23 of 23 pass.
- `39-every-lab` passes for both labs, including a student's saved
  attempt and phone width.
- Browser, WebKit: 15 of 15 pass.

## Before the deploy (2026-12-16): density closed to students everywhere

`main` merged in (docs only), then checked as a student, on a production
build:

- **Labs page:** density isn't listed. **Typed addresses** (its page, the
  lab itself, and with `preview=1` or `dev=1` added): "This page could not
  be found". Both were already right.
- **Calling `start_lab_attempt` directly: this would have worked.** The
  density migration opened the lab in the database. It no longer does, so
  the database refuses to start a density attempt or add the lab to a
  unit. A teacher's Preview never calls the database and works as before.
- New tests: `supabase/tests/density-gate.test.mjs` (as a student), one in
  `e2e/36-density-lab.spec.ts`, and one in `registry.test.ts` that fails
  if the app and the database disagree about which labs are open.
- How to open density later: `docs/review/density-lab.md`, decision 1.

Checks rerun:

- Typecheck, lint and the production build: clean.
- Unit tests 425/425; database suite 323/323.
- Browser, Chromium, the lab specs (12, 13, 30, 33-41): 48 of 50, and the
  other two (the frame-rate checks, 41) passed on a rerun. They had failed
  twice while another program was using the whole graphics chip; with it
  idle, titration drew 52 and density 56 frames a second.
- Browser, WebKit: 15/15.

## Can the database go first?

Yes. The one migration is density's own, from `density-lab`
(`20261229120000`). The spot check is in `docs/review/density-lab.md`.

## Hand test

1. Titration, Guided: fill the burette and open the stopcock wide. Does
   the liquid run as smoothly as before (or better), with the level
   falling and the drops landing?
2. Near the endpoint, open it a crack: the pink flash and the color
   change come drop by drop, and Salty reacts as before.
3. Close the stopcock and read the burette: the reading box shows beside
   the meniscus, at the right height.
4. Density: put a sample on the balance and watch the display settle.
   It counts as before, then holds still.
