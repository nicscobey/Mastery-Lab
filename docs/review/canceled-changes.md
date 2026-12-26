# Canceled changes stay canceled (Dec 26, 2026)

**Live since Dec 26, 2026** (`a4140368`).

Branch `claude/canceled-changes`, from main `d84ecd5e`. No migration, nothing
about scores. Code only, so it can go live with any release.

## What was wrong

A teacher's unsaved changes are kept on the server in case the browser closes.
**Cancel** took them off the page first and cleared that copy afterwards (0.7
seconds later, or on the way out). A reload in between stopped the clearing, and
the page offered the canceled changes again. Students never saw them.

## What it does now (`app/ui/save-changes.tsx`)

- **Cancel clears the kept copy first**, then takes the changes off the page or
  leaves it. The button says "Canceling…" for that moment. "Cancel just that one"
  works the same way.
- Changes made and canceled before any copy was sent cancel at once, as before.
- A copy still on its way when Cancel is pressed is waited for, then cleared.
- **No connection:** the pop-up says "Couldn't reach STEMwise, so nothing was
  canceled. Check your connection, then try again." The changes stay on the page.
- A change put back by hand clears its copy at once instead of after 0.7 seconds.
  Reloading within that same instant could still bring it back; nothing asks
  there, so there is nothing to wait on.

## Checks

- `81-save-changes` has two new tests: one slows the connection to 1.5 seconds and
  reloads right after Cancel (on the page, with a copy on its way, on the way out,
  and with no connection); one uses the browser's Back button. The existing tests
  are unchanged.
- The old code fails the reload test (the canceled change came back); the new code
  passes. Chromium only: specs 56, 81, 82 and 87, the ones that use this bar, 88
  passed, 0 failed. Typecheck and lint pass; 1,283 of 1,284 unit tests, and the
  other (`safe-fetch.test.ts`) can't run in this container (no network).
- "Cancel just that one" and putting a change back by hand have no test of their own.
- **Not run yet:** WebKit (Safari's engine), where this first showed, and the full
  suite. Both run on GitHub once the branch is pushed. Mac-only tests before a deploy.

## Hand test

1. Open a quiz students can open, change a setting, wait two seconds, press
   **Cancel 1 change** and confirm. The bar goes away; it shouldn't feel slow.
2. Reload right away. The setting is as students see it and no bar shows.
