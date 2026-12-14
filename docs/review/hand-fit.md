# hand-fit: the hand-fit pass (queue batch B)

Queue batch B (`docs/queue.md`). It fixes the six fit gaps listed in
`docs/review/labs-0b.md` and tightens the measured hand-fit test to a real
limit for every tool. Branch `hand-fit`, from `date-proof-tests`. That
branch holds only docs (the density lab decisions and the queue), and its
base, `labs-0c`, is live. Not pushed, not deployed.

**What changes on screen:** how the hand holds the NaOH bottle, the
pipette, the stopcock and the goggles, a slightly closer grip on the
flask, and the path of the NaOH bottle on its way to the funnel. Nothing
else changes: the same actions, events, timings and scores.

## Migrations

None. **Can the database go first?** There's nothing to push.

## What's fixed

| Gap (labs-0b) | Was | Now | How |
|---|---|---|---|
| NaOH bottle grip | fingers 20.8 mm into the bottle | 0.3 mm at most; every finger touching | its own pose (`BOTTLE`), the fingers wrapping the far side and the thumb the near side, the palm a little off the glass |
| Pipette grip | 3.0 mm into the pipette | nothing inside; thumb, index and middle touching | its own pose (`PIPETTE_HOLD`) |
| Stopcock pinch | 5.6 mm into a rough box | 0.3 mm at most; thumb and index on the paddle | measured against the stopcock's real parts (barrel, plug, hub, paddle, nut) instead of two boxes, then refitted. Against the real shape the thumb had been 8.5 mm off the paddle. |
| Flask swirl grip | fingers 1.2 mm off the glass | every finger 0.3–0.4 mm off | the hand 0.8 mm closer, small finger changes |
| Goggles pick-up | little finger 11.9 mm into the bench | 0.3 mm at most | their own pose (`GOGGLES_HOLD`): the ring and little fingers straighter, the thumb a little more bent |
| NaOH fill | wrist 5.2 mm through the burette | clear | the bottle goes over in front of the burette (a waypoint at 1.5 s) instead of through it |

**The test** (`lib/labs/titration/test/hand-fit.test.ts`): every grip may
go at most 0.5 mm into its tool and must come within 0.5 mm of it. Every
action (goggles, indicator, NaOH, HCl) may go at most 0.5 mm into the
bench or its glassware, at every moment. No grip is "not fitted" any more.

## Decisions

1. **Fitted by measurement, not by eye.** Each grip was searched
   numerically: the wrist's place and the finger bends, kept close to the
   old pose, until nothing went in and the fingers touched. The numbers
   are in `hand-pose.ts` and each tool's `index.ts`. The screenshots in
   spec 30 are for judging the look.
2. **New poses instead of changing the shared one.** The bottle, the
   pipette and the goggles each had borrowed the flask's `GRIP`. Each now
   has its own, so fitting one doesn't move another.
3. **The stopcock's measured shape is now its real shape.** The old boxes
   were far bigger than the paddle (38 mm tall where the paddle is
   7.5 mm), so the 5.6 mm was mostly the box. The "every moment" check
   still uses the old, bigger boxes for the stopcock: that's stricter, so
   it's left as it was.
4. **The NaOH path gets one waypoint** in front of the burette. The
   timing of the action is unchanged (the commit mark stays at 2.8 s).

## Checks

- Typecheck, lint and build: clean.
- Unit: 384/384. The hand-fit test passes at 0.5 mm for all six grips
  and all four actions.
- DB: 311/311 (no database change).
- **Spec 30 (grip screenshots): 8/8 passed.** I looked at the pictures.
  The stopcock pinch and the flask grip look right. Spec 30's two
  close-up cameras point at the flask and burette, so they miss the
  bottle, pipette and goggles; I took extra pictures from the lab's own
  views:
  - NaOH bottle: the hand wraps it, carrying and pouring. Looks right.
  - Goggles: taken by the arm. Looks right.
  - **Pipette: the fingers look straight and open**, with the pipette
    behind the palm, not visibly gripped. It looked the same before this
    branch (I checked), except that the stem used to pass through the
    fingers and now it doesn't. The finger bends came over from the flask
    grip; making them close round the stem is a later refit. Worth a look
    in the hand test (step 3).
- **Full browser suite: not clean yet, and not because of this branch.**
  WebKit 15/15. Chromium 183 passed, 10 failed, 49 didn't run (they come
  after a failure in the same file). Rerunning the ten files at a lower
  load: 9 failed again, all on student or test pages, none on a lab page.
  Every failure was a page that couldn't load data in time ("Could not
  load your classes", timeouts). The database log shows "canceling
  statement due to statement timeout" for one query: the student's skill
  status (`student_skill_status`), with a permission check on every row.
  As a student it takes **3.2 s** on this local database (8 s is the
  limit). That's with months of test data piled up (83,000 answers) and
  this Mac's load at 20–37, so it tips over. This branch changes no page
  and no query, only lab files. Not run clean yet; to rerun when the Mac
  is quieter.

## Hand test

Only what tests can't judge: do the hands look natural?

1. Open the titration lab and put on the goggles. The hand takes them by
   the arm without its fingers sinking into the bench.
2. Fill the burette from the NaOH bottle. The fingers wrap round the
   bottle rather than through it, and on the way to the funnel the bottle
   swings in front of the burette, not through it.
3. Pipette the acid. The pipette should stay in the hand without passing
   through it. The fingers still look fairly open (see Checks): say if
   that bothers you.
4. Open the stopcock with `]`. The left thumb and index finger are on the
   paddle.
5. Swirl the flask. The fingers rest on the neck.
6. If any of these looks odd (a twisted thumb, a finger bent backward),
   say which: each grip can be refitted on its own.
