# Fix: hologram labs were black on Medium and High (Dec 26, 2026)

**Live since Dec 26, 2026** (`6a9d13c4`), on top of `main` at 94e83b0c. A fix by
itself: no migration, no scoring change, nothing else in it.

## What was wrong

In guided mode at the hologram table, the lab was a black screen on Medium
and High, with only Salty's text and the menu over it. Low was fine, and so
were titration, density and stoichiometry. Auto opens a good computer on
Medium or High, so those students got the black screen.

Once Salty is in a lab, either the finishing effects draw it or his part
does. The hologram table has no finishing effects on any level, but his part
still only drew it on Low, so on Medium and High nothing did
(`shell/salty/salty-on-stage.tsx`).

## Why the tests missed it

Everything else worked: the lab opened, its text and buttons answered, and it
ran at 60 frames a second. The hologram labs' speeds on Medium in
`docs/review/lab-first-opening.md` were measured on the black screen, so they
don't count.

The new test (`e2e/40-lab-picture.spec.ts`) opens all 11 labs on Low, Medium
and High, and looks at the picture itself. It runs on the Mac, with the
other 3D lab tests, so it must pass before every deploy.

## Hand test

1. Open Redox, guided. In the Menu, choose Medium: you should see the table,
   its hologram and Salty.
2. Choose High, then Low: the same picture each time.
3. Open one more hologram lab on Auto: it should show straight away.
