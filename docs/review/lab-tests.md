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

(filled in below)

## Checks

(filled in below)

## Can the database go first?

There's no database change.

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
