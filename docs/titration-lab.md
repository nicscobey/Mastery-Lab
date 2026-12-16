# Titration Lab: decisions

Status: **milestones 1 (chemistry engine) and 2 (static bench) done; scoring built**. Branch: `titration-lab`.
Decided 2026-12-01.

## Goal

- An immersive, Labster-style virtual acid-base titration lab for honors
  chemistry students, built inside STEMwise.
- **Guided mode first, then free play.**
- **Salty**, a lab assistant character (the school's wolf mascot), guides
  students with **scripted dialogue**.

## Chemistry

| Item | Value |
|---|---|
| Analyte | Unknown HCl, **randomized per attempt, about 0.080 to 0.120 M** |
| Sample | **25.00 mL**, pipetted into the flask |
| Titrant | **0.100 M NaOH** |
| Burette | **50.00 mL**, read to **0.05 mL** |
| Indicators | **Phenolphthalein** (guided and free play). **Bromothymol blue** and **methyl orange** in free play only. Guided: Salty tells the student to add phenolphthalein. Free play: three indicator dropper bottles on the bench to pick from. |
| pH | **Not shown** to students (a real indicator titration doesn't show it). A pH meter may come later as a free-play option. The `?dev=1` test panel shows it for testing only. |
| Gloves | **Always on** (correct lab safety); no switch. |
| Level | Honors chemistry |

## Grading-ready attempt records

Every attempt produces **one attempt record** with:

- a **header** (who, which lab, mode, start time, the randomized unknown);
- a **timestamped event log** of what the student did;
- the **recorded data** (for example, burette readings);
- the student's **answers**;
- a **score**, computed by a **separate scoring module**.

**v1 did not save to the database.** Saving and resuming attempts, with the
unknown and the score kept on the server, is built (see
`docs/lab-attempts-design.md`; the migration still needs approval before
it's applied). Canvas grade passback comes later.

## Scoring rubric (2.0.0, live 2026-12-09)

Rubric **2.0.0** (`SCORING_VERSION` in `lib/labs/titration/scoring.ts`,
tests in `test/scoring.test.ts`; decided 2026-12-09, design in
`docs/lab-mvp-plan.md`, items 6 and 7) replaced 1.0.0 (decided
2026-12-05): Technique 30, Results 15 with looser limits, and up to 3
checks per calculation. Scores stored with 1.0.0 (15 / 30 / 30 / 25) stay
as stored; their report says they used the earlier rubric. A lab graded on
**completion** changes the grade, not the score: the student still gets
this full report (see the plan, item 5).

- **Guided mode only, out of 100.** **Free play gets no score**: its
  attempt record is still kept, and its report shows readings and results
  without points.
- Scores are computed from the attempt record (event log, trial data,
  answers) by the **separate scoring module** in `lib/labs/titration/`,
  with tests. The screens never compute points.
- **Corrections rule:** the **first** time Salty corrects a given kind of
  mistake, it costs nothing. **Each repeat** of that same kind of mistake
  costs points. No area goes below 0.

| Area | Points | How |
|---|---|---|
| Technique | 30 | 6 checks, 5 points each: goggles on before handling chemicals; stopcock closed while filling; meniscus on the scale (tip filled) before the initial reading; indicator added after the sample; swirling near the endpoint; the stopcock opened only when it's time (draining or titrating). A check loses its 5 points on the first **repeat** of that mistake. |
| Burette readings | 30 | The 6 readings of the 3 accurate trials (initial and final), 5 points each. The rough trial isn't scored. The first rejected reading of the attempt is free; each rejected try after that costs 2 points from that reading (a reading can't go below 0). |
| Results | 15 | **Endpoint (5):** −2 per accurate trial more than 0.20 mL (4 drops) past the equivalence point, or still unfinished at hand-in (minimum 0). **Precision (5):** best two accurate titres within 0.20 mL = 5, within 0.40 mL = 3, otherwise 0. **Accuracy (5):** the student's calculated concentration within 5% of the true unknown = 5, within 10% = 3, otherwise 0. |
| Calculations and questions | 25 | Average volume, moles of NaOH, moles of HCl, concentration: 4 points each (16), checked against the student's **own** data, so an early mistake isn't punished again in later steps. Sig figs and units: 4. Salty's interpretation questions: 5, split evenly. **Check my answers:** up to 3 checks per calculation; right on any of them = its full 5 points. |

The end-of-lab report shows the score by area, and what lost points, in
plain language ("Overshot the endpoint in trial 2 by 0.35 mL").

**Rubric 2.0.0, as built:**

- **Opening the stopcock too early** (the sixth technique check): a guided
  student's stopcock opens only in the drain step and the titration steps.
  Elsewhere it stays shut, Salty says why, and the lab logs
  `stopcock_refused`; draining more than 2.00 mL past the 0.00 line closes
  it and logs `drained_too_far`. Both are the same kind of mistake.
- **Checks** (`answer_checked` events: the answer, the text checked,
  right or not, and what was off). A check says ✓ or "Not quite" and which
  part is off, the number first (units and sig figs only once the number's
  right), never the value. Only the first 3 checks of an answer count. An
  answer right on one of them gets its full 5 points (4 + the sig-fig
  point), and the box locks. After 3 misses it locks and is marked as it
  was locked. An answer never checked (or changed after a miss without
  checking again) is marked as before. The report notes each answer's
  checks for the teacher ("Average titre: right on the second check.").
  Same trust as other events: the lab marks the check with the scoring
  module's own `checkAnswer`, and the score takes the logged result.
- **Restarted trials** never count: a restart clears that trial's
  readings, and only the run that replaced it is scored. Mistakes made
  before a restart still count. A trial without a positive titre counts as
  unfinished.

**How the rubric is read where it leaves room** (written for 1.0.0 on
2026-12-05 and still how 2.0.0 works, except where the table and list above
differ: six technique checks of 5, the 0.20 mL overshoot at −2, an
unfinished trial at −2, and the checks on calculations). The user and PM
may want to change any of these:

- **Technique, from the event log.** Goggles: Salty's `no-goggles` reaction.
  Stopcock while filling and indicator before the sample: the lab refuses
  the click and logs `action_refused` (`fill_stopcock_open`,
  `indicator_no_sample`). Meniscus off the scale: a `reading_rejected` with
  reason `off_scale`. Swirling: Salty's `keep-swirling-N` reaction, any trial
  (a reminder in two different trials is a repeat). Other mistakes Salty
  calls out (starting too early, no indicator, a stream near the end) cost
  nothing: they aren't one of the five checks.
- **Readings.** The "first rejected reading is free" counts misreads across
  the whole attempt, the rough trial included. Off-scale tries count only
  under technique, not here too. A reading never recorded loses its 5 points.
- **Endpoint.** Measured from what was in the flask when the final reading
  was recorded (logged with it), against the equivalence volume. A trial
  never finished counts as missing its endpoint (−4).
- **Calculations.** Typed with units on the results sheet. The average may
  be of all three titres if they agree within 0.10 mL, otherwise of any
  pair that does (Salty's "average the ones that agree"); within 0.015 mL
  counts as right. Moles and concentration are right within 1% of what the
  student's own previous answer gives (or the correct one, if they left it
  out).
- **Sig figs and units: 1 point per answer**, for both right. The average
  to 0.01 mL (two decimal places in mL, like the readings); moles and
  concentration to **3 significant figures** (limited by 0.100 M; 4 is
  marked wrong). Units: mL, L, cm³, dm³; mol, mmol; M, mol/L, mol dm⁻³.
  Scientific notation is fine (2.40 × 10⁻³ mol, 2.40e-3 mol).
- **Salty's questions**: two multiple-choice questions, a draft in
  `salty-script.ts` (`SALTY_QUESTIONS`), 2.5 points each. For now they're on
  the results sheet, not asked mid-lab.
- Totals can end in .5 (from the questions).
- **Lost-point lines** (2026-12-05, from the user's test run). Every
  calculation line says what the student wrote, the method in one short
  phrase, and the correct value: "You wrote 0.100 M. Moles of NaOH =
  0.100 M × average titre in liters = 0.00240 mol." When the answer was
  marked from the student's own earlier wrong answer, the line still gives
  the correct value and adds "(using your earlier answer, 2.40 mol would
  also have counted)". The correct values are worked step by step from
  rounded figures (average to 0.01 mL, then 3 significant figures), the way
  a student works, so the lines agree with each other. A blank or
  non-number answer is one line for 5 points (its 4 plus its sig-fig
  point). A sig-fig or unit line rewrites the student's own value
  properly ("You wrote 0.002402 mol. Moles of NaOH to 3 significant
  figures, like 0.100 M = 0.00240 mol."). A charged reading line lists the
  tries: "You wrote 23.00 mL, then 24.50 mL for the trial 3 final reading.
  Reading the bottom of the meniscus at eye level gives 24.00 mL."
- **Accuracy line**: never a percentage over 100%. Past that it says "far
  from the true value (0.096 M)". The student's value always has a unit:
  theirs if it's one for a concentration, otherwise M (what it was marked
  as).
- **Rejected readings and the test panel** (2026-12-05: a test run with 3
  rejected tries on trial 3's final reading scored 30/30). A test-panel
  jump does **not** clear the log: it replaces the readings and adds a
  `test_jump` event, and the scorer still charges earlier rejections
  (tested, as is a normal run logged exactly as the lab logs it). What does
  lose tries: (1) once the results sheet is handed in, the record is
  frozen, so tries made after "Back to the lab" aren't logged; (2) a page
  reload starts a fresh attempt (it's only held in the page), and a jump
  then fills in the readings with no history. The cause of that run's
  30/30 wasn't confirmed; one of these is the likely one.
- **No mean on the lab computer in guided mode** (2026-12-05): the results
  table's "Mean of concordant titres" line shows in free play only, since
  guided students work out the average on the results sheet.

## Scope rules

| What | Where |
|---|---|
| Lab logic | `lib/labs/titration/` |
| Screens | `app/(app)/labs/[labId]/` (routes, shared with the Labs pages) and `app/ui/labs/` (components) |
| Images | `public/labs/titration/` |

**Don't change any other files, the database, or migrations without asking
first.**

## Tech

- **The lab is 3D**, at `/labs/titration/lab` (the lab page
  `/labs/titration` opens it with `?mode=guided|free`; the old
  `/labs/titration/prototype` redirects there). **The 2D SVG bench is
  retired (2026-12-05):** its route and components
  (`titration-bench.tsx`, `titration-scene.tsx`) are deleted; git history
  has them.
- **3D prototype (2026-12-01):** to judge Labster-level quality, a 3D bench
  uses `three`, `@react-three/fiber`,
  `@react-three/drei`, `@react-three/postprocessing` (+ `postprocessing`) and
  `@types/three` (all approved). Code in `app/ui/labs/shell/` (shared) and `app/ui/labs/titration/`; HDRI in
  `public/labs/titration/` (CC0, see `CREDITS.md`). The 2D bench and engine
  are unchanged. **Decided 2026-12-05: the real lab is 3D** (the
  prototype). The 2D bench is no longer developed.
- Must work at **1280×800** in **Chrome, Safari and Edge**.
- Must be **keyboard-usable**.

## Before students use it

> **Before the lab is ready (MVP):** fix the bugs and make the grading changes listed under
> "Titration lab: fix before it's ready" in `docs/roadmap.md` (found
> 2026-12-09).

Scoring, the results sheet and report, saving/resuming attempts and the
Labs pages are built and **live** (deployed 2026-12-05, `main` at
`d8f8a78`). Still to do, in order:

1. **Hand-in test: done 2026-12-05.** A full guided run as a student on the
   local stack, handed in and reloaded: the report came back with the same
   score.
2. **Deploy: done 2026-12-05.** `titration-lab` fast-forwarded into `main`
   and pushed; `LAB_SCORE_SIGNING_KEY` set in Vercel (Production, as a
   secret); the live site checked. The hosted database has the lab attempts
   migration (with the score retry) and signing key 1.
3. **Small class trial:** 2 or 3 students on their own laptops; watch where
   they get stuck and how it runs.

Dev note: `.env.development.local` points `next dev` at the **local**
Supabase (127.0.0.1:54321), not the hosted one. New migrations must be
applied locally too (`npx supabase migration up`).

## Current state

- **Milestone 2, the static bench (retired 2026-12-05, see Tech):** drew the lab
  in SVG (`app/ui/labs/titration-scene.tsx`), wired to the engine
  (`app/ui/labs/titration-bench.tsx`). The left of the scene is left empty for
  Salty. A "burette close-up" on the wall magnifies the scale around the
  meniscus, since 0.1 mL lines are under a pixel apart at full-bench scale.
  `?dev=1` shows a temporary test panel (NaOH slider, indicator, HCl
  concentration). Not in the navigation yet.
- **Milestone 1, the chemistry engine, is done** (`lib/labs/titration/`, no
  screens, no database): unknown generator, pH calculator, indicator colors,
  burette, attempt record. 32 tests with Node's built-in runner; the command
  is in `lib/labs/titration/README.md`.
- **The 3D lab** at `/labs/titration/lab` (`?dev=1` for the test
  panel, `&quality=high|low` to force a quality level):
  - a bright, modern lab (white and light-gray surfaces, royal-blue edge
    bands, sky-blue accents): free-standing island, window wall with a sink
    counter, fume hood, glass-door cabinet, poster, overhead reagent rack;
  - everything modeled in code (no purchased assets): detailed ring stand
    and extension clamp, burette with Schellbach stripe and cusp, PTFE
    stopcock (turns while drops fall), flask with printed markings;
  - the lab opens in full screen only ("Enter the lab"; Esc, or Leave lab in
    the Menu, returns to the start card; a full-window fallback where full
    screen isn't available);
  - **navigation by clicking things** (2026-12-03): no view buttons. Every
    clickable thing (burette, flask, computer, goggles, the NaOH and HCl
    bottles, each indicator bottle, the radio, Salty) shows a pointer
    cursor, a soft glow round its outline and a small label above it on
    hover ("Burette: read the volume"); clicking it goes there or uses it
    (`app/ui/labs/shell/pick.tsx`; the glow is a screen-space shell, so it
    works at every graphics level). Not in its own close-up (nowhere closer
    to go). In any close-up a "Back to bench (B)" chip sits at the top
    center; B goes back too (not Esc, which leaves full screen). Keys 1–4:
    bench, burette, flask, computer (at the computer the reading box has the
    keys, so digits type a reading; Back or a click gives them back). Tab
    moves a blue focus glow and the label through the things in view, Enter
    uses it; past the last, Tab goes on to the page's controls. A task that
    used to point at a view button now puts a bouncing arrow on the thing
    (the burette, the flask, the computer) when it's in view, or the "Your
    turn" tag on the Back chip when it isn't. Everything works on a trackpad
    alone (click, drag; pinch, scroll or + and − to step closer);
  - **Menu** (top right; with `?dev=1`, also the Test panel button): Graphics,
    Radio, Controls (every key; ? opens it too) and Leave lab, which asks
    first ("Leave the lab? Your progress is saved.");
  - a real stopcock: its opening sets the flow (slow drops → fast drops →
    stream, 0.4 to 1.5 mL a second wide open, like a real burette). Liquid is
    counted in whole 0.05 mL drops, so the burette and flask stay in step (the
    flask lags only by the drops in mid-air). Keys: [ and ] open/close, \
    closes. Opening the stopcock from the bench view moves in to a close-up
    of the flask under the burette ("titrate" view); Back to bench (or B) goes back;
  - swirling is **automatic** (2026-12-15, `docs/labs/unified-lab-ux.md`;
    was a toggle with a Swirl button, S or Space): the flask swirls while the
    stopcock is open and for 1.5 s after it closes, then stops by itself.
    There's no Swirl button and no swirl reminder from Salty. Not before the
    flask has its sample, not at the computer, and not while the hand is
    busy with something else. While swirling, the right hand takes the flask neck and
    the flask circles (and tips) with it; swirling mixes the pink away
    faster. The grip is fitted to the glass: index and middle fingers round
    the neck, ring and little fingers on the cone, hand in from the right, so
    no part of the glove passes through the glass or over the mouth where
    the titrant falls. The thumb rests down the near side of the flask
    (toward the student), almost straight. The hand sits well back (about
    3 cm further than at first), so the neck rests against the middle of the
    fingers, not in the web of the thumb, and no thumb joint bends sharply
    or backward (2026-12-02). Each finger has a natural curl. Fitted by
    measuring every part of the glove against the flask's outline: every
    finger touches the glass, none goes in by more than about half a
    millimeter. The glove runs on up the forearm
    into the lab-coat sleeve as an oval the shape of the wrist, so it reads
    as a glove over skin, not a cuff on a cylinder. The hand model's own
    end (it closes off just past the wrist) is drawn in a little so it
    always sits inside the forearm: no seam at the wrist in any pose;
  - views: bench, burette (eye level), flask, computer; drag, arrow keys or
    scroll to look around within limits. Two more views the lab moves to on
    its own: the titrate close-up (above) and an indicator close-up (the
    first click on the indicator bottles moves in so the labels can be read;
    the second click picks one). The rack is low so it doesn't hide the
    labels, which face the close-up. During the setup actions below the
    camera also moves to close-ups of the bottles, the top of the burette and
    the pipette;
  - **setting up the rough trial** (2026-12-02): the lab starts with an
    empty burette, an empty flask beside the stand and a waste beaker under
    the burette. The student:
    1. clicks the **0.100 M NaOH** bottle: the right hand pours it through a
       small funnel into the burette, to just above the 0.00 line (off the
       scale, so it can't be read yet);
    2. opens the stopcock a little to run some into the **waste beaker**
       until the meniscus is on the scale (this also fills the tip), then
       closes it and **types the initial reading**;
    3. clicks the **unknown HCl** bottle: the hand pipettes 25.00 mL into the
       flask, and the flask and waste beaker swap places (flask under the
       burette).

    Salty explains each step in guided mode. Filling twice, filling with the
    stopcock open, pipetting a second sample, or adding indicator before the
    sample is in gets a reply (Salty in guided mode, a short note in free
    play). Later trials use **New trial** (a fresh 25.00 mL sample and the
    burette refilled to 0.00 mL), which is off in guided mode until the
    rough trial's sample is in. Each step is logged (`fill_burette`,
    `pipette_sample`);
  - **hand actions** (2026-12-02): putting on the goggles, adding indicator,
    filling the burette and pipetting are shown as short movements of the
    right hand carrying the thing (goggles, dropper, bottle, pipette); the
    change happens in the lab when the hand does it. The goggles lie on the
    bench lens away from the student, as they're worn, so the hand takes
    them by the right arm near the hinge and lifts them straight to the eyes
    (no turning them round in mid-air). Outside close-ups an
    upper arm in a lab-coat sleeve runs from the elbow back to the
    shoulder, so a hand at work isn't a floating forearm (hidden in the setup
    close-ups, where the camera stands where the shoulder would be, and while
    putting on the goggles). Where there's no upper arm (those, and the bench
    view, where the camera stands further back than an arm could reach),
    the forearm's straight sleeve fades out instead of ending: solid at the
    wrist, a smooth fade from 10 cm past it, gone by 24 cm, so no end, cap or
    edge ever shows (2026-12-03; a try at always drawing the upper arm
    looked like a bent tube across the bench, and was dropped);
  - **the dropper in the hand** (2026-12-12, branch `dropper-grip`): the
    hand used the flask grip for the dropper, so the dropper floated beside
    the fingers (thumb and index 65–70 mm from the bulb, the other fingers
    3 mm into it), and it jumped 4 cm when the hand took it from the bottle.
    Now:
    - the thumb and index pads pinch the rubber bulb from opposite sides,
      the middle finger beside the index, the ring and little fingers
      tucked;
    - a squeeze presses the pads in 1.3–1.6 mm, and the bulb squashes to
      match, twice;
    - it's taken from exactly where it sits in the bottle and put back
      there;
    - over the flask its tip is 8 mm into the mouth, and it leans 18° out
      to the front right, going in and out along its length, so it and the
      fingers clear the stopcock and the burette.

    The pose and grip were fitted by measuring the real hand model against
    the dropper and the bench (`app/ui/labs/shell/hands/fit.ts`).
    `lib/labs/titration/test/dropper-grip.test.ts` checks:
    - the pinch, at holding and at a squeeze;
    - that nothing goes into the glass;
    - that over the whole action, for every bottle, nothing touches the
      bottles, burette, stopcock, flask or bench.

    `e2e/30-lab-grips.spec.ts` photographs six moments from every view,
    into `e2e/screenshots/lab-dropper/`;
  - **the next step is marked clearly** (2026-12-02): the control to use
    gets a solid amber ring with a glow, a ring that keeps spreading out from
    it, and a bouncing "Your turn" tag pointing at it; a thing on the bench
    (goggles, a reagent bottle, the indicator) gets a ring on the bench and
    a bouncing arrow over it. If that thing is out of view (say, the task is
    the NaOH bottle while looking at the burette), Back is marked instead.
    No motion with reduced motion turned on;
  - a lab computer with a results table (Rough + trials 1–3; Record and
    Calculate) that fills the attempt record. **Readings are typed**
    (2026-12-02): select a cell, type the reading (0.00 to 50.00, up to two
    decimals) and press Record. In guided mode an entry more than one drop
    (0.05 mL) from the true reading isn't accepted: Salty asks "Are you
    sure?", with different wording each try (a new reply replaces any not
    yet finished), until it's right; reading before the meniscus is on the
    scale gets its own reply. Free play records whatever is typed. Every
    entry is logged (`reading_rejected` with the reason, `record_reading`
    with whether it was correct);
  - first-person hands (MIT-licensed WebXR hand models, posed in code; see
    public/labs/CREDITS.md), resting in the bench view and out of
    sight in close-ups unless an action needs one (from any view, the left
    hand works the stopcock while it's being turned or is open, and swirling
    brings the right hand to the flask neck); always gloved (correct lab
    safety, so no switch). The left hand pinches the stopcock paddle with
    its forearm sloping down and back toward the student's shoulder, so from
    the bench the arm doesn't run flat across the view at eye height;
  - **glass bottoms** (2026-12-02): the reagent bottles and the waste beaker
    no longer shimmer at the base. Two glass surfaces drawn in the same mesh
    (a wall and a bottom disk, or an inner and outer wall) blended in an
    order that changed with the viewing angle, giving shifting wedges; each
    is now one surface, with the beaker's floor a separate piece;
  - **a radio** (2026-12-02): background music the student chooses. A small
    navy-and-green tabletop radio sits at the left end of the bench, beside
    Salty; clicking it tunes to the next channel, and the "Radio" menu at the
    top lists them all. All music is generated in the browser (Web Audio, no
    recordings), written in the spirit of the styles the user pointed to, not
    copies of any track. Channels: Off, Lab Mix (mellow synth, the default),
    Deep Space (dark sci-fi ambient), Night Drive (dark synthwave), Still
    Water (meditative tones: only consonant intervals over a soft drone), Alpha Waves (slow relaxation pads), Front Porch (a regular piano and a gently fingerpicked acoustic
    guitar), Garage Rock (melodic rock), Full Volume (hard rock: electric
    rhythm and lead guitars, bass and drums, nothing else), Slow Jams (R&B), Boom Bap (instrumental hip hop),
    Lo-fi Study (lo-fi beats). The guitars (2026-12-02) are modeled as
    plucked strings: the string starts bent where it's plucked (rounded by a
    fingertip on the acoustic, sharp from a pick on the electric), and its
    highs die away much faster than its note, so it mellows as it rings
    instead of buzzing (the buzz was what sounded twangy, or like a sitar
    through the amp). The acoustic plays through a wooden body (its
    resonances); the electric through a bridge pickup, a properly driven
    two-stage amp and a speaker cabinet, with palm mutes that really damp
    the strings and leads bent up into long notes. Each channel's
    loudness is measured offline and matched. The choice is **remembered in
    the browser** (localStorage, `lab.radio`), so it's the default in future
    labs on that browser (not saved to the account or another device). The
    music starts at the first click or key press and stops on Leave lab.
- **Salty, guided mode** (prototype). The start card offers **Guided, with
  Salty** or **Free play**; each visit gets a random unknown.
  - **Salty in 3D** (`app/ui/labs/shell/salty/`, built in code, no model
    files): a stylized but realistic husky in his Pacifica jersey ("PACIFICA",
    blue "00" with a green outline, blue/green trim), standing across the
    island with his paws on the service spine. Shell fur, husky markings,
    blue eyes, expression shapes for brows and smile, a jaw that moves with
    his speech, blinking, glances, ear flicks and breathing. He wears **splash goggles** (chosen
    2026-12-02 over safety glasses with a brow bar and temple arms, which
    were removed): the clear lens with a rubber frame along its edges and a
    strap round his head. Arms
    are placed by IK, so he can point at things on the bench, wave, cheer,
    think and so on (he points with his index finger; "think" is a paw
    raised beside his head, index finger up, clear of his face: 2026-12-03,
    a paw at the chin went into his muzzle). He looks at the
    student, or at what he's talking about.
    His build follows the mascot sheet: an athlete's torso (broad shoulders,
    deep chest, lats tapering to the waist, heavy traps and a thick, ruffed
    neck) and muscled arms (deltoids, biceps, triceps, thick forearms), all
    sculpted as distance fields (`body.ts`); a big head (mascot proportions,
    1.55× and raised to clear the collar, like the real suit's)
    with a long, broad muzzle, flared cheek ruffs, white-furred ears and
    large paws. With plush fur his torso and both arms are **one skinned
    surface** (`skin.ts`, `rig.ts`: meshed from one distance field, each
    vertex weighted to the nearby bones), so the shoulder, elbow and wrist
    bend without a seam (the shoulder turns part way with the arm). Each paw
    is skinned the same way to its own finger bones, so wrists and fingers
    stay rounded as they move. The forearm's white cuff fades in softly
    toward the paw. At rest his paws lie on the service spine, fingers
    curled over its front edge. The jersey is a tank top fitted over the
    torso, draping from the chest like cloth, its armholes cut to clear the
    shoulders (so the trim shows all the way round), plain white over the
    tops of the shoulders (no band across them, so it wraps from front to
    back), and "00" on the back. Short fangs: the lower ones sit inside the
    upper ones, so they interlock rather than lining up tip to tip. Not yet built:
    shorts and tail (below the bench, unseen in the lab).
  - **Fur style** (trial): **plush** by default, a smooth, stylized look
    (like a modern animated character): one velvety surface with texture at
    two scales running the way the fur lies (fine fibers, and clumps that
    read from across the bench), and the long fur (cheek and neck ruffs)
    gathered into pointed, swept tufts. About twice the frame
    rate of the strand fur on high (24 vs 12 fps in the overview, 25 vs 8
    close up, on the test machine). The strand (shell) fur is kept: add
    `?fur=strands` to the lab's address to compare.
  - **Objective tracker** (top left, 2026-12-03,
    `app/ui/labs/shell/hud/objective-tracker.tsx`): small and see-through. Line 1:
    where the student is ("Rough trial", "Trial 2" …) and a dot for each of
    Rough, 1, 2, 3 (done green, current amber, to do gray). Line 2: the task
    in hand, the guide's own words, including a fix-it task while a mistake
    is put right ("Listen to Salty" while he's talking). A new task flashes
    briefly (not with reduced motion). It stays clear of the Back chip and
    the Menu.
  - **Salty's bubble** (bottom left, 2026-12-03; it was the dialogue panel):
    his name and his line, typed out (Enter, or the small "Enter ↵" control,
    skips the typing, then moves on; no typing with reduced motion; screen
    readers hear each whole line, and the task while he waits). No task box
    (that's the tracker). His live 3D portrait (rendered from a second
    camera, facing the viewer) shows only when 3D Salty isn't in view (his
    head on screen, clear of the edges and the overlays, checked with the
    same projection the camera nudge uses); when he's in view the bubble is
    just the card. Clicking him, his portrait or ↻ repeats the line; the
    bubble can be minimized and opens again for a new line. It's laid out as
    a header, a body and a footer, so it can later grow into a question card
    for graded checkpoints (not built yet).
  - **Nothing covers the task's object** (2026-12-03): if the thing the task
    is about would sit behind (or within 90 px of) the tracker or the bubble,
    the camera shifts it the shortest way clear of both (right, left, up or
    down) and still on screen (the goggles, from the bench). And the task
    never disagrees with Salty: a reminder that asks for something (no
    indicator: close the stopcock and add phenolphthalein; keep swirling;
    stop swirling) becomes the task while he says it, and the step's own
    task comes back once it's done.
  - **Script**: `lib/labs/titration/salty-script.ts` (a draft for the teacher
    and PM to edit), run by `lib/labs/titration/guide.ts` (pure, tested):
    welcome, the **briefing** (below), goggles, a tour, then the rough trial and three accurate trials
    (fresh flask, initial reading, phenolphthalein, titrate, final reading,
    calculate), then a wrap-up on concordant titres and the calculation.
    Salty reacts to what the student does (no goggles, no indicator, going
    far past the endpoint, a stream near the endpoint in an accurate trial,
    the wrong indicator bottle, a final reading before titrating), but
    doesn't talk over his current line, except for **safety and
    order-of-procedure mistakes**, which interrupt him: working without
    goggles (opening the stopcock, swirling, adding indicator) or starting
    to titrate before the setup steps. Students may make these mistakes, but
    Salty calls them out and the lab waits on the fix (goggles on and the
    stopcock closed; for starting early, also a fresh flask and the burette
    back at 0.00 mL), then he thanks them and carries on where he was.
    Doing it again (before or after fixing it) gets a new, differently
    worded warning each time, replacing the one on screen. **Clicking
    something before it's time** (2026-12-02) gets an immediate reply saying
    why it can't be done yet: the indicator before the sample is in, New trial before the rough trial's sample,
    the stopcock with an empty burette, the HCl before the burette is filled
    and its initial reading recorded, Calculate before a titre, or Record with an empty box. A
    click while the hand is busy is kept and done once the hand is free
    (2026-12-15), and repeat hand actions play faster. The bottom controls
    show only what works right now (2026-12-15): the stopcock once it can
    be used, Close while it's open, New trial when it starts a trial (or
    starts this one over). The reply
    cuts in at once; the line it interrupted comes back after it. **When two things
    compete** (2026-12-02): moments that won't wait also interrupt him:
    reaching the endpoint with the stopcock open ("There's the pink… close
    the stopcock now", once per trial, in the rough trial and trial 1 only;
    after that, spotting the endpoint is left to the student) and running well past it.
    Each reaction says when it stops being relevant, and is dropped then,
    waiting or on screen (so "keep swirling" isn't said after the endpoint,
    and "slow down" isn't said once the stopcock is closed). Still swirling
    once the stopcock is closed at the endpoint, he says to stop (every
    trial: the student has already stopped the burette, so it gives nothing
    away), and the endpoint call itself says to stop swirling too. A
    reaction that came up while he was talking is said as soon as he's
    waiting for the student. A task done
    while he's still explaining it skips the rest of the explanation and
    goes on to the step's closing line. Each
    reaction is logged in the attempt record. He judges each endpoint
    against the true equivalence volume.
  - **On the bench**: clickable safety goggles, shaped like real lab safety
    glasses in Pacifica navy and green (clear wrap-around lens, brow bar,
    open temple arms; put on: a faint goggles frame at the edges of the
    view), three indicator dropper bottles in a
    rack (2 drops each; one indicator per flask), and **New trial** (a fresh
    25.00 mL sample and the burette refilled to 0.00 mL). The flask's
    printed "250 mL" is wide enough to read in full.
- **Every lab starts with a briefing** (2026-12-02, a standard for all
  labs): before the procedure, the goal, why it's worth doing, the ideas
  needed to follow it, each named, and the plan. It's part of the script
  type (`Briefing` in `lib/labs/titration/guide.ts`), so a lab's script
  can't leave it out. Salty says it right after his welcome, and the start
  card shows it, so free play gets it too. Titration's: find the unknown
  acid's concentration; why titration matters (vinegar, medicine doses,
  pool water) and how adding a known base measures the acid; the
  equivalence point, the **endpoint** (the lasting faint pink from
  phenolphthalein, where we stop) and the titre; then the plan (a rough
  trial, three careful ones, agreeing within 0.10 mL).
- **Test panel: jump to any step** (2026-12-02, `?dev=1`): a list of
  every step of the guided lab, with Jump, Previous step and Next step.
  A step already reached comes back as the student left it (the lab is
  saved at the start of each step: their own readings and all); any other
  step, past or future, is set up as if every step before it had been done
  right (`lib/labs/titration/jump.ts`, tested: goggles on, burette filled
  and drained, readings recorded, each trial run to the endpoint). The
  stopcock closes, swirling stops and any hand action ends; Salty starts
  the step from its first line. Each jump is logged (`test_jump`). For
  trying any step without working through the lab to get there.
- **Performance** (2026-12-02): the room's tiled textures were re-uploaded
  to the GPU on every re-render (20 a second while liquid flows), dropping
  a full stream to about 15 fps; now they're set up once (about 45–60 fps
  while titrating, on the test machine).
- **Loading**: entering the lab shows a "Loading your lab" card with a
  progress bar (downloads, then building Salty and compiling shaders). When
  nothing is loading and the lab has drawn a run of frames, it changes to
  "Your lab is ready" with **Start the lab** (focused, so Enter starts).
  Salty's first line, the guide and the automatic graphics step-down wait
  for Start.
- **Later (not built):** a once-per-student tutorial the first time they
  open a virtual lab.
- **Before MVP: rethink the start screen's opener.** The user doesn't
  like the start card's opening (the title and briefing shown before
  entering the lab) and will work out something better with the PM; the
  briefing itself stays (a standard for every lab).
- **Before the next deploy (raised 2026-12-03): both fixed 2026-12-05.**
  - **Enter doesn't always move Salty on: fixed.** Salty's bubble shows
    "Enter ↵" only when Enter would reach him. When a control has the focus
    (the stopcock slider, a button, the reading box) or an object the
    student tabbed to has it, it says "Click to continue" ("Click to skip"
    while typing). Clicking it moves on and gives the keys back to the lab,
    except at the computer, where the reading box keeps them. **At the
    computer, Enter in the empty reading box moves Salty on** (2026-12-05:
    a student was stuck on a "Still not it" reply after their reading was
    accepted, because every Enter went to the empty box and only said "Type
    the reading in the box first"). With a reading typed, Enter records it,
    and the bubble says "Click to continue".
  - **The arrow jumps ahead on a reading: fixed for every reading**
    (initial and final, in the rough trial and trials 1–3; widened
    2026-12-05 from the rough trial's initial reading). Each reading is two
    steps. First a look step (`look-N` for the initial reading,
    `lookfinal-N` for the final): Salty says what to read, and the arrow is
    on the burette ("Click the burette to read the initial volume"). Then the
    record step (`initial-N`, `final-N`): a box opens beside the burette
    with the cell already chosen ("Type the initial reading in the box beside
    the burette, then press Enter"; 2026-12-15, was the computer). Recording
    goes back to the bench. The computer still shows the table and still
    takes readings.
    The look is done when the student is in the burette close-up (the
    computer and the titration close-up don't count), or once that
    reading is recorded. If they're already in the burette close-up, the
    arrow goes straight to the computer. Tests in `test/guide.test.ts`.
- **End of a guided run (2026-12-05):** when Salty finishes his wrap-up, a
  **results sheet** opens (`app/ui/labs/titration/lab-report.tsx`). It shows the
  student's accurate titres for reference, four boxes for their
  calculations (typed with units) and Salty's two questions. **Hand in**
  (once everything is answered) ends the attempt and shows the **report**:
  the score out of 100, each area's points with a bar, and every point lost
  in plain language. It also gives the true concentration. "Back to the lab"
  closes it; a "Results sheet" or "Your report" button (top right) opens it
  again. After hand-in the attempt record no longer changes. Free play
  still has no report (its no-points report isn't built yet). Nothing is
  saved to the database.
- **Waiting on the user:** edits to Salty's draft script, including his two
  questions and the wrap-up's new last line, which points to the results
  sheet.
