# Test alerts that pop up, and links in Key dates (Dec 28, 2026)

**Live since Dec 29, 2026** (release 8, `394838da`). Branch `claude/key-date-links`, on `claude/evening-day-test`. No migration.

**Test alerts** (Profile, the live view, and after a first assign):

1. **A second test alert didn't pop up in Chrome.** Every one had the same tag, so Chrome swapped the
   first for the next one quietly. Each now stands by itself. Alerts about students weren't affected.
2. **"No" to "Did you see it?" left nothing to press.** The help now has **Send a test alert again**
   right under it, and **Not now**.
3. The help shows the steps for the teacher's own computer, Mac or Windows. On anything else it shows both.
   New for a Mac: the alert style, and sharing the screen or a projector.
4. Every other answer has a next step too: a blocked browser says "still blocked" after Try again, a
   browser that refuses an alert opens the help, and one that can't show them says so.

**Key dates** on a student's Overview: a quiz's, test's or lab's name opens its own page. Before it
opens, a quiz's page says when it does. A lab that isn't open yet stays plain: its page would only
say to ask the teacher. The teacher's own dates have no page. Observers can't open a student's quiz or
lab, so theirs stay plain. Names in Up next, and on the teacher's own Overview tab, are now underlined too.

## Checked

`e2e/85-test-alerts.both.spec.ts` (new) and `e2e/88-class-overview.both.spec.ts`, in Chromium and WebKit.
The browser's notifications are stood in for: a real one on a Mac is the hand test.

## Hand test

1. In Chrome on the Mac, open your Profile page and press **Send a test alert**. Press **No**, then
   **Send a test alert again**. Does a second alert pop up?
2. Press **See as a student** from a class, open Overview, and press a quiz's name under Key dates.
