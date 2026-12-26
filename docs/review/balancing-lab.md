# Review: the balancing equations lab, first version (Dec 25, 2026)

Branch `claude/project-thread-122qdm`, from `main` (`05e7e987`). **No
migration.** Nothing in the app opens it, so nothing changes for anyone. The
design is `docs/labs/balancing-lab.md`.

## Different from titration (needs Nic's OK)

The same four as the Unit 6 labs: **no gloves or goggles step** (it's models,
not chemicals), **buttons as well as objects**, **answers on a card**, and
**one run, no trials**.

## Decisions

- The order is the notes' (fewest substances first, H and O last), plus one
  addition: anything by itself also waits for the end.
- An odd O count is fixed by doubling every number. Writing 3/2 O₂ first is
  mentioned as the same trick.
- NO₃, SO₄ and PO₄ are one ball. OH is counted as O and H, because in the
  antacid reaction it doesn't stay together.
- An empty box counts as 1.
- Mystery questions avoid the equations in the notes, the Unit 5 problem set
  and the balancing lesson.
- About 1,600 to 2,800 words of reading. My guess is 25 to 45 minutes. It
  can be stopped at any step.

## Played as the five made-up students

| Student | Score | What got in the way | Now |
| --- | --- | --- | --- |
| Ari, has gaps | 5 of 9 | Al by itself went last, which the four steps didn't say | They say it |
| Jules, rushes, on a phone | 3 of 9 | The buttons covered the window; "Show me how" gave a number with no reason | The window sits clear above; every hint says why |
| Sol, learning English | 8 of 9 | "Comes in 2s", "both go into" | "2 at a time", and counting up: 2, 4, 6 and 3, 6 |
| Wren, afraid of being wrong | 9 of 9 | Doubling was tested on paper but never practiced there | A practice card with ethane |
| Kit, asks why | 8 of 9 | No question that made Kit think | "What's the same on both sides, molecules or atoms?" |

After the fixes each played it again to the end, and nothing new came up.
Jules's low score is from copying: the report offers those parts again.
Made-up students find dead ends; they can't show that it teaches.

## Changes to the shared guided page

That page is the Unit 6 labs' and isn't merged yet, so these need carrying
over: an answer that is an equation with boxes; an optional camera position
for phones; "Look closer" beside the lab's buttons; no free play card on a
phone; the room's computer shows fewer columns when equations are long. All
but the last only happen when a lab asks for them. Also, `layout.ts` there is
now `places.ts`: Next treats any file called layout as a page's layout, so the
build's typecheck failed. The Unit 6 branch needs the same rename.

## Checks

- Unit tests: 11 of 11 pass (`lib/labs/balancing/test`), including following
  "Show me how" from any small starting numbers to a balanced equation.
- Typecheck and lint: no problems in this lab's files.
- Played in Chrome on Nic's Mac, start to hand in, at 1366 by 768, 1280 by
  720 and 375 by 720: no errors. Free play: all 38 equations.
- Keyboard only: from the H₂O₂ step to the last question.
- Cloud checks (run 51874242736): typecheck, lint, unit tests, build and the
  database suite pass; browser suite 950 passed, **1 failed**, twice: the
  teacher's Home moves as it loads (`42-page-jumps`, Home). This branch
  doesn't touch Home. The first runs to fail were also the first on a
  Saturday (UTC), so the day of the week is the likely cause; not confirmed.
- **Not checked:** the Mac-only 3D lab tests, the Unit 6 labs with these
  shared changes, Safari, a real phone or Chromebook, real students, a screen
  reader.

## Hand test

1. Choose **Guided, with Salty** and press **React**. Is it clear that one O
   has nowhere to go?
2. Fix it with + and −. Do the counts, the scale and the window agree?
3. Try the H₂O₂ shortcut. Does it make the point about subscripts?
4. Balance propane. Is the order the way you teach it?
5. On aluminum oxide, press **Show me how** twice. Would that help a student?
6. Balance silver nitrate and calcium chloride. Is one ball for NO₃ clear?
7. Hand in. Is the report what you'd want a student to see?
8. Try **Free play** on a phone. Can you see the window and the buttons?
