# Titration Lab: decisions

Status: **milestones 1 (chemistry engine) and 2 (static bench) done**. Branch: `titration-lab`.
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

**v1 does NOT save to the database.** Saving attempts to Supabase and Canvas
grade passback come after v1.

## Scope rules

| What | Where |
|---|---|
| Lab logic | `lib/labs/titration/` |
| Screens | `app/(app)/labs/titration/` (routes) and `app/ui/labs/` (components) |
| Images | `public/labs/titration/` |

**Don't change any other files, the database, or migrations without asking
first.**

## Tech

- **2D SVG graphics** for the current bench (`/labs/titration`).
- **3D prototype (2026-12-01):** to judge Labster-level quality, a 3D bench
  at `/labs/titration/prototype` uses `three`, `@react-three/fiber`,
  `@react-three/drei`, `@react-three/postprocessing` (+ `postprocessing`) and
  `@types/three` (all approved). Code in `app/ui/labs/3d/`; HDRI in
  `public/labs/titration/` (CC0, see `CREDITS.md`). The 2D bench and engine
  are unchanged. Whether the real lab is 2D or 3D is still to be decided.
- Must work at **1280×800** in **Chrome, Safari and Edge**.
- Must be **keyboard-usable**.

## Current state

- **Milestone 2, the static bench, is done:** `/labs/titration` draws the lab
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
- **3D prototype** at `/labs/titration/prototype` (`?dev=1` for the test
  panel, `&quality=high|low` to force a quality level):
  - a bright, modern lab (white and light-gray surfaces, royal-blue edge
    bands, sky-blue accents): free-standing island, window wall with a sink
    counter, fume hood, glass-door cabinet, poster, overhead reagent rack;
  - everything modeled in code (no purchased assets): detailed ring stand
    and extension clamp, burette with Schellbach stripe and cusp, PTFE
    stopcock (turns while drops fall), flask with printed markings;
  - the lab opens in full screen only ("Enter the lab"; Esc or "Leave lab"
    returns to the start card; a full-window fallback where full screen
    isn't available);
  - a real stopcock: its opening sets the flow (slow drops → fast drops →
    stream). Liquid is counted in whole 0.05 mL drops, so the burette and
    flask stay in step (the flask lags only by the drops in mid-air). Keys:
    [ and ] open/close, \ closes;
  - hold to swirl (button or Space): the right hand takes the flask neck and
    the flask circles (and tips) with it; swirling mixes the pink away
    faster. The grip is fitted to the glass: index and middle fingers round
    the neck, ring and little fingers on the cone, hand in from the right, so
    no part of the glove passes through the glass or over the mouth where
    the titrant falls. The thumb rests down the near side of the flask
    (toward the student) close to the glass, bent gently as a real thumb
    would be; the fingers stay where they were, on the far side;
  - views: bench, burette (eye level), flask, computer; drag, arrow keys or
    scroll to look around within limits;
  - a lab computer with a results table (Rough + trials 1–3; Record and
    Calculate) that fills the attempt record;
  - first-person hands (MIT-licensed WebXR hand models, posed in code; see
    public/labs/titration/CREDITS.md), resting in the bench view and out of
    sight in close-ups unless an action needs one (from any view, the left
    hand works the stopcock while it's being turned or is open, and swirling
    brings the right hand to the flask neck); always gloved (correct lab
    safety, so no switch);
  - **a radio** (2026-12-02): background music the student chooses. A small
    navy-and-green tabletop radio sits at the left end of the bench, beside
    Salty; clicking it tunes to the next channel, and the "Radio" menu at the
    top lists them all. All music is generated in the browser (Web Audio, no
    recordings), written in the spirit of the styles the user pointed to, not
    copies of any track. Channels: Off, Lab Mix (mellow synth, the default),
    Deep Space (dark sci-fi ambient), Night Drive (dark synthwave), Still
    Water (meditative tones: only consonant intervals over a soft drone), Alpha Waves (slow relaxation pads), Front Porch
    (gentle piano over a soft, warm fingerpicked guitar, no twang), Garage Rock (melodic rock), Full Volume
    (hard rock: a band with no synths, distorted rhythm and lead guitars, bass
    guitar and drums), Slow Jams (R&B), Boom Bap (instrumental hip hop),
    Lo-fi Study (lo-fi beats). Each channel's
    loudness is measured offline and matched. The choice is **remembered in
    the browser** (localStorage, `lab.radio`), so it's the default in future
    labs on that browser (not saved to the account or another device). The
    music starts at the first click or key press and stops on Leave lab.
- **Salty, guided mode** (prototype). The start card offers **Guided, with
  Salty** or **Free play**; each visit gets a random unknown.
  - **Salty in 3D** (`app/ui/labs/3d/salty/`, built in code, no model
    files): a stylized but realistic husky in his Pacifica jersey ("PACIFICA",
    blue "00" with a green outline, blue/green trim), standing across the
    island with his paws on the service spine. Shell fur, husky markings,
    blue eyes, expression shapes for brows and smile, a jaw that moves with
    his speech, blinking, glances, ear flicks and breathing. He wears splash
    safety glasses like the student's (a good safety example): a clear
    wrap-around lens under a navy brow bar, no frame below, and navy temple
    arms with green ratchet sections and tips running back along his head
    (the lens stands clear of his face all the way across, allowing for his
    brows lifting and the fur). Arms
    are placed by IK, so he can point at things on the bench, wave, cheer,
    think and so on. He looks at the student, or at what he's talking about.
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
  - **Dialogue panel** (bottom left): his live 3D portrait (rendered from a
    second camera, so he's seen talking from any view; there he faces the
    viewer with his own slow head movement and eyes on the student, whatever
    he's doing in the room, and still talks) and his line, typed
    out (Next or Enter skips the typing, then moves on; no typing with
    reduced motion; screen readers hear each whole line). While he waits
    for the student, the card shows "Your turn: …", and the control or
    object it's about pulses. Clicking him or his portrait repeats the line;
    the panel can be minimized and opens again for a new line.
  - **Script**: `lib/labs/titration/salty-script.ts` (a draft for the teacher
    and PM to edit), run by `lib/labs/titration/guide.ts` (pure, tested):
    welcome, goggles, a tour, then the rough trial and three accurate trials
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
    worded warning each time, replacing the one on screen. Each
    reaction is logged in the attempt record. He judges each endpoint
    against the true equivalence volume.
  - **On the bench**: clickable safety goggles, shaped like real lab safety
    glasses in Pacifica navy and green (clear wrap-around lens, brow bar,
    open temple arms; put on: a faint goggles frame at the edges of the
    view), three indicator dropper bottles in a
    rack (2 drops each; one indicator per flask), and **New trial** (a fresh
    25.00 mL sample and the burette refilled to 0.00 mL). The flask's
    printed "250 mL" is wide enough to read in full.
- **Loading**: entering the lab shows a "Loading your lab" card with a
  progress bar (downloads, then building Salty and compiling shaders). When
  nothing is loading and the lab has drawn a run of frames, it changes to
  "Your lab is ready" with **Start the lab** (focused, so Enter starts).
  Salty's first line, the guide and the automatic graphics step-down wait
  for Start.
- **Waiting on the user:** the scoring rubric (being finalized with the PM)
  and edits to Salty's draft script. Scoring isn't built until the rubric
  arrives.
