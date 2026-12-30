# Tabs that meet the line, and close off when the page scrolls (Dec 28, 2026)

**Live since Dec 29, 2026** (release 8, `394838da`). Branch `claude/tabs-meet-the-line`, on `claude/release-after-next` (`00946ce9`).
No migration, nothing saved or scored changes. The app can go live by itself.

Nic picked A and 2 from drawings (Dec 28).

## What's built

- **A class's tabs reach the line under them** (A). They stopped 3 pixels above it, so a strip of
  gray showed, even under the open tab. Teachers, helpers, students and observers share the bar, so
  it's the same for all of them. The bar is 4 pixels shorter with a mouse. On a phone the tabs
  are one button, and nothing changed.
- **An editor's tabs are closed off once the page is under them** (2): each tab is a whole box, then
  a little white, a line and a soft shadow. At the top of the page they look as they did. The
  assessment, practice, video and hand-in editors share it.

## How

- `app/look.css`: `.class-strip` takes its height from its tabs. Its open tab is painted two
  pixels past the line, because at 90% zoom the two rounded apart and a faint line showed.
- `app/ui/builder-shell.tsx` marks the tabs with `data-over-page` while the page is under them; no
  browser-wide way to ask that in CSS exists yet. The look is drawn outside the tabs' box, so
  nothing on the page moves when it changes.

## Decisions to check

1. The soft shadow and the white under the tabs cover 15 pixels of the page while it's scrolled.
2. Paper never shows the closed-off look.

## Checks

- `e2e/89-tabs-line.both.spec.ts`, in Chromium and WebKit, reads the pixels: the open tab is white
  down into the page at 90, 100, 110, 125, 150, 175 and 200% for a teacher, a student and an
  observer; and each of the four editors (two have four steps) closes off when scrolled, keeps its
  height, and goes back at the top, on a computer, at 200% and on a phone. 26 passed, 0 failed.
  An everyday run tries three zooms; `TABS_ZOOMS=1` tries all seven.
- The neighbors, on the Mac: 01, 26, 31, 42, 88-look and 96 passed, but for one test below.
  Typecheck, lint of the changed files and the 1,505 unit tests passed.
- **Not run: the full browser suite, the cloud checks and the database tests.**

## Also fixed here

- **A class's menu on a phone, in Safari.** Pressing a page's name closed the menu and opened nothing.
  Safari takes the focus away before the press counts, and the menu closed when it lost the focus. Now it
  closes only when the keyboard moves on to something outside it (`movedOn` in `app/ui/menu.tsx`). It's
  **on the live site now**. In Safari on an iPhone 17 Pro simulator (iOS 26.1), a small copy of the old menu
  ignored the tap and a copy of the new one took it. Not tried on a real iPhone.
- **The Grades filters** close the same way and already allowed for this, so they use the same check now.
  In Safari, Escape did nothing there after a tick; it closes them again. The other menus close on a
  press or the focus landing elsewhere, which this doesn't touch.
- **A scrolled editor's way back and Unit box** were cut in half at the top on a computer. Now they're all
  the way off, and the name is the first thing in view.
- Tests: `96-wayfinding` presses, Escapes and presses elsewhere in the menu as a teacher, a student and an
  observer, and ticks a filter; `89-tabs-line` checks the row is gone. Both in Chromium and WebKit.
  With 09, 26, 31 and 88-look: 131 passed, 0 failed. No full suite, cloud or database run.

## Hand test (about 3 minutes, on the live site)

1. As a teacher, open a class on a computer. The open tab runs into the white page, with no gray
   under it. Press two other tabs: the same.
2. As a student (See as a student works), open the class. The same.
3. Zoom the browser out to 90% and in to 125%. No line shows under the open tab.
4. Open an assessment with several questions. At the top, the tabs look as before.
5. Scroll down slowly. The tabs close off, with a line and a soft shadow, and nothing jumps.
6. Scroll back up. The open tab joins the page again.
7. Do steps 4 to 6 on a phone, in Safari.
8. On an iPhone, open a class, press the button with the page's name, then Grades. Grades opens.
