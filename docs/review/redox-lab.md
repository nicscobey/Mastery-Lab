# Review: redox lab (Dec 25, 2026)

**Live since Dec 26, 2026** (`059cd535`), for a teacher's Preview only.

Nic asked for it: "let's separately have a redox version of that, which focuses
on redox." A first version, teachers' Preview only. **No migration.** What it
teaches: `docs/labs/redox-lab.md`.

## Different from the other labs (needs Nic's OK)

Nothing new. The six differences in `new-labs.md` apply here too.

## Decisions (Claude's, unless marked)

- **Nic:** redox is Unit 8, so it's a lab of its own, apart from the activity
  series lab.
- It covers both days of redox notes in one run. If that's long for one
  sitting, "Before and after" ends with a place to stop.
- The second day's notes are unfinished: their steps end before an example is
  done. The lab follows those steps, with its own reactions.
- "Spectator ion" is used once, after balancing. The notes say "No Change".
- Scored questions avoid the notes' examples (Mg + 2 HCl, Cu + 2 AgNO₃).
- About 2,400 to 2,700 words of reading for a student who misses a lot, 1,550
  for one who misses nothing. My guess is 30 to 50 minutes.

## Played as the five made-up students

| Student | Score | What got in the way | Now |
| --- | --- | --- | --- |
| Ari, has gaps | 3 of 11 | "Ag's gains e⁻" didn't say how many | It says 1e⁻ |
| Jules, rushes, on a phone | 5 of 11 | Nothing: every miss had help that fit it | |
| Sol, learning English | 9 of 11 | Nothing | |
| Wren, afraid of being wrong | 10 of 11 | "It makes a compound" is true, but isn't why it's redox | The help says so |
| Kit, asks why | 11 of 11 | Nothing; no extra problems given | |

Also changed: long part names took two lines, and one arrow ran through a
label. Made-up students find dead ends; they can't show that it teaches.

## Checks

- Unit tests (`lib/labs/redox/test`): 200 seeds played through; every
  half-reaction and equation balances in atoms, charge and electrons.
- Typecheck and lint: no problems in this lab's files. The whole app's test
  suite has **not** been run (a branch can't be pushed from here).
- Played in Chrome at 1366 by 768, 1280 by 720 and 375 by 720, by keyboard
  alone, and in free play: no errors.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Choose **Guided, with Salty**. Put the zinc in the copper sulfate. Can you
   follow the electrons in the window?
2. Are the oxidation state rules worded as you teach them?
3. On "Before and after", do the arrows over and under the equation help?
4. Is "agent" explained well enough?
5. Balance Al + Ni²⁺. Is this how you'd finish your Day 6 example?
6. Answer a card wrong. Does the help make sense to a student?
7. Is it too much for one sitting? If so, where would you split it?
