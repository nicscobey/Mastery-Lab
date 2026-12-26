# Unified lab experience

Agreed with Nic 2026-12-15. Source of truth for every lab's screen and controls. Original: https://claude.ai/artifact/Qp9EwXfPyu9W8JjsZFfu1v

## Goals and principles

Every STEMwise lab is the same room, the same screen and the same controls. Only the equipment, the chemistry and Salty's script change. A student who has done one lab never has to learn the controls again.

**What we want students to feel:** they're standing at a real bench in a real room, doing the lab with their own hands, and Salty is a lab partner beside them. It's fun because it looks and feels real, not because of extra steps.

**Principles**

1. **One click does the obvious thing.** Clicking an object does what it's most likely for at this point in the lab. A choice only appears when there are really two sensible things to do.
2. **Every click is a lab skill.** Clicks that practise technique (tare the balance, read at eye level) stay. Clicks that only open menus or confirm things go.
3. **Everything has one home.** Each control and panel sits in the same place in every lab, so students never hunt for it.
4. **The bench is the screen.** Panels stay small and close when they're not needed, so the room and the equipment fill the view.
5. **Salty guides, he doesn't block.** He's visible in the room, says one short thing at a time, and never needs a click to keep going unless the student must read something first.
6. **Mistakes are lessons.** A wrong move gets a short, plain reason from Salty and a way to fix it, never a dead end.
7. **Same rules everywhere.** Saved state, keyboard use, teacher Preview and the hand-in report work the same in every lab, as `docs/ux-principles.md` asks.

**Click budget:** a routine step, like taking one reading and recording it, should take no more than 3–4 clicks. Anything over budget needs a reason in the lab's design doc.

## How the two labs work today

The two labs differ in almost every control, and neither one is the right model on its own. Titration has the room, the 3D Salty and the polish, but it sends students on a long round trip for every reading. Density lets students record next to the instrument, but every click opens a menu. These figures come from reading the code, not from playing through the labs.

**Clicks per task** (mouse clicks; typing and Enter are extra)

| Task | Titration | Density | Proposed |
| --- | --- | --- | --- |
| Put on goggles | 1 | 2 | 1 |
| Take one reading and record it | 4 | 3–4 | 1 |
| Density sample 1, from weigh boat to final volume | — | 16 | about 7 |

A guided titration run has 8 readings. Each one means clicking the burette, going back to the bench, clicking the computer, typing, and going back, while the student keeps the number in their head. The proposed design saves about 24 clicks per run.

**Where things are on screen**

|  | Titration | Density |
| --- | --- | --- |
| Window | Full screen, with a Menu (graphics, radio, controls, leave) | A box on the page; no Menu and no Leave |
| Camera | Click to focus, drag, scroll, arrow keys | Three fixed views, tilted down so the room is mostly out of frame |
| Salty | 3D character in the room; a live portrait when he's out of view | Text bubble only |
| Clicking an object | Does the action at once (the indicator bottles need a second click) | Always opens a list of actions, even for the goggles |
| Recording data | Computer in the room, away from the instrument | Notebook side panel; a cell must be chosen each time |
| Controls | Stopcock, Close, Swirl and New trial always showing at the bottom | View buttons, notebook and Hand in at the bottom right |
| Hand in | On the results sheet, disabled until complete | Always showing; ends the attempt on one click with no confirmation |
| Hands and picture effects | Gloved hands; soft shading, depth of field, vignette | None |
| Teacher test panel | Jump to any step | None |

**Problems in each lab today**

- **Titration:** Salty has 10 lines before the goggles and 6 more before the first pour. The start card repeats the briefing he then reads out. One line tells students to “use the buttons at the top”, which were removed on Dec 3. The saved status never shows when all is well. Hand actions make students wait 2.6–4.9 seconds, and swirling takes a start click and a stop click every round.
- **Density:** “Hand in” can end the attempt at step 1 with no warning. There's no way to leave the lab. Hover labels name the object, not what will happen.
- **Both:** the on-screen controls don't fit a phone screen (density's bottom bar starts off screen at 384 px wide).

## The shared lab screen

**The student's arms** (Nic, 2026-12-25): wherever a lab shows them, the left arm comes from the lower left corner and the right arm from the lower right, as from the student's own shoulders. Fading out along the arm is fine. How: `docs/labs/lab-framework.md` §9.

Every lab opens full screen in the same room, and every control has one fixed home. Panels stay small and appear only when they're useful, so the bench fills the view.

| Place | What's there |
| --- | --- |
| Whole screen | The 3D room: same camera, look-around, 3D Salty, radio, hands |
| Top left | Current step: task and progress dots |
| Top center | Back to bench (only in a close-up) |
| Top right | Saved status, then Menu (graphics, radio, controls, leave) |
| Next to the instrument | Reading box (opens when reading an instrument) |
| Right edge | Notebook tab; slides open: Data, Calculations, Questions |
| Bottom left | Salty's bubble (portrait when he's out of view) |
| Bottom center | Live controls: only what works right now |
| Bottom right | Hand in (appears when complete, asks first) |

The reading box is the main change for both labs. It opens beside whatever instrument the student is reading, with the right cell already chosen. On a phone, the notebook opens full width and the bottom controls stack above Salty's bubble.

## How students interact, in every lab

Every object follows the same few rules, so students learn the controls once and then think only about the chemistry.

1. **One click does the obvious thing.** Hovering an object shows exactly what a click will do (“Put on goggles”, “Tare the balance”), not just its name. If there's one sensible action at this point, the click does it.
2. **Pick up, then place.** When an object could go to two places, the first click picks it up and the valid places glow. The second click puts it there. There are no pop-up lists.
3. **Choices only when they're graded.** A small two-button choice appears only when the choice is part of the technique being scored, such as “Slide it in” or “Drop it in”.
4. **Record where you read.** Clicking an instrument moves the camera close and opens a small box beside it, with the right table cell already chosen. The student types the value and presses Enter, and the camera goes back to the bench. The same reading also appears in the notebook and on the room's computer.
5. **Look around freely.** Drag to look, scroll to zoom, and click an object to go to it. Arrow keys and number keys do the same by keyboard. “Back to bench” (or B) always returns to the standard view.
6. **Salty is short and in the room.** He says one or two lines, then the student acts. Key ideas come up at the step where they're needed, not all at the start. Enter skips or advances his line. When he's out of view, his live portrait appears beside his bubble.
7. **Wrong moves get a reason and a next step.** Salty says in plain words why it didn't work, and the thing to click next glows. In free play the mistake is recorded rather than refused, as now.
8. **Practise once, then speed up.** The first time a hand action happens, it plays in full. Repeats play faster, and a click during an action queues the next one instead of being refused.
9. **Hand in only when ready.** “Hand in” appears when the work is complete and asks for confirmation. “Leave lab” in the Menu saves and exits at any time.

**Keyboard:** Tab moves between objects and Enter uses them, in every lab. Every lab uses the same keys: B (bench), N (notebook), 1–4 (views), arrows (look), Esc (close or cancel), ? (controls).

**Teachers:** Preview and the test panel (jump to any step) work the same way in every lab.

## What changes in each lab

Both labs move onto one shared lab shell. Titration mostly changes how readings are recorded and how much Salty says. Density gets the whole room experience it's missing.

**Titration (live now)**

- Readings are recorded beside the burette, not on the computer. The computer still shows the table.
- Salty's opening shrinks from 16 lines to a few. Key ideas move to the steps where they're needed, and the start card stops repeating him.
- The outdated “buttons at the top” line is fixed, and “All changes saved” shows when saving is working.
- Swirling is automatic: the flask swirls whenever the burette is open and for a moment after it closes. Repeat hand actions play faster.
- The stopcock control shows only when it can be used, and the Swirl button goes.
- The results, the scoring and existing attempts don't change, unless you decide otherwise below.

**Density (not live)**

- Moves into the full-screen room with titration's camera, look-around, 3D Salty, radio, picture effects and Menu.
- Gets fitted hands for the cylinder, beaker, wash bottle and samples.
- Action lists go. Clicks act at once or use pick-up-then-place. The only choice left is the graded “Slide it in” or “Drop it in”.
- “Hand in” appears only when complete and asks first. “Leave lab” goes in the Menu.
- Gets the teacher test panel with jump to any step.
- Its chemistry, scoring, saving and equipment models stay as built.

**Both:** the on-screen controls are laid out for phone width, and both labs get side-by-side screenshot checks.

## Making the labs smoother and faster to build

One shared lab shell is what makes the labs match and keeps them matching. The biggest speed problem is Salty: his 3D fur is calculated from scratch each time a lab opens, which freezes the page for about 2–3.5 seconds on a fast Mac, and longer on a Chromebook. These figures come from a build and a timing script; nobody has played the labs on a school Chromebook yet.

**Top 5 changes**

| # | Change | Impact | Effort |
| --- | --- | --- | --- |
| 1 | Calculate Salty in the background while the student reads the start card, and never recalculate him mid-lab (today a slow computer that lowers its graphics recalculates him, likely freezing mid-lab) | High | Small–medium |
| 2 | Stop fast-changing things (flowing liquid, timers) from redrawing the whole lab screen up to 20 times a second | Medium–high | Medium |
| 3 | Build the shared lab shell, move titration onto it with no visible change, then rebuild density on it | Highest | Large |
| 4 | One set of browser tests and comparison screenshots that every lab must pass | High: it would have caught density's gaps | Medium, after 3 |
| 5 | Smaller room images (about 6 MB today), loaded during the start card | Medium, mostly on school wifi | Small |

Suggested building order: 1, 5, 3, 2, 4. The click and layout changes in this doc go into the shell once, after titration has moved onto it.

**What the shared shell holds:** the start card, full screen, the 3D stage and picture quality, the camera and look-around, the room, Salty and his script engine, the radio, the hands, the on-screen controls and notebook, and saving and handing in. Each lab supplies only its equipment, its chemistry model, its Salty script, its notebook tables and its report. Scoring and answer keys stay on the server, as now. Saved attempts and scores keep their current format.

**Other findings**

- Titration's saving code and density's are near copies (135 and 121 lines). One shared version would replace both.
- Salty's live portrait is drawn a second time, at 1.5× size, every frame. Drawing it at half rate is a cheap win. Freezing the soft shadows when nothing moves is another.
- The screenshot test saves pictures but compares them with nothing, and only for titration.
- A speed check per lab (load time, longest freeze, frame rate) against the existing target of 30+ frames a second on a mid-range Chromebook.

* Technical detail for the build

  Proposed `app/ui/labs/shell/`: `lab-shell.tsx` (start card, full screen, loading, leaving, dialogs), `stage.tsx` (Canvas, lights, effects, quality; from `lab-canvas.tsx:130–257`), `camera-rig.tsx` (from `lab-canvas.tsx:343–443`, views and limits as data), `room/`, `salty/`, `radio/`, `hands/`, `hud/`, `use-attempt.ts`, `use-actions.ts` (the one click rule), `guide/` (one Salty engine).

  Each lab supplies a `LabDefinition` (extending `lab-framework.md:127–143`): model, initial state, snapshot for the script, views, Salty targets, `Equipment` component, interactions, controls, hand motions, script, notebook, report and saved-state parse/serialize. A separate server-only definition holds scoring and the unknown.

  Main blocker: the guide's types (`lib/labs/titration/guide.ts:22–53`) are titration's and must become generic; then density's second engine, `core/steps.ts`, can go (both done: `docs/review/lab-steps.md`). `room.tsx` and `salty.tsx` are barely tied to titration.

  Salty: `useSaltyGeometry` (`salty/salty.tsx:196`) runs in a `useMemo` and depends on `quality`; the auto step-down at `prototype.tsx:1085` reruns it. Move it to a Web Worker started on the start card. Measured in Node on an M4: high 2.9–5.6 s, medium 1.9–3.4 s, low 1.3–2.1 s.

  Redraws: `flow.tsx:182–186` reports up to 20 times a second into state in the 1,680-line `prototype.tsx`; nothing in `3d/` is memoized. Use a store outside React with narrow subscriptions.

  Bundle: three.js chunk 1.32 MB (399 KB gzipped), titration 588 KB (224 KB gzipped). Room images 4.3 MB, lighting 1.6 MB, hands 0.19 MB. KTX2 textures would cut about 90 MB of graphics memory; Draco isn't worth it.

## Decisions (2026-12-15)

- [x] **Record beside the instrument in both labs?** Yes. Titration changes too.
- [x] **Make “read at eye level” automatic?** Yes, for now. One click takes the student to eye level, and density's 5 eye-level technique points move to another technique check. Revisit after a hand test.
- [x] **Keep three careful titration trials after the rough one?** Yes, keep all trials for now.
- [x] **Swirling:** the flask swirls automatically whenever the burette is open, keeps swirling for a short time after it closes, then stops by itself. There's no Swirl button.

## Build plan and quality checks

The work goes in five batches, and titration stays live and unchanged until the shell is proven. Density stays on hold until batch 4.

1. **Salty loads in the background, and the room images get smaller and load early.** Students notice a faster start in titration right away.
2. **The shared lab shell, with titration moved onto it.** Nothing changes on screen, and today's titration tests and screenshots must still pass.
3. **The unified controls go into the shell:** one-click actions, the reading box, shorter Salty, live-only controls, Hand in that asks first, Leave lab, phone layout. Titration gets them first.
4. **Density rebuilt on the shell,** with fitted hands and the teacher test panel. Its chemistry, scoring and saving stay as built.
5. **Shared lab tests and screenshots,** plus fixing the slow redraws during pours.

**Every future lab must pass these before it's called done**

- [ ] It mounts the shared shell. It builds no scene, camera, Salty or menus of its own.
- [ ] One shared browser test passes: start card, look-around, radio, Salty visible, one click acts, a wrong move gives a reason, Back to bench, save and resume, Hand in asks first, keyboard only, phone width, Leave lab.
- [ ] Screenshots of its start, bench and notebook match titration's layout, and they're in the review doc beside titration's.
- [ ] Routine steps stay within the click budget (3–4 per reading).
- [ ] Load time and frame rate are measured, aiming for 30+ frames a second on a mid-range Chromebook.
- [ ] Anything it does differently from titration is listed at the top of its review doc, with your OK.
- [ ] Your hand test starts with: “Does this feel like the same lab room as titration?”

These rules would go into `docs/labs/lab-framework.md` and `docs/how-we-work.md` once you're happy with this doc. One real test on a school Chromebook would help set the speed targets.
