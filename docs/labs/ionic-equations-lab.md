# The ionic equations lab

A lab for Unit 6: precipitates and net ionic equations, in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows
`unified-lab-ux.md`. `reaction-types-lab.md` is an older plan for a
different lab (telling reaction types apart).

## What it's for

By the end students can:

1. Split a dissolved ionic compound into its ions, with the right numbers.
2. Say what a precipitate is, and which ions made it.
3. Predict a double replacement's products, with balanced charges.
4. Use the class's solubility chart to find the precipitate, or No Rxn.
5. Write the molecular and complete ionic equations, and find the
   spectator ions.
6. Write a net ionic equation, balanced in atoms and in charge.

**Not here:** acids and bases, gases, and other reaction types.

## The bench

A wide window shows a magnified drop; the displays under it say what's in
it. A small round picture in the window shows the well as your eyes would
see it, so the ions and the cloud are seen together.

| On the bench | The student | In the window |
| --- | --- | --- |
| A crystal and a water switch | Adds water | The ions come apart and drift |
| A spot plate and dropper bottles | Puts two solutions in a well | Two kinds of ions lock into a solid; the spectators keep drifting |

Ions are drawn in the balanced equation's amounts, so none of the solid's
ions is left over. Water isn't drawn, and Salty says so.

## The guided run (seven parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| Dissolving | NaCl, CaCl₂, Na₂CO₃; then FeCl₃ and Mg(NO₃)₂ on cards | Dissociation, (aq), subscript to coefficient, polyatomic ions stay together |
| Mixing two solutions | NaCl + AgNO₃, NaCl + KNO₃ | Precipitate, No Rxn |
| Predicting a precipitate | MgSO₄ + NaOH predicted, then tested; KNO₃ + CaCl₂ | Trading partners, the chart, why some compounds don't dissolve |
| The spot plate | NaOH with the other five | Finding the pattern |
| Spectator ions | NaCl + AgNO₃ in three forms | Molecular, complete ionic, net ionic |
| Net ionic equations | Mg(OH)₂ together, Fe(OH)₃ alone | Four steps, and the charge check |
| Mystery questions | Seven questions, 11 boxes, one check each | Explains each answer after the check |

Teach before asking; help tells, naming the actual mistake; arrows show
where each number goes next. **Show me how** is on every practice card. A
miss brings one more problem of the same kind. The report offers any part
with a miss to practice again, without changing the score.

## The chemistry

The chart is the class's own (its page 1). Two places where it's simpler
than real life are said in free play: Fe³⁺ with carbonate really makes
mostly Fe(OH)₃ and some CO₂, and AgOH turns into Ag₂O. Calcium and silver
sulfate are "slightly soluble", so a real well may cloud a little.

## The code

- `lib/labs/guided/engine.ts`: a guided lab as data, for any lab of this kind.
- `lib/labs/ions/`: chemistry, bench, moving ions, steps, tests.
- `app/ui/labs/guided/`: the page, cards, notebook, report and viewer that
  such labs share.
- `app/ui/labs/ions/`: this lab's bench, buttons and card pictures.
