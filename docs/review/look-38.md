# Look 38: navy frame, white pages, green lines (Dec 22)

Branch `claude/project-thread-gg6uio`, on top of the size fixes
(`look-sizes.md`). **No migrations.** The code can go live by itself.

## What's built

- **Colors:** navy only for the menu, the top of each page and main buttons.
  Panels, tables, units and pop-ups are white and gray with thin lines. Green
  lines mark the open tab, the current menu item and class, table headings,
  week headings and pop-up titles; a switch that's on is green.
- **The slim menu** on computers: 92 px, an icon above each word. My Classes
  (Classes for students) opens the class list beside it. The name at the
  bottom opens Your profile and Sign out.
- **Page tops** are shorter: the class's name, with its details on the same
  line, then the tabs.
- **Sign-in** is a white page under a slim navy bar.

## Decisions

1. "← My Classes" above a class's name is gone: the menu's class list has
   "See all classes", and on a phone the menu lists the classes.
2. Small gray text is a little darker than in the mockup, because Nic found
   gray text too light in the last look.
3. Sizes stay as in the size fixes, except the page name (22 px, as drawn).
4. The class list takes at most the height of the screen, then scrolls. Long
   class names wrap instead of being cut off.
5. "Group by period" is now a switch.
6. Printing and the 3D labs' own colors are unchanged.
7. Rows in a unit touch now. A drop within a few pixels of where two rows meet
   goes between them, and the gold line shows over the row below.
8. Student view keeps its magenta bar and frame; the slim menu and its lists
   stop above the bar.

## Not in the mockups, so look at these first

Week by week, the builders, admin, parent and sign-in pages, messages, a
phone held sideways, the open phone menu, and the menu behind your name.

## Checks

Merged with `main` as of student view. No migrations, so there is no database
step. The full suite runs on GitHub and the Mac-only tests on the Mac, both on
the branch's last commit. New tests: the menu's lists, the gradebook heading
menu, student view with a list open, and the gold line over the next row.
The two labs' saved start card pictures are new: same card, 140 px wider and
13 px taller, because the menu is slimmer and the page top shorter.

## Hand test

1. Press **My Classes** in the menu. The classes open beside it and the page
   doesn't move. Press outside: the list closes.
2. Press your name at the bottom. You see Your profile and Sign out.
3. Open **Units** and **Grades**. Is it light enough now, and easy to read?
4. Open an assessment, change a setting, and open any pop-up.
5. As a student, start practice and answer one question.
6. On your phone, open the menu, then a class. Turn the phone sideways.
