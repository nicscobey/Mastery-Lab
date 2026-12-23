# Sizes, gray text and scrolling (Nic's test of the new look, Dec 22)

Branch `claude/project-thread-gg6uio`. **No migrations.** The code can go
live by itself.

## What Nic saw, and what changed

- **"A little too big or spaced out."** It had grown. Measured against the
  version before the new look, pages were up to 16% longer on a computer
  (Units) and up to 22% longer on a phone. Everything had grown a little:

  | | Before | New look | Now |
  |---|---|---|---|
  | Normal text | 14 px | 15 | 14 |
  | Small text | 12 px | 13 | 13 (easier to read) |
  | Page name | 24 px | 30 | 26 |
  | Panel title | 16 px | 18 to 20 | 16 |
  | Buttons, boxes | 38 px high | 44 | 38 with a mouse, 44 on a touch screen |
  | Small buttons | 30 px high | 36 | 32 with a mouse |
  | Tick boxes | 18 px | 22 | 18 |

- **Gray text** is darker everywhere, small text above all.
- **List/Calendar** on the navy bar has a white outline, and what's chosen is
  white. **Plain look**'s tick box is white on blue.
- **Scrolling while editing an assessment:** the tabs used to slide under the
  top, which is the same blue, so the page seemed to jump. Now the name and
  the tabs stay in view together. On a phone only the tabs stay; the top used
  to cover a third of the screen. Practice, videos and hand-ins use the same
  top; a resource's top scrolls with the page on a phone.

## Decisions

1. Choosing a tab partway down a page opens it at its start.
2. The thin light line at the top corners of navy panels isn't fixed: the
   next look has no navy panel bars.
3. The look test (`e2e/88`) now gives a page up to 5 seconds to settle after
   changing size. On a busy Mac it measured practice while Salty was still
   moving from beside the question to under it, and reported "Not quite…" as
   running off the side. A real problem is still there after 5 seconds, so it
   still fails.

## Checks

New test in `e2e/88`: every tab is whole and uncovered at each step of a
scroll, on a computer and a phone. Specs 26, 65 and 88 pass on the Mac (72
passed). The first full run on GitHub found the More menu
opening under the tabs, a fault of the scrolling fix; it now opens over them,
with a test. The full run on GitHub and the Mac-only tests must be green on the
final commit before it goes live.

## Hand test

1. Open an assessment's **Settings** and scroll slowly down and up. The name
   and tabs stay put; nothing jumps.
2. Do the same on your phone. The tabs stay at the top.
3. Open **Units** and **Grades**. Is the spacing right now?
4. Is the small gray text dark enough?
