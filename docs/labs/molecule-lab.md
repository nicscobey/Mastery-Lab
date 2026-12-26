# The molecule lab

A lab for Unit 3: molecular shapes, bond polarity, molecular polarity and
intermolecular forces (IMFs), in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`.

## What it's for

By the end students can:

1. Count electron domains, and say why they spread out (VSEPR).
2. Name a molecule's shape and bond angle from its Lewis structure.
3. Say what lone pairs do to a shape's name and its angle.
4. Work out ΔEN, classify a bond, and draw its dipole with δ+ and δ−.
5. Decide if a molecule is polar from its bonds **and** its shape.
6. Name the strongest force between two molecules, and tell it from the
   bonds inside them.
7. Predict which substance boils at the highest temperature, and why.

**Not here:** drawing Lewis structures (they're given), five and six
domains, and how size changes London dispersion.

## The bench

The **hologram table** (`hologram-table.md`): the model floats in the light, with
three displays over it, and turns with the table. It shows four things:

| In the light | What the student does | What the displays say |
| --- | --- | --- |
| A center atom | Drags atoms and lone pairs in from two pads, or back out | Domains, shape, angle |
| Two bonded atoms | Swaps one; the shared electrons move | Each EN, how they share |
| One molecule | Draws the dipole arrows; turns on an electric field | Shape, whether it turns |
| Two molecules | Turns one; warms the pair until it comes apart | Temperature, force |

A polar molecule turns in the field and a nonpolar one doesn't. Real
molecules only lean that way on average while they tumble, and Salty says
so.

## The guided run (seven parts, 44 steps, up to 4 more after a miss)

| Part | The student | Salty teaches |
| --- | --- | --- |
| Electron domains | Joins 2, 3, 4 atoms | Domain, VSEPR, linear, trigonal planar, tetrahedral |
| Lone pairs | Swaps atoms for lone pairs | Trigonal pyramidal, bent, smaller angles |
| From Lewis structure to shape | CO₂, NH₃, SO₂ | A double bond is one domain |
| Bond polarity | Swaps atoms; follows arrows to ΔEN; H–Cl, C–H, H–F, HBr | EN, ΔEN, bond types, partial charges, bond dipole |
| Molecular polarity | Arrows, then the field: CO₂, H₂O, CH₃Cl; decides CH₄, NH₃ | Dipoles that cancel, and don't |
| Intermolecular forces | Turns and warms CH₄, CH₃Cl, H₂O; decides CO₂, NH₃; works out why methane is a gas and water a liquid | London dispersion, dipole–dipole, hydrogen bonding, comparing molecules of the same mass |
| Mystery molecules | Seven questions, 13 boxes, one check each | Explains each answer after the check |

Rules it follows: teach before asking; help tells, naming the actual
mistake; arrows show where each number goes next; every word is used and
kept in the notebook. Mystery questions vary by student.

For a student alone, or stuck:

- **Show me how**, on every practice card, explains each box without calling
  anything wrong. The student still fills it in.
- **One more like it:** a miss, or Show me how, on the shape, bond, polarity
  or force cards brings one new problem of that kind. No miss, no extra.
- **The report** offers to practice each part that had a miss. The score
  that was handed in doesn't change.

## The chemistry it uses

- Bond types from the class notes: ΔEN up to 0.4 nonpolar covalent, up to
  1.7 polar covalent, above 1.7 ionic, unless both atoms are nonmetals.
- C–H (0.35) counts as nonpolar, so CH₄ has no dipoles.
- Pairs come apart at real boiling points: CH₄ −162 °C, CH₃Cl −24 °C,
  H₂O 100 °C. Other pairs can't be warmed.

## The code

- `lib/labs/molecules/`: `chem.ts` (the chemistry), `steps.ts` (the run, as
  data), `model.ts` and `stage.ts` (the bench), `guide.ts` (Salty), tests.
- `app/ui/labs/molecules/`: the scene, cards, notebook, report and
  `molecule-lab.tsx`, the page. All on the shared shell and
  the hologram table.

## Before it can go in the app

1. Nic plays it and says what to change.
2. Attempts saved and scored on the server, answers kept off the student's
   computer (`lib/labs/core`, a migration), the lab list, teacher results.
3. Points: the mystery part gives 13 boxes today; practice isn't scored.
