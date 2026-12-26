# Gas laws, the lab

A lab for Unit 8: kinetic theory and the gas laws, in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab list,
has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`, on
the same guided page as `ionic-equations-lab.md`.

## What it's for

By the end students can:

1. Say what temperature measures, and what causes a gas's pressure.
2. Predict what pressure, volume or temperature does when another one changes,
   and explain it with particles.
3. Name what was held the same in a test.
4. Explain a shrinking balloon and a crushed can.
5. Change degrees Celsius to kelvins.
6. Solve PV = nRT for P, V or n.

**Not here:** gas mixtures, two-condition problems with P₁V₁/T₁, and real gases.

## The bench

The window shows a gas in a cylinder, down to its particles. They fly
straight, faster when it's hotter, and leave a yellow flash where they hit a
wall. Three displays under it show pressure, volume and temperature, and what
the last change did to each.

| On the bench | The student | In the window |
| --- | --- | --- |
| Heat, ice | Doubles or halves the kelvins | Particles speed up or slow down |
| Piston | Squeezes to half, or pulls out to double | The walls come closer |
| Pin (free play) | Locks or frees the piston | A free piston moves until it's 1 atm again |
| Gas tank | Adds a mole | Twice as many particles |
| Balloon on a bottle | Moves it to ice water | The balloon goes limp |
| Hot can | Flips it into ice water | Vapor turns to drops; the air crushes it |

## The guided run (seven parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| What a gas is doing | Heats and cools | Kinetic energy, temperature, pressure |
| Temperature and pressure | Heats with the piston locked | Directly proportional |
| Temperature and volume | Heats with the piston free; the balloon | The pressure stays at 1 atm |
| Pressure and volume | Squeezes twice | Inversely proportional |
| The crushed can | Flips the can | The air outside pushes it in |
| The ideal gas law | Adds a mole; P, kelvins, n | Get the letter you want by itself |
| Mystery questions | Seven questions, 8 boxes, one check each | Explains each answer after the check |

A miss or "Show me how" brings one more problem before the next part.

## The chemistry

Every state of the cylinder obeys PV = nRT with R = 0.0821. Salty's numbers
are the displays' numbers, and a typed answer may be 2% off, for rounding.
The bottle's and can's sizes are drawn for looks: 0.50 L and 0.35 L. Particles
don't hit each other in the window, so the walls are what's watched.

## The code

- `lib/labs/gas/`: the gas, the moving particles, steps, tests.
- `app/ui/labs/gas/`: the bench, window, pictures and notebook.
- Added to the shared guided page: number boxes that take decimals (`near`).
- `layout.ts` is `places.ts` in three lab folders, because Next treats a file
  called `layout.ts` as a page layout. The balancing lab's branch did the same.
