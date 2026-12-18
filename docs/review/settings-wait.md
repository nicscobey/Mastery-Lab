# settings-wait: assessment and practice pages wait until they can save

Your answer 5 from this morning. Branch `settings-wait`, from
`canvas-course-import` (not live yet). Not deployed. **No database change.**

**Before:** an assessment's or practice's page shows before it can save. A
click in that moment did nothing, and nothing said why.

**Now** they do what class settings does: until the page can save, its boxes,
switches, tabs and buttons wait. They can't be used, and the label says
"Getting ready…". Links still work. If the page never gets ready, after 8
seconds it says to reload. On a normal computer this is too short to notice.

## Decisions

1. **The whole page waits,** not only the Settings tab: Questions or Skills,
   Periods & dates, the name and the menu save the same way.
2. **The save label keeps one width,** so the top of the page doesn't shift
   when it changes from "Getting ready…" to "Saved automatically". A test
   caught this on a draft practice.

## Checks

All run on `drop-ab-columns`, which includes this branch, on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 460 passed. Database tests: 356 passed.
- Browser tests: 318 passed, none failed, in Chromium and WebKit. 18 are
  skipped in WebKit on purpose: they need Chromium to slow the page down or
  measure jumps.

## Hand test

1. Open a practice, then an assessment, and reload each a few times. Nothing
   should flicker or jump.
2. Reload, and click the Settings tab as fast as you can. It should open, or
   clearly still be waiting.
