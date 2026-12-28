# Safari shows a page's outline sooner (Dec 27, 2026)

**Live since Dec 27, 2026** (`66317962`).

Branch `claude/safari-shows-sooner`, on main `15eeea66`. No migration.

Safari draws nothing of a page that's still arriving until it has about 200 letters, or
a picture of 32 by 32. STEMwise's pages start with the menu and an empty outline, which
have less, so Safari stayed white (or on the page before) until the page's data came.
Chrome draws the outline at once.

Now every page starts with one blank picture of 40 by 40 (`app/layout.tsx`). It's part
of the page itself, so nothing more is fetched. It can't be seen or clicked, isn't
printed, and screen readers skip it. The page finishes at the same time as before; only
the wait looks different.

## Numbers

When something first shows, in WebKitGTK 2.52 (it shares Safari's engine), with
200 KB a second and 150 ms for each answer, on a private copy:

| | Before | Now |
| --- | --- | --- |
| Units, class of 150 | 5.2 to 5.6 s | 0.3 s |
| Grades, class of 150 | 4.4 s | 0.3 s |
| Students, class of 150 | 2.3 to 2.7 s | 0.3 s |
| Home, student | 0.9 s | 0.3 s |
| Class, student | 0.8 s | 0.3 s |
| Sign in | 0.4 s | 0.3 s |

About 400 letters of hidden text did the same; a picture is easier to hide from
screen readers and searches on the page. This is for pages opened fresh: a bookmark, a
reload, after signing in. Moving between tabs already showed the outline at once.

## Checks

- New: `e2e/88-shows-sooner.spec.ts`.
- 129 Chromium tests pass: how every page looks at each size, menus, printing, page jumps,
  early typing and observers. The full browser run is left to GitHub and the Mac.
- Not tried in the real Safari app.

## Hand test

In Safari on a Mac or iPhone, open a class and reload the page. The dark menu and the
outline show almost at once, with no small mark in the top left corner.
