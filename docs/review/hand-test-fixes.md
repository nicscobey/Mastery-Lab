# Review: two fixes from the Dec 21 hand test of the live site

Branch `hand-test-fixes`, from `main` at `90e5971`. Nic approved fixing both
bugs on Dec 21. **No migration**, so there is no database step: the code can
go live on its own. Not pushed.

## 1. A picture added inside a bulleted list vanished

**Seen:** with the cursor in a bulleted list, adding a picture showed "Saved",
but it was gone after a reload.

**Cause:** when text is saved, STEMwise cleans it and keeps only what is
allowed. For a list item it kept only words and nested lists, so a picture
in the item was dropped.

**Now:** a list item keeps pictures, files, videos and math blocks, and also
tables, colored boxes, quotes, dividers, columns and "show more" sections, in
the place they were put. This holds for bulleted, numbered and checklist
items. (`lib/rich-text-levels.ts`)

A picture lost this way before the fix can't be brought back by it: add it
again.

## 2. The Units page froze on a big class

**Seen:** the class imported from a Canvas course (37 units) froze for about
12 seconds each time Units opened.

**Cause:** every unit's "+ Add to unit" menu held a list of every item in the
class, open or not: about 45,000 lines.

**Now:** the list is made only while that menu is open. Each row's "Move to…"
menu fills in when the pointer or keyboard reaches it, because opening every
unit would have caused the same freeze again. (`app/ui/units-board.tsx`)

## Also fixed

- The Picture panel no longer says "Uploading comes later" (it works now).
- The Canvas course import no longer says pictures, videos and documents
  can't come over: pictures and files do.
- In a checklist students see, a picture goes under the words, not beside
  them.

## Decisions

1. **Tables, boxes, quotes and the like in list items are kept too**, not
   only pictures: they lost their shape in the same way.
2. **Text after a nested list stays after it.** Before, saving moved it above
   the list.
3. **Saved text already in the database isn't touched**, and no scores or
   attempts are read differently.

## Self-review

- No new table, function or permission. The cleaning rules for what each
  level allows are the same; pictures and files are still kept by id only and
  checked the same way, in a list item as anywhere else.
- Files used in a list item count as used, so the clean-up of unused files
  leaves them alone (tested).

## Tests

- Unit: `lib/test/content-files.test.ts` (5 new tests): each kind of block in
  bulleted, numbered, checklist and deeply nested items; saving twice changes
  nothing; what lower levels show instead.
- Browser `64-content-files` (Chromium and WebKit): a picture added in a
  bulleted list is there after a reload, and the student sees it.
- Browser `44-long-lists`: a 248-row class draws none of the long menus until
  they're used, and both menus still move things.
- Browser `02-units`: three steps now put the focus on "Move to…" before
  picking, as a person does. What they check is unchanged.

## Checks

- Typecheck, lint: pass. Unit tests: 770 pass.
- DB suite: 604 of 605 passed; one gradebook test ("a student who joined
  after the deadline has no row") got a score of 0 instead of 100 while the
  computer was heavily loaded. Rerun once: its whole file passes (14 of 14).
  This branch changes nothing in the database.
- Full browser suite (Chromium and WebKit), run more than once because the
  computer was overloaded by other work:
  - Run 1: stopped part way. Tests timed out while three other branches'
    checks ran at the same time.
  - Run 2: 540 passed, 3 failed, 18 skipped. The three were speed tests just
    over their limits: `41-lab-speed` titration (longest freeze 1.8 s, limit
    1.5 s) and density (29.5 frames a second, limit 30), and
    `55-grader-speed` (first page 1.13 s, limit 1 s). Those two files, rerun
    once on a quieter computer: 8 of 8 passed. This branch changes neither
    the labs nor the grader.
  - Run 3: stopped after 8 minutes; another branch's database tests were
    running and a page load timed out (`15-test-builder`, which passed in
    run 2).
  - So this branch has had no full run with 0 failures of its own. It goes
    live in the shared release branch, whose full run must have 0 failures.

## Hand test

1. As Ms. Rivera, open the "TEST Canvas import Chemistry" class and press
   Units. It should open in a second or two, without freezing.
2. Open a few units. In one, press "+ Add to unit" and look at "Move here
   from elsewhere": it should list the class's items. Move one, and see it
   arrive.
3. On a row, use "Move to…" to send it to another unit. It should go there.
4. Open "TEST hand-in: moles worksheet". In the instructions, click inside
   the bulleted list and add a picture. It should appear under that bullet.
5. Reload. The picture should still be there.
6. As Avery, open the same hand-in. The picture should be under its bullet.
