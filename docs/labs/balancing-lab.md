# Balancing equations, the lab

A lab for Unit 5's balancing notes, in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`, on the guided page made
for the Unit 6 labs (branch `unit-6-labs`).

## What it's for

By the end students can:

1. Say why an equation has to balance: atoms aren't created or destroyed.
2. Count atoms from a coefficient, subscripts and parentheses.
3. Change coefficients, never subscripts, and say why.
4. Balance one element at a time, in the notes' order.
5. Fix counts that won't match (2 at a time and 3 at a time, or a half).
6. Count a polyatomic group as one piece when it stays together.

**Not here:** writing formulas from names, predicting products, naming
reaction types. Those are other lessons.

## The bench

A wide window shows the plan: a solid ball for every atom that goes in, and an
empty outline for every atom that should come out. The student changes the
coefficients with − and + and presses **React**. Each atom flies to an outline
of its own kind. Atoms with nowhere to go, and outlines nothing filled, light
up. In front, a two-pan scale tips to the heavier side.

A group such as NO₃ is one big ball. Models are flat drawings, not to scale.

## The guided run (six parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| Atoms in, atoms out | Mg + O₂ with one of each, then fixes it | Conservation of matter; coefficient times subscript |
| Coefficients, not subscripts | Tries the H₂O₂ shortcut, then balances water | A subscript change is a different substance; molecules needn't match, atoms must |
| One element at a time | Propane in three moves; ammonia; C₃H₄ on paper | The notes' four steps, and why O goes last |
| Counts that won't match | Al₂O₃; 4, 2, 4; H₂S; C₂H₆ and KClO₃ on paper | Count up until both reach a number; double everything; smallest numbers |
| Groups that stay together | AgNO₃ + CaCl₂; Mg(OH)₂ + HCl; lead phosphate | When to count a group, and when not to |
| Mystery questions | Seven questions, nine boxes, one check each | Explains each answer after the check |

The counts on screen switch off near the end, so students count for
themselves. "Show me how" gives a place to look, then the move and its reason.
A missed paper problem brings one more like it.

**Free play:** any of 38 equations.

## The code

- `lib/labs/balancing/`: chemistry, where every atom goes, hints, steps, tests.
- `app/ui/labs/balancing/`: this lab's bench, buttons and card pictures.
- `lib/labs/guided/` and `app/ui/labs/guided/`: shared, from `unit-6-labs`,
  with the additions listed in `docs/review/balancing-lab.md`.
