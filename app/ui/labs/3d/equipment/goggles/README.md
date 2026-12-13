# Safety goggles

- **Model:** `model.tsx` (shapes in `geometry.ts`), drawn on the bench and in the hand.
- **Grips:** `goggles.pinch`: by the right arm, just behind the hinge.
- **Ports:** none.
- **Controls:** none.
- **Verbs:** `pick-up`, `put-on-goggles`. Their motion (bench → face) is
  `hand-actions.ts` (`goggles`); the change commits at 1.85 s.
- **Fit:** measured in `lib/labs/titration/test/hand-fit.test.ts`. The
  fingers come within 0.1 mm of the arm. **Known gap:** picking them up,
  the little finger dips about 12 mm into the bench top.
