# settings-early-clicks: no click on class settings is silently lost

Queue D2. Branch `settings-early-clicks`, from `density-speed` (not live yet).
Not deployed. **No database change.**

**The problem:** the class settings page shows before it can save. A click in
that moment did nothing: the switch didn't move, and nothing said why (seen
once, in spec 24 on 2026-12-16).

**Now:** until the page can save, its controls wait. They're dimmed, they
can't be clicked or typed in, and the note at the top says "Getting ready…".
Then it says "✓ Saved automatically", as before. On a normal computer this
should be too short to notice.

**If the page never gets ready** (a dropped connection), after 8 seconds it
says: "This page is taking a while to get ready. If nothing changes, reload
it."

## Decisions

1. **Wait, rather than save the early click.** Replaying a click later could
   change a setting after the teacher had moved on.
2. **The links still work while it waits:** the class tabs, Manage periods and
   School calendar.
3. **Only class settings.** The settings on an assessment, a practice and its
   skills save the same way and don't wait yet. Suggested under "Waiting for
   you" in `docs/review/README.md`.

## Checks

- Typecheck, lint and production build clean. Unit 427/427. Database suite
  326/326.
- New `e2e/43-early-clicks.both.spec.ts` holds the page's scripts back on
  purpose: the controls wait and say so, a click after that saves, a click
  straight after a reload saves (4 times in a row), and the message shows if
  the page never gets ready, at phone width too.
- Class settings joins the pages checked for jumping (spec 42). It holds still.
- Browser, full run, Chromium and WebKit: 290 passed, 0 failed, 15 skipped on
  purpose. Spec 24 passed.
- Before that, in a first run of only the related specs, one new test failed
  in WebKit. With the scripts held back, WebKit doesn't show the controls at
  all, so there's nothing to click early. That test now runs in Chromium only.

## Hand test

1. Open a class → Settings, and reload it a few times. Do you notice
   anything flicker or dim? It should feel the same as before.
2. Reload, and click "Weight the categories" as fast as you can. Either it
   moves and saves, or it's clearly still waiting.
