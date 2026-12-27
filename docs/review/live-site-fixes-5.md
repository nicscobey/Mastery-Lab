# A save whose answer got lost, on open work (Dec 27, 2026)

**Live since Dec 27, 2026** (`66317962`). Branch `claude/live-site-fixes-5`, on top of `claude/live-site-fixes-4`. No
migration, no scoring change.

## What was wrong, and what it does now

1. **"Nothing saved yet" could be untrue.** When the connection dropped at the wrong moment,
   Save changes went through and only its answer was lost. The bar still said nothing was
   saved. Canceling then, or taking the new question off again, showed the quiz without it
   while students had it. The bar now says "We couldn't tell if that saved", and the page
   keeps asking until something answers. If it did save, the bar goes away, a message
   says so, and the page shows what students see. If it didn't, it says "Nothing saved yet".
2. **A question added while a save was on its way** left "2 unsaved changes", with the saved
   one still listed in See changes. Only what's still unsaved is counted and listed now.

This is for everything with Save changes: assessments, practice, hand-ins, videos,
resources and the syllabus.

## Left as it is

One teacher with the same quiz open in two browsers: changes kept from the one that was
closed are dropped when the other one is edited and saved. Only one set of unsaved
changes is kept for each teacher and quiz. Keeping both needs a database change.

## Checked

`e2e/85-open-lists.both.spec.ts`, tests 4 to 6, in Chromium and in Safari's engine: the
answer lost, the save never arriving, and a question added during a save.

## Hand test

Needs a connection that drops at the right moment, so there's none to do by hand.
