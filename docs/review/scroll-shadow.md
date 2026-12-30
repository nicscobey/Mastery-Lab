# One shadow for bars that stay put, and a soft line in switches (Dec 29, 2026)

**Live since Dec 29, 2026, evening** (release 9, `9eccdc85`). Branch `claude/scroll-shadow`, on release 9. No migration; nothing saved or scored
changes. The app can go live by itself, in a release after 9.

Nic asked for both (Dec 29), after liking how the editors' tabs close off when the page scrolls.

## What's built

- **A soft line between two choices that aren't picked** in a switch such as Slides, Handout and
  Answer key. There's none beside the one that is picked. It's in the shared switch, so every one has it.
- **A soft shadow under every bar that stays put, only while the page is under it.** At the top
  of a page nothing has changed.

| Where | The bar |
| --- | --- |
| The assessment, practice, video and hand-in editors | Their tabs (as before) |
| A resource, while editing | Its name and buttons (on a computer) |
| Grades | The table's headings, or the period's bar under them |
| Printing notes, tests, rubrics and groups | The bar with the Print button |
| A quiz or test, for students | The bar with the time and Submit |
| An observer with two or more students | The students to choose from |
| A student's Grades, trying out scores | The "pretend" strip |
| Bringing in a course | The bar with what's chosen |
| Help and News panels, and help on a question | The panel's title |

**Left out, because nothing stays at the top or it already has a shadow:** the class tabs and page
headings (they scroll away), the floating boxes for chosen things in Units, Materials and the admin's
classes, side panels, pop-ups, Salty, and the menu bar on a phone (it scrolls away too). The Notes
page is being redrawn separately.

## How

- `app/ui/over-page.tsx`: `<OverPage />` as the last thing inside a bar, or `useOverPage(bar)`.
  It marks the bar with `data-over-page`; `app/look.css` ("Bars that stay put") draws the shadow outside
  the bar's box, so nothing moves.
- `lib/test/over-page.test.ts` fails if a new bar that stays at the top doesn't use it.
- The line is `.segment::before`.

## Decisions to check

1. The editors' tabs keep their own look: whole boxes, a little white, a line, then the shadow.
   The other bars already have an edge, so they get only the shadow.
2. In Grades the shadow is inside the table, under the headings, or under the period's bar when there's one.
3. A scrolled resource showed half of its way back and Unit box. They're now all the way off, as in
   the other editors.
4. Paper never shows the shadow.

## Checks

- `e2e/89-scroll-shadow.both.spec.ts`, in Chromium and WebKit: a resource, printed notes, Help, Grades, an
  observer's students and a quiz have no shadow at the top, get it when scrolled, and lose it again; on
  those the test measures, the page keeps its size. The switch's line is there only between two unpicked
  choices. Grades, the observer's strip, the quiz and the switch were also tried at phone width.
- With 89-tabs-line, 88-look, 65, 86-observers, 09-grades-widths and 96-wayfinding, on the Mac: 130
  passed, 0 failed. Typecheck, lint of the changed files and the 1,541 unit tests passed.
- **Looked at by no test of its own:** the News panel, help on a question, the "pretend" strip, bringing in a
  course, and printing tests, rubrics and groups. They use the same piece.
- Full checks on `9eccdc85`: GitHub 1,384 passed, 0 failed; the Mac-only set 171 passed, 0 failed.

## Hand test (about 3 minutes)

1. Open Notes with slides. Between Handout and Answer key there's a soft line. Choose Handout: no
   line touches it.
2. Open a resource with a lot in it and scroll. A soft shadow comes under the bar with its name.
   Scroll back up: it's gone.
3. Open Grades for a full class and scroll inside the table. The shadow is under the period's bar.
4. As a student on a phone, start a quiz and scroll. The shadow is under the bar with the time.
