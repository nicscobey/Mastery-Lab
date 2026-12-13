# lab-preview-note: the preview note no longer covers "Back to bench"

A fix reported by the teacher (Dec 13). Branch `lab-preview-note`, from
`main`. It can go live on its own, before or after the lab branches. Not
pushed, not deployed.

**The bug:** in a lab Preview, in any close-up, the note "Preview: nothing
is saved." sat at the top center, on top of the "← Back to bench" button,
so the button couldn't be clicked. (Pressing B still worked.)

**The fix:** the note now sits in the top-right row, next to the Menu.
The same spot holds the other saving notes ("open in another tab",
"already handed in", "can't reach the server"), so none of them can cover
the button either.

## Migrations

None. **Can the database go first?** There's nothing to push.

## Checks

- Typecheck and lint: clean. Build: OK.
- New browser spec `e2e/35-lab-preview-note.spec.ts`. In a preview
  close-up, the Back button is the topmost thing at its middle, the note
  doesn't overlap it, and clicking it goes back to the bench. Without
  the fix, the spec fails: the note was on top.
- Lab spec 30 passes.
- No full browser run: only the lab page changed, and four Assessment
  specs fail on `main` today for date reasons (see the README).

## Hand test

1. Open the titration lab as a Preview and start it.
2. The note "Preview: nothing is saved." is at the top right, beside
   Menu.
3. Click the computer (or any close-up). "← Back to bench" at the top
   center is fully visible, and clicking it goes back to the bench.
