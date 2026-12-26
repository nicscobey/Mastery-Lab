# 25 mL pipette

- **Model:** `model.tsx`, with its filler bulb. Origin at the tip.
- **Grips:** `pipette.power`: held upright, the fingers closed round it, pose
  `PIPETTE_HOLD` (hand-pose.ts). Measured in `hand-fit.test.ts`.
- **Ports:** `tip`, `mark` (25.00 mL).
- **Verbs:** `pick-up`, `put-down`, `fill-to-mark`, `deliver`. The motion
  is `hand-actions.ts` (`hcl`); the change commits at 3.1 s.
