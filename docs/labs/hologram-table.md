# The hologram table

Where a lab shows what nobody can see (atoms, ions, molecules, electrons),
students work it by hand in a beam of light over a dark table. Nic asked for
it on Dec 25, 2026, in place of the flat window labs used until then. **Tried
in one lab so far: atomic structure.** Other labs change only after Nic
likes it.

## The pieces (`app/ui/labs/shell/hologram/`)

| File | What it is |
| --- | --- |
| `table.tsx` | `HologramTable`: the table, projector and beam. Children are drawn in the light, measured from the projector. `on` powers it up. |
| `room.tsx` | `HOLOGRAM_PLACE`: the dark room. Pass it to `LabStage` as `place`. |
| `readouts.tsx` | `Readouts`: the displays that float over the light. A null value is switched off, because it's the question. |
| `light.ts` | The glowing materials and their shared clock. |
| `screen.ts` | `HOLO_CSS`: dark glass cards and buttons, for anything inside `.lab-holo`. |

`stage/grab.ts` says when something is held, so the camera doesn't turn too.

## Rules

- **The thing is held, not only clicked.** Drag it in, drag it out, drag the
  space around it to turn it. Clicking or the buttons always work as well,
  for a keyboard, a small screen or a shaky hand.
- **The light is cheap.** The glow is in the materials. No bloom, no
  shadows, no see-through glass, one point light, and repeated particles are
  one instanced mesh.
- **Reduced motion** stops the drifting and spinning.
- On a phone the card covers the floating displays, so the lab repeats them
  above the buttons.

## To put another lab on it

Pass `place={HOLOGRAM_PLACE}` to its `LabStage`, draw the model inside
`HologramTable`, and wrap the page in `.lab-holo` with `HOLO_CSS`. The
atomic structure lab's `builder.tsx` shows the dragging.
