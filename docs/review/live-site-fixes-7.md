# A message that moved the page, and two library leftovers (Dec 27, 2026)

**Live since Dec 28, `6a6083b8`.** Branch `claude/live-site-fixes-7`, on main (8ff8c112). No migration, no
scoring change.

1. **See as a student, when it can't open.** Its reason was written beside the button, on one
   line. With a long unit name it pushed Assign… off the right edge, with no way to scroll
   to it, and covered "Saved automatically". It opens in a pop-up now, on every page with
   the button, so nothing on the page moves. OK, Escape or the X closes it.
2. **An item in the library, opened from a class:** the Add button stopped short of the right
   edge. Its buttons now end at the edge, beside the name when there's room and under it
   when there isn't.
3. **The library's list** said a lesson "comes with practice and a check", but Add on the list
   brings only the practice. It says "comes with practice, and you can add a check". What
   Add does hasn't changed: the check is a box to tick on the lesson's page.

## Checked

`e2e/90-materials.both.spec.ts` test 14b (seven widths, 320 to 1600 pixels, with a unit name
of about 120 letters) and `e2e/97-library.both.spec.ts` test 7b (seven widths).

## Hand test

1. Open a quiz in a hidden unit with a long name and press See as a student. The reason opens
   in a pop-up, and Assign… stays where it was.
2. From a unit, choose Look in the library and open Mole ratios. Add is at the right edge.
