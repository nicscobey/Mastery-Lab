# Slimmer sizes on every page (Nic, Dec 23)

Branch `claude/slimmer-sizes`, on top of `save-changes` (`1f3adb5`), with
`claude/question-types` (`f0a507b`) merged in. Nic picked
"A: Slimmer" from the before and after page on Dec 23. The sizes add no migrations; the merged
branch has one (`20270412120000`, database first). The sizes are in `docs/ux-principles.md` §11.

| With a mouse | Before | Now |
| --- | --- | --- |
| Page name | 22 px | 20 px |
| Panel title | 16 px | 15 px |
| Class tabs | 46 px high | 38 px |
| Buttons and boxes | 38 px | 34 px |
| Small buttons, filters | 32 px | 30 px |
| Left menu | 92 px wide | 80 px |
| Space between panels | 24 to 32 px | 16 px |
| Normal text | 14 px | 14 px |

- **Touch screens** keep full-size buttons and tabs (44 px).
- **Practice and assessments** keep their big text and answers while a student works.
- Colors, tab style, navy unit bars and striped tables are the same.

## Fixed along the way

- The gold keyboard outline on the class tabs and on List / Week by week was cut
  off. It now sits inside the tab.
- In Grades, a class grade with no scores says "None yet", as its label for
  screen readers does. A cell with a second line ("0 of 2 skills") reads the same
  as it looks.
- On Units, the **+ New** menu could open partly under the left menu when the
  filters filled the line. **Select** and **+ New** now stay at the right.

## Decisions to look at

1. **The Save changes bar** gets the new sizes too.
2. **Tabs inside a page** (Settings, adding questions) went up from 40 to 44 px on a
   touch screen, like every other tab.

## Checks

Run in the cloud, Chromium only.

- **Accessibility** (axe, WCAG 2.2 AA) on 8 pages, each at computer size, 200% and
  400% zoom, and on a phone: no problems, nothing scrolls sideways, nothing is cut
  off with wider text spacing, and no text is under 13 px.
- **Every browser test the cloud can run,** on the sizes alone: 532 pass, 1 failed.
  Class settings moved up 16 px as it loaded on a slow computer. Fixed.
- **With `claude/question-types` merged in:** typecheck, lint, 951 unit tests (one
  more needs the internet), and 132 browser tests: that fix, number answers, fill
  in the blanks, Grades, the look, student view and dragging.
- `94-units-drag`: the test pressed on a unit, then scrolled the page, so the drag
  never started. It now scrolls first, and still checks the same order.
- `88-look`: tabs are checked at 38 px instead of 46, and there are new checks for the
  sizes, touch screens, the keyboard outline and the **+ New** menu.

- **The labs' start cards** (spec 40) are photographed again: the slimmer menu makes the
  page 12 px wider and 14 px taller. The bench and notebook pictures still match.

**Live Dec 23, 2026** (`e757020`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51429232380) passed
(browser, Chromium and WebKit: 688 passed, 0 failed; database 747; unit 952), and Mac-only
66 passed, 0 failed. Lane b was rerun once: a slow
download of system packages had used up its 30 minutes before any test started. After Save
changes, the browser tests now wait for the page to fetch itself again (`e2e/helpers.ts`).

## Hand test

1. On a computer, open a class. More fits, and the words are easy to read.
2. Go through the tabs: Units, Students, Grades, Settings. Nothing looks cramped or cut off.
3. On Units, press **+ New**: the whole menu shows.
4. Press Tab until you're on the class tabs: a full gold ring, on all four sides.
5. Zoom the browser to 200%: nothing is cut off, and nothing scrolls sideways.
6. Change the name of a practice students can open: the yellow bar at the bottom fits.
7. On your phone, open the same class: buttons and tabs are easy to tap.
8. As a student, open a practice: the question and answers are as big as before.
