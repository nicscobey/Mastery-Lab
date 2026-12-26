# Admin, Classes: a choice made right after a search (Dec 26, 2026)

**Live since Dec 26, 2026** (`a4140368`).

Branch `claude/canceled-changes`, second commit. No migration. Code only.

## What was wrong

Search for a class, press **Change** in the Meets column, and pick an answer
within about half a second. If the search's new list came in between pressing
the mouse button and letting it go, Safari's engine sent the second half of the
click to the page behind the pop-up, because the page had just become much
shorter. The answer stayed as it was. Also, a row the search was about to
remove took its open pop-up with it, in any browser.

## What it does now

What a row opens (**Change**, **Reopen**, **Add a teacher**, **Remove**), and
**Choose a teacher**, waits until the list has caught up with the search: gray
for a moment, like other controls that aren't ready (`settled` in
`app/ui/admin/use-list-search.ts`). Typing, the filters and the checkboxes
don't wait.

## Checks

- The cause was seen in WebKitGTK 2.52 (a relative of Safari's engine, not Safari
  itself), with a long list and clicks timed around the refresh: 1 of 45 lost
  before. With the fix the pop-up can't open until the refresh is over: 40 of 40 kept.
- New test 1b in `86-admin-classes`, on a slow connection. `91-semesters` is
  unchanged. Chromium: specs 86 (three), 91 and 95, 37 passed, 0 failed.
  Typecheck and lint pass.
- **Not run yet:** Playwright's WebKit and the full suite, on GitHub.

## Hand test

1. Admin, Classes: type part of a class's name. The list's **Change** links go
   gray for a moment, then come back. Does that look right?
