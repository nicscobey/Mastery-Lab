# Saves whose answer got lost, typing before the page is ready, and small fixes (Dec 26, 2026)

**Live since Dec 26, 2026** (`36a1a272`).

Branch `claude/live-site-fixes-3`, on main (d5c979df). No migration, no scoring change.

## What was wrong, and what it does now

**A lost answer.** When the connection drops at the wrong moment, a save goes through and
only its answer is lost. The page then couldn't tell its own save from someone else's.

1. **It asked "changed in another window" about the teacher's own typing**: in resources, the
   syllabus, notes, instructions, rubrics, scores and written answers. The page now
   remembers what it sent without an answer, and takes that as its own. A real change by
   someone else still asks.
2. **A new grade category could be left there twice** ("Lost one" and "Lost one more"). It's
   one now. Categories no longer say another window changed them when none did.
3. **Try again could make a second copy**, and the pop-up said "Nothing here is saved yet"
   when it might be. Sending the very same thing again now finds what the first try made:
   questions, passages, skills, units and periods. Class news posted again shows once. It
   has to be that very thing (`lib/sent-before.ts`): made after the first try was sent, with
   the same words, choices, right answers and periods. Anything else is made as new, so an
   older thing with the same title is never touched.
4. **A draft assessment's points could show a number that wasn't saved**, beside "Saved
   automatically". They go back, and a message says so. The same for "Can students still
   see the questions" in a class's settings.
5. **The grader showed "Failed to fetch".** It says to check the connection.

**Other fixes.**

6. **Words typed on a slow page could disappear.** A page shows before its code has
   loaded, and its boxes can already be typed in. Those words weren't searched or saved,
   and the box went empty the next time the page drew it. A choice in a menu or a tick
   had the same trouble. Now whatever was typed, chosen or ticked that early counts as
   soon as the page is ready, on every page (`app/ui/early-typing.tsx`).
7. **The small numbers in formulas were very hard to read** (CH₄, cm³, 10⁻³). The site's
   font didn't have most of them, so the computer drew its own tiny ones. They're from
   the same font now, a third larger, everywhere (`app/fonts`, 3 KB).
8. **A group hand-in's Results** listed students with no sign of their group until someone
   handed in. Each student's group shows from the start, and groups are listed together.
9. **Find:** typing a student's name brings Students first, above a note about them.
10. **Unit work said "0 of 2 skills" where Overview said "0 of 3".** Both were right:
   Overview counts every skill in the unit, Unit work the ones in the work given so far.
   Unit work now says "2 skills in this work".

Left as it is: a lesson or lab a student has started is in both My work and Keep
practicing on Home. That's the design (`docs/home-news-design.md` §5).

## Good to know

Changed after the connection dropped and then sent, a new question or unit is a different
thing, so the first one stays too: look in the list before sending it again.

Item 6 uses two names React keeps on the page's elements. If a React update renames
them, boxes go back to how they were before, and `e2e/85-early-typing` fails. A button
pressed before the page is ready still does nothing.

Safari doesn't draw a page with little text on it while any of its code is on its way, so
there it's mostly pages with more text that can be typed in early. Words typed that early
were lost in Safari's engine too, and now stay.

## Checks

In the cloud container, in Chromium, 3D labs left out:

- Items 6 to 10, before the lost answers were added: 132 files, 715 tests, all pass.
- Everything together: the 52 files these changes touch, 317 tests, all pass. The finished
  version again on 10 of them: 68 of 68.
- New: `e2e/85-lost-reply` (10 tests), one in `e2e/82-typed-and-paper-answers`,
  `e2e/85-early-typing`, and unit tests for categories and Find. The tests for lost
  answers and the early typing one fail on the code before this.
- A retest found that Try again could take an older question, post or passage with the same
  title for the first try, when the first try never arrived. Fixed in the second commit;
  tests 4, 6 and 10 cover it. On that version, the 34 files it
  touches: 227 tests, all pass.
- The tests for every kind of question also ran with each new question's answer lost on
  purpose: 24 of 24 pass, and no second copy in the database.
- Unit tests: 811 of 812. The other needs a network the container doesn't have. Types and
  lint are clean.
- `e2e/85-early-typing` in Safari's engine (Playwright's WebKit) and in Chromium: passes, 6 and
  5 times in a row. It held the page's code back, which in Safari's engine shows nothing;
  now the code arrives and starts late. Only the test changed.
- Not run here: the rest in Safari, the 3D labs, Mac-only tests. Try again on a new period was tried by hand
  in the retest; it has no test of its own.

## Hand test

1. In Chrome, open a class's Materials, press reload, and type in the Find box right away.
   The words stay and results appear.
2. Open a question with CH₄ in it. The 4 is easy to read.
3. Make a hand-in "One for each group", assign it, and open Results. Each student's table
   is under their name.
4. Open a draft assessment, turn Wi-Fi off, and change a question's points. They go back and a
   message says so. Turn Wi-Fi on and change them again: they stay after a reload.
