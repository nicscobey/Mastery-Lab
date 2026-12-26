# The atomic structure lab

A third lab, for Unit 2, day 1 (Atomic Structure) and day 2's isotopes and
atomic mass. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`.

## What it's for

Students build atoms from protons, neutrons and electrons on a hologram table
and see what each particle decides. By the end they can:

1. Give the charge, the mass (about 1 or about 0 amu) and the location of
   each subatomic particle.
2. Say that the number of protons (the atomic number) decides the element.
3. Place electrons in shells (2, 8, 8) and count valence electrons.
4. Read and write element notation: mass number, atomic number, charge.
5. Work out the charge of an ion, and name it a cation or an anion.
6. Find the number of electrons in an ion.
7. Recognize isoelectronic atoms and ions.
8. Say what isotopes are, name them, and find their neutrons.
9. Work out an atomic mass as a weighted average, and tell it from a mass
   number.
10. Work backward from electrons, neutrons and charge to the element.

**Not here, on purpose:** radioactive decay and half-life (the last part of
day 2, which has its own mini-lab). It stops at calcium (element 20).

## The bench

The atom floats in the light over a **hologram table** (`hologram-table.md`),
under three displays: mass, element and charge. Along the front are three
pads: protons, neutrons, electrons. Students drag a particle into the light,
drag one out to take it away, and drag the space around the atom to turn it.
The table turns too, and the atom with it. Clicking a pad, or − and +, does the same. The displays show **in gold what
the last particle changed**. The atom can be shown with shells (as in the
class notes) or as an electron cloud.

Salty says out loud that the model is not to scale.

## The guided run (eight parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| Particles | Adds one of each; records charge, mass and place | Nucleus, electron cloud, neutral, size |
| Which element? | Adds one of each to hydrogen, sees what renames it; finds elements on the periodic table | Atomic number, symbol, how to read a box |
| Electron shells | Builds lithium and beryllium; counts valence electrons | Shells, valence electrons |
| Element notation | Follows arrows from the counts to the symbol; builds ¹⁵N from its notation; writes aluminum's | Mass number, atomic number, charge left blank when neutral, neutrons = mass number − protons |
| Isotopes | Makes carbon-13 and carbon-14; builds chlorine-37 from its name; follows chlorine's atomic mass with arrows; works out boron's | Isotope, names such as C-14, percent abundance, relative mass, atomic mass against mass number |
| Ions | Makes Al³⁺ and Cl⁻; works out Mg²⁺; builds ³⁴S²⁻; works out a hidden ion from three clues | Ion, cation, anion, charge = protons − electrons, full outer shell |
| Isoelectronic | Turns argon into K⁺ and Ca²⁺ by adding protons | Isoelectronic |
| Mystery atoms | Seven questions, twelve boxes, one check each | Explains each answer after the check |

Rules it follows:

- **Teach before asking.** Nothing is asked that hasn't been shown. The lab
  assumes no chemistry at all, not even the periodic table.
- **Help tells.** A wrong answer says what that mistake was and how to work
  out the right number; there is no limit on tries before the mystery part.
- **A miss brings one new problem.** The help gives the answer, so it could
  be copied. After a miss, or **Show me how**, the next step is one more like
  it with different numbers (`again` in `steps.ts`). A clean first try goes
  straight on. The report says which parts were worked out on the second
  problem and which are worth another look.
- **Show me how** is on every practice card and never on a mystery.
- **No calculator needed:** an atomic mass box takes a calculation, such as
  10.01 * 0.199, and shows the result as it's typed.
- **Why** is a page in the notebook for the curious: what the lab says
  simply, and what's behind it. It's never asked about.
- **Arrows show where numbers come from.** The notation card draws them
  from the particle counts to each corner of the symbol.
- **Every word is used and kept**, in the notebook's Words tab, once taught.
- Mystery atoms vary by student (three versions of the first six
  questions), and none are the Unit 2 problem set's.

## The code

- `lib/labs/atomic-structure/`: `atoms.ts` and `mass.ts` (the chemistry), `steps.ts` (the
  run, as data), `model.ts` (the bench), `guide.ts` (Salty's script), tests.
- `app/ui/labs/atomic-structure/`: the scene, the cards, the notebook, the
  report and `atom-lab.tsx`, the page. All on the shared shell.

## Before it can go in the app

1. Nic plays it and says what to change.
2. A place on the server: attempts saved, scored there, answers kept off
   the student's computer (`lib/labs/core`, a migration), the lab list, the
   teacher's results.
3. Points: the mystery part gives 12 boxes today; practice isn't scored.
4. Hands, as in titration (see the review doc).
