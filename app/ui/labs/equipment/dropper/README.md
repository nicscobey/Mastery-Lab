# Indicator dropper

- **Model:** `model.tsx`, the same model seated in its bottle on the rack
  (bench-props.tsx) and in the hand. Origin at the tip.
- **Grips:** `dropper.pinch`: the bulb between the thumb and index pads,
  pose `DROPPER` (hand-pose.ts), held at curl 0.8. The squeeze curve
  `squeezeOf` squashes the bulb, and the grip is turned about the
  dropper (`DROPPER_GRIP_TURN`) so the hand comes in from the student's
  right. The hand also tips about the line between the pads (`turn`), so
  the arm comes from the lower right corner, not from above.
- **Ports:** `tip`.
- **Verbs:** `pick-up`, `put-down`, `squeeze-dropper`. Its parameters are
  in `SQUEEZE_DROPPER`: the seat in the bottle, a 10 cm lift, and a tip 8 mm
  above the target's `mouth` port and 8 mm across, leaning 18°
  (`overMouth`). The motion is `hand-actions.ts` (`indicator`); the change
  commits at 2.25 s.
- **Fit:** `dropper-grip.test.ts` (pads on the bulb, the squeeze, nothing in
  the glass, the whole action clear of the bench) and `hand-fit.test.ts`.
