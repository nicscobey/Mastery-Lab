# plain-errors: every error says what to do

Branch `plain-errors`, from `lab-steps` (not live yet). Not deployed. **No
database change.**

**Before:** about 30 actions could end in "Something went wrong" or "Invalid
request." Others showed the database's own sentence, such as "Objective ids
must be non-null and distinct."

**Now** one file (`lib/db-errors.ts`) writes every one of these:

| What happened | What it says |
| --- | --- |
| No connection, or a surprise | That didn't go through. Check your connection, then try again. |
| An old tab, or something since removed | This page is out of date. Reload it, then try again. |
| Not yours, or removed | You can't do that here. It may have been removed, or you may be signed in to another account. Reload the page to check. |
| Signed out in another tab | You've been signed out. Sign in again, then try again. |
| STEMwise is slow | STEMwise is busy right now. Wait a moment, then try again. |
| Something you can fix | The fix, such as "This practice is archived. Unarchive it first." |

Also:

- **Sign in** no longer says "Incorrect email or password" when the real
  problem is the connection, or too many tries.
- **Sign up** says what to change, in place of the sign-in service's text.
- **Pages that fail to load** say so and offer "Try again", with the menu
  still there. Before, only class pages did.
- **Pages that don't exist** have a way back to Home.
- A student's page no longer says "Tests are coming in a later update."

## Decisions

1. **"Not yours" and "removed" share one message,** so nobody can use it to
   find out what exists in someone else's class.
2. **Pages that save as you type** offer Retry only when trying again could
   help (connection, or busy).
3. A new test reads every message the database can raise, from all the
   migrations, and fails if one would reach the screen in developer words.

## Checks

All run on this branch on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 471 passed, with the golden runs. Database tests: 356 passed.
- Browser tests: 314 passed and 3 failed in the full run, in Chromium and
  WebKit. None of the 3 was a bug in the app. Two looked for the sentence this
  work removed ("Tests are coming in a later update"). The third counted on a
  draft practice not being made by an earlier test. After fixing the tests, all
  three files passed (40 tests), with the one test that had been skipped after
  a failure.

## Hand test

1. Open a practice, turn off Wi-Fi, and change its name. It should say it
   couldn't save and to check your connection. Turn Wi-Fi on and retry.
2. Sign out, turn off Wi-Fi, and try to sign in. It shouldn't blame your
   password.
3. Change a few letters in a class page's address. You should see "This page
   could not be found" with a link to Home.
