# Review: the ionic equations lab, first version (Dec 25, 2026)

Branch `unit-6-labs`, from `main` (`05e7e987`). **No migration.** Nothing in
the app opens it, so nothing changes for anyone. The design is
`docs/labs/ionic-equations-lab.md`.

## Different from titration (needs Nic's OK)

1. **No gloves and no goggles step.** Silver nitrate and sodium hydroxide
   would need both in a real lab, so tell me if you'd like the step.
2. **Buttons as well as objects**, for everything on the bench.
3. **Answers are on a card beside the viewer**, not in the notebook, which
   fills itself in.
4. **One run, no trials.** The dots at the top left are the seven parts.

## Decisions

- It uses the class lab's six solutions, and shows six or seven of its 15
  results (NaOH with the others, KNO₃ + CaCl₂). Best after that lab, or instead of it.
- Mystery questions avoid the notes', the problem set's and the class lab's
  reactions.
- About 1,500 to 2,400 words of reading. My guess is 15 to 35 minutes.

## Played as the five made-up students

| Student | What got in the way | Now |
| --- | --- | --- |
| Ari, has gaps | The same note twice for two different boxes | Each box's note is about its own number |
| Jules, rushes | "There's another" didn't say which ion was missing | It names it |
| Sol, learning English | A wrong set of spectators was explained, but not put right | The note ends with the right ones |
| Wren, afraid of being wrong | Nothing: Show me how covers every practice card | |
| Kit, asks why | Why doesn't AgCl dissolve? | Salty says why |

Made-up students find dead ends; they can't show that it teaches.

## Checks

- Unit tests: 19 of 19 pass (`lib/labs/ions/test`), 200 seeds played through.
- Typecheck and lint: no problems in this lab's files. The whole app's test
  suite has **not** been run (a branch can't be pushed from here).
- Played in Chrome start to hand in at 1366 by 768, 1280 by 720 and 375 by
  720, and the second half at 900 by 600: no errors.
- Keyboard only: dissolving to predicting, the spot plate, equations and all
  the mystery questions. Practicing a part again and free play: work.
- **Not checked:** Safari, a real phone or iPad, speed on a real computer
  (the test computer draws in software), real students, a screen reader.

## Hand test

1. Choose **Guided, with Salty** and dissolve the three crystals. Do the
   ions move the way you'd want?
2. Mix NaCl and AgNO₃. Is it clear which ions made the solid?
3. On the first equation card, do the arrows help?
4. Answer a card wrong. Does the help make sense to a student?
5. Hand in. Is the report what you'd want a student to see?
6. Try **Free play** with Na₂CO₃ and FeCl₃.
7. Is it the right length for one sitting?
