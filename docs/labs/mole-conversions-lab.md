# The mole conversions lab

Unit 4: converting between moles, particles and mass, for one substance at a
time. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows
`unified-lab-ux.md`. Mole ratios between substances belong to the
stoichiometry lab.

## What it's for

By the end students can:

1. Say what a mole is, and use Avogadro's number (6.02 × 10²³).
2. Name a substance's representative particles: atoms, molecules, formula units.
3. Work out a molar mass from a formula.
4. Convert moles to mass and mass to moles.
5. Convert moles to particles and particles to moles.
6. Convert particles to mass and mass to particles, through moles.
7. Explain why equal moles have different masses, and equal masses have
   different numbers of particles.

## The table

It happens at the hologram table (`hologram-table.md`). The real things stand
along its near edge, and what nobody can see floats over it.

- A **balance** with a weigh boat (tared first), and three jars: aluminum,
  sodium chloride and water, as in the class's Mole Measurements lab. The
  challenge has three new ones: copper, sodium bicarbonate and citric acid.
- Scoop (about 10 g), spoonful (1 g) and pinch (0.1 g), each with − and +.
  Dragging from a jar to the balance, or clicking it, adds the size last used. Within 0.1 g is close enough.
- A **particle counter** in the light: two boxes of 60 particles, each box one
  mole, each particle drawn standing for about 10²² of them, with the mass,
  the moles and the number of particles above. They rise from the boat into
  their places, and turn with the table. Salty says no real lab has one. It's off when it would
  give the answer away, and comes on afterward to confirm it.

## The guided run

| Part | The student | Taught first |
| --- | --- | --- |
| The mole | Fills one box with aluminum, then sodium chloride; names particles | A mole as a counted group; representative particles |
| Molar mass | Works out water's, then weighs 1 mol | Sodium chloride's, with arrows |
| Moles and mass | Converts, weighs out 0.400 mol, converts a sample's mass back | An example each way |
| Moles and particles | Converts each way; first says if an answer should be more or less than 1 mol | An example each way |
| Particles and mass | Converts in two steps, weighs out a number of atoms, compares equal masses | An example, with an arrow from step 1's answer to step 2 |
| Challenge | Seven questions, eight answers, one check each | Each answer is explained after its check |

Rules it follows:

- **Teach before asking**, and the example can be opened again from the
  question.
- **The setup is part of the answer.** Students choose the conversion factor
  and which way up it goes. Units that cancel are crossed out, and "units
  left" shows what remains, before any number is typed.
- **Help tells.** A wrong answer says what the mistake was and shows the
  whole calculation. Practice has no limit on tries.
- **Arrows show where a number is used next.**
- **A miss brings one more.** After a wrong answer, or "Show me how", the
  student gets one more problem of the same kind with new numbers. Someone
  who is right the first time never sees it.
- **One mistake at a time.** A number worked out from the wrong factor isn't
  corrected yet; the factor is.
- **Examples are built up** piece by piece as Salty explains each one.
- **The challenge doesn't name the conversion** or follow the order taught.
  It can be done again with new numbers; the report keeps the first score.
- Every word is kept in the notebook's Words tab once it has been taught.

## Code

`lib/labs/mole-conversions/` is the model, script and scoring (no React, no
three.js); `app/ui/labs/mole-conversions/` is the screen, on the shared lab
shell. No shared file was changed.

## Before it goes in the app

Nic's changes; saving and scoring on the server; points; the lab list and
assigning it; what teachers see.
