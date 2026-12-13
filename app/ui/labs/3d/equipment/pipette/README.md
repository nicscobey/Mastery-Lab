# 25 mL pipette

- **Model:** `model.tsx`, with its filler bulb. Origin at the tip.
- **Grips:** `pipette.power`: upright in the palm, with the flask grip's
  pose. **Not fitted yet:** the palm goes about 3 mm into it
  (`hand-fit.test.ts`).
- **Ports:** `tip`, `mark` (25.00 mL).
- **Verbs:** `pick-up`, `put-down`, `fill-to-mark`, `deliver`. The motion
  is `hand-actions.ts` (`hcl`); the change commits at 3.1 s.
