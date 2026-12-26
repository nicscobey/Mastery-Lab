# Metals and the activity series, the lab

A lab for Unit 6: single replacement, in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`, on the same guided
page as `ionic-equations-lab.md`.

## What it's for

By the end students can:

1. Say what happens to atoms and ions when a metal replaces another.
2. Rank metals from their own tests.
3. Use the class's activity series to predict a reaction, or No Rxn.
4. Write a single replacement's products, with balanced charges.
5. Balance its equation by counting atoms on both sides, as in the notes.
6. Do the same for metals in acid, and for halogens.

**Not here:** redox. Electrons are drawn crossing over, to show why an atom
becomes an ion, but nothing asks about them (`redox-lab.md` does). Also not
here: metals in water.

## The bench

A wide window shows the metal's surface, down to its atoms, beside the
solution's ions. An ion comes to the surface, electrons cross over to it, and
the two trade places. A small picture in the window shows the beaker as your
eyes would see it: the color fading, the coat, the bubbles.

| On the bench | The student | In the window |
| --- | --- | --- |
| Metal strips and a beaker | Puts a strip in | Ions become atoms on the strip; the strip's atoms leave as ions |
| Hydrochloric acid | Puts a strip in | H⁺ takes electrons, pairs up and rises as H₂ |
| Halogens in dropper bottles | Adds one | Electrons go from the solution's ions to the halogen |

Ions are drawn in the balanced equation's amounts, so none is left over.

## The guided run (seven parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| A metal meets a solution | Zn in CuSO₄, Cu in ZnSO₄ | Atoms and ions trade places; more reactive |
| Ranking five metals | Mg, Ni and Ag in ZnSO₄ and CuSO₄ | They've made an activity series |
| The activity series | Two predictions, then tests one | Replaces any below it, none above it |
| Writing the equation | Al + Ni(NO₃)₂; balances Mg + AgNO₃ | Who takes whose place; count what both compounds share first, such as NO₃ |
| Metals in acid | Mg and Ag in HCl | H is on the list too; diatomic elements |
| Halogens | Cl₂ and I₂ in KBr; Br₂ + NaI | The negative ion is replaced; halogens have their own list |
| Mystery questions | Seven questions, 11 boxes, one check each | Explains each answer after the check |

Teaching, help and practice work as in the ionic equations lab.

## The chemistry

The order is the class's own sheet (`lib/reference-sheets/activity-series.ts`).
Ions' charges are as in the notes: silver 1+, the other transition metals 2+.
Said to students where it's simpler than real life: some reactions take
minutes; magnesium also bubbles in water solutions; aluminum's oxide coat has
to be scratched off first; lead's sulfate and chloride don't dissolve.

## The code

- `lib/labs/metals/`: chemistry, bench, moving atoms, steps, tests.
- `app/ui/labs/metals/`: this lab's bench, buttons and card pictures.
- `lib/labs/guided/` and `app/ui/labs/guided/`: shared.
