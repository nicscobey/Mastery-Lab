# labs-0b: equipment, grips, verbs and controls (labs phase 0b)

Queue batch 3 (`docs/queue.md`); `docs/labs/lab-framework.md` §6 (0b),
§8, §9, §9a. Branch `labs-0b`, from `labs-0a` (not live yet), because it
builds on 0a's model. Not pushed, not deployed.

**Almost no behavior change.** The lab works the same, logs the same
events and scores the same. One small visual change: see Decision 3.

## Migrations

None. **Can the database go first?** There's nothing to push.

## What's built

- **Shared verbs** (`lib/labs/core/verbs.ts`). These are the bench rules
  any lab can reuse, each returning why it's refused:
  - `pour` (container full first, then outlet open);
  - `squeezeDropper` (no sample, already added);
  - `deliver` and `fillToMark` for the pipette;
  - `putOnGoggles`.

  Titration's model now uses them, with the same refusal order and the
  same events.
- **Shared controls** (`lib/labs/core/controls.ts`). A control is a
  setting the student holds and moves (the stopcock, swirling), with its
  range and key steps. The `]` and `[` keys step the stopcock through it.
- **The equipment library** (`app/ui/labs/3d/equipment/`): one folder per
  tool (goggles, dropper, reagent bottle, pipette, flask, burette). Each
  folder has:
  - the 3D model, the same one drawn at rest on the bench and in the hand;
  - its grips;
  - a short README.

  `types.ts` is the contract every tool follows, and `index.ts` lists them
  all. The models moved here from `room.tsx`, `bench-props.tsx`,
  `setup-props.tsx`, `flask.tsx` and `burette.tsx`, unchanged except as in
  Decision 3.
- **Grips** (`app/ui/labs/3d/hands/grips.ts`): each tool declares how the
  hand holds it (pinch or power grip, where the fingers go, the tool's
  turn in the hand). The hand animations read the grips from there,
  instead of the numbers spread through `hand-actions.ts` and
  `hands.tsx`. The dropper fix from `dropper-grip` moved in (`hands/fit.ts`).
- **The measured hand-fit test** (`lib/labs/titration/test/hand-fit.test.ts`):
  - For every tool and grip, how far the fingers go into the tool, and
    whether they touch it.
  - For every moment of each hand action, how far the hand goes into
    the bench or its glassware.
  - `equipment.test.ts` checks that every tool has a model, grips and a
    README.
- **Browser:** spec 30 is now `e2e/30-lab-grips.spec.ts`. It adds a
  screenshot of every carried tool in the hand, and a stopcock + swirl
  test.

## Decisions

1. **The hand-fit test pins today's fit.** Where a grip isn't tight yet,
   its limit is today's measured value, so the test catches anything that
   gets worse. Fixing the fit changes how the hands look, so it's left
   for a fitting pass (see "Known fit gaps"). Grips marked "unfitted" in
   the test are the ones still to fit.
2. **Grips are data on the tool,** not code in the animation, so a new
   lab's tool brings its own grips (§9).
3. **One dropper model.** The dropper in the indicator bottle and the
   dropper in the hand are now the same model. Visible differences:
   - the dropper's glass tube now shows faintly inside the amber bottle;
   - its shadow is slightly different.
4. **No new events for the controls.** Logging the stopcock as
   "set to 0.3 for 4 s" (§9a) would change what attempt logs hold, which
   is "ask first". Controls work the same way they did, and log what they
   logged before.
5. **The titration-lab rule** (ask before touching files outside the lab
   folders): every change is in `app/ui/labs/`, `lib/labs/`, `e2e/` and
   `docs/`.

## Known fit gaps (for a fitting pass)

Measured by the new test. Today's lab looks like this, and the test holds
each gap where it is now:

| Where | Gap |
|---|---|
| Reagent bottle, power grip | fingers 20.8 mm into the bottle |
| Stopcock pinch | 5.6 mm into the stopcock's box outline (the box is rougher than its shape) |
| Pipette, power grip | 3.0 mm into the pipette |
| Flask, swirl grip | fingers 1.2 mm off the glass at the closest |
| Goggles pick-up | little finger 11.9 mm into the bench at 0.75 s |
| NaOH fill | wrist 5.2 mm into the glassware at 1.55 s |

## Checks

- Typecheck and lint: clean. Build: OK.
- Unit: 375/375 (the hand-fit, equipment, verbs and controls tests
  included).
- DB suite: 311/311 (run on `labs-0a`; this branch has no database
  change).
- Browser: the lab specs 30 (grips, with the new screenshots) and 33
  passed on this branch. Specs 12 and 13 failed, then failed again on a
  rerun, in different tests each time: the dev server couldn't read the
  database ("Could not load your classes") while other programs kept this
  Mac's load at 45–80. Neither spec touches anything this branch
  changed. The full browser suite was run on `labs-0c`, which holds all
  of this branch (see `docs/review/labs-0c.md`).

## Hand test

Only what tests can't judge.

1. Open the titration lab (**Free play** is quickest) and look at the
   indicator bottle. The dropper sits in it as before; its tube may show
   faintly through the amber glass. Does it look right?
2. Click the goggles. The hand picks them up and puts them on, as
   before.
3. Fill the burette from the NaOH bottle. The bottle sits in the hand as
   before (the fingers sink into it a little, as today).
4. Pipette the acid into the flask, then add the indicator. The dropper
   stays in the fingers the whole way.
5. Press `]` a few times, then `[`. The stopcock opens a step at a time,
   then closes a step.
6. Swirl the flask. The hand holds the neck as before.
