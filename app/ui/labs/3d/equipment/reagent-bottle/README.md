# Reagent bottle

- **Model:** `model.tsx`: the 0.100 M NaOH and the unknown HCl, on the
  bench and in the hand. Origin at its base.
- **Grips:** `reagent-bottle.power`: upright in the palm, with the flask
  grip's pose. **Not fitted yet:** the fingers go about 21 mm into the
  bottle (`hand-fit.test.ts`).
- **Ports:** `mouth`.
- **Verbs:** `pick-up`, `put-down`, `pour` (filling the burette through
  its funnel). The motion is `hand-actions.ts` (`naoh`); the change commits
  at 2.8 s. **Known gap:** on the way to the funnel, the wrist passes about
  5 mm into the glassware.
