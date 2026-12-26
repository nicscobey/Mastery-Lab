# The hologram table

Where a lab shows what nobody can see (atoms, ions, molecules, electrons),
students work it by hand in a beam of light over a dark, round table. Nic
asked for it on Dec 25, 2026, liked the first version, and made it **the
standard for every lab: use this one, never build another.** It's in atomic
structure, metals, redox, ionic equations, gas laws, balancing, molecules and
mole conversions. (Stoichiometry shows only real equipment, so it stays on the
bench.) Real equipment can stand on the table too: `mole-conversions/table.tsx`.

## The pieces (`app/ui/labs/shell/hologram/`)

| File | What it is |
| --- | --- |
| `table.tsx` | `HologramTable`: the table, projector, beam and rail. Children are drawn in the light, measured from the projector. `on` powers it up. |
| `turntable.ts` | The table turning. `turnWithTable(group)` makes a lab's model go round with it; `faceFront()` brings it back when something new is on it. |
| `workspace.tsx` | `useWorkspace` and `HologramSpace`: dragging pieces in and out, and turning. The lab says what putting one in means. |
| `pad.tsx` | `HologramPad`: where pieces come from. `padPlaces(n)` sets them along the near edge. |
| `particles.tsx` | `HoloParticles`: atoms, ions and electrons as balls of light with their symbols on them. The lab says where each is, every frame. |
| `ball.tsx` | `HoloBall`: one ball of light, for a model put together by hand. |
| `phone-displays.tsx` | `PhoneDisplays`: what the readouts say, over the buttons on a phone. |
| `tank.tsx` | `HologramTank`: the lit edge of a tank, or any container shape; `glassMaterial` for other glass. |
| `words.tsx`, `arrows.tsx` | `HoloWords` and `HoloArrows`: a few words, and pushes, beside what is in the light. |
| `carried.tsx` | `Carried`: a real thing (a strip, a beaker) while it's in the student's hand. Its `grip` says how the hand holds it. |
| `hologram-hands.tsx` | `HologramHands`: the student's hands. `HologramCanvas` puts them in; whatever is dragged is in the right one. |
| `grips.ts` | How each kind of thing is held: a ball, a strip, a beaker, a bottle, a can, a scoop. |
| `camera.ts` | Where the student stands, and how the table makes room for cards and buttons. |
| `hands.ts` | What's being held, for the model to draw. |
| `readouts.tsx` | `Readouts`: the displays that float over the light. A null value is switched off, because it's the question. |
| `room.tsx` | `HOLOGRAM_PLACE`: the dark room, and where Salty stands. Pass it to `LabStage` as `place`. |
| `light.ts` | The glowing materials and their shared clock. |
| `places.ts` | Sizes and places. |
| `screen.ts` | `HOLO_CSS`: dark glass cards and buttons, for anything inside `.lab-holo`. |

## Rules

- **The thing is held, not only clicked.** Drag it in, drag it out. Clicking
  a pad or the buttons always works as well, for a keyboard, a small screen
  or a shaky hand.
- **The student's hands show, the same in every lab.** They rest in the lower
  corners, and the right one holds what's dragged. A click on a pad, or turning
  the table, doesn't move them. Something new from a pad needs a grip in
  `grips.ts`, checked by `lib/labs/shell/test/hologram-grips.test.ts`.
- **The hands are lit in a quicker way** (`shell/hands/dim-light.ts`), made for
  this room's light. If the room's light changes, measure it again.
- **The table turns, and the hologram goes round with it.** Drag its top, or
  Q and E. It stays where it's left. The pads and the rail stay put.
- **Salty's paws are on the rail.** `STAND` in `room.tsx` is worked out from
  the rail's radius, so both paws meet it.
- **The light is cheap.** The glow is in the materials. No bloom, no
  shadows, no see-through glass, one point light, and repeated pieces are
  one instanced mesh.
- **Reduced motion** stops the drifting and spinning.
- **Check colors on dark.** A drawing with its own dark ink can't be seen
  here (`demo/persona.mjs` lists text that's hard to read).
- On a phone the card covers the floating displays, so the lab repeats them
  above the buttons.

## To put another lab on it

**A lab on the shared guided page** (`guided/`): give its kit
`hologram: { displays }`, and have its `Scene` draw a `HologramTable`. The page
brings the dark room, the camera, the keys (Q, E, 0) and the dark cards.
`metals/scene.tsx` is the example, with `metals/surface.tsx` for what's in the
light: beakers and strips stand on the pads as real things (`HologramPad`'s
children), and the light shows them magnified. Draw figures with the inks in
`guided/ink.ts`, so they can be read on dark cards.

**A lab with its own page**: put its scene (a `HologramTable`) inside the guided
page's `HologramCanvas`, which brings the room and camera, and wrap the page in
`.lab-holo` with `HOLO_CSS`. `molecules/bench.tsx` is the example.

Other examples: `ions/` (a tank of drifting ions), `gas/` (containers whose
walls move, streaks for speed) and `balancing/` (pieces dragged in and out). If parts of the model are clicked themselves, as
in `molecules/`, give `HologramSpace` `behind`.
`guided/things.tsx` has the tank's sizes and the bottles and beakers.

A flat model looks flat as soon as the table turns, so give it depth.
