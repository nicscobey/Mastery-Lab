# date-proof-tests: the test calendar runs to June 30 (queue batch A)

Queue batch A, option (a) as decided on Dec 13. Branch `date-proof-tests`,
from `labs-0c` (live). Not pushed, not deployed. Test files only: no app
change.

**Why it's small:** specs 16, 17, 21 and 26 didn't fail because of the
date. Their failures on Dec 13 came from the Mac's load and from running
them alone, without spec 15, which creates the quiz they need. The one
real date risk was **June 12–30**: the test school calendar's last school
day was June 11, so the tests had no school day ahead.

## What changed

- `lib/test/fixtures/school-calendar/make-feed.mjs`: a `last` option (the
  last school day). The default stays June 11, so the saved calendars the
  unit tests read are unchanged (checked byte for byte).
- Specs 23 (`23-school-calendar`, `23-school-calendar-switch`) write
  calendars with school days through **June 30**.
- Spec 23's "a sync that removes a day" uses a plain B day a week ahead,
  or, late in June, the next B day after today. On the last days of June,
  when there's none, it skips and says why.
- Spec 26's "In class next meeting" skips with a reason when no A or B day
  is left (only possible on the last days of June).

## Migrations

None. **Can the database go first?** There's nothing to push.

## Decisions

1. **A skip, not a pass, on the last days of June.** On June 30 the school
   year has no school day left, and the app only reads the current year's
   calendar. No fixture can make "next meeting" exist then. The skip says
   why.

## Checks

Run on `hand-fit`, which holds this branch plus lab files only.

- The fixture: with no options, `make-feed.mjs` writes a file identical
  byte for byte to `ab-days.ics`.
- Spec 23 (all four files): every test passed.
- Spec 26: **this branch's part hasn't run yet.** The "In class next
  meeting" test (and its new skip) comes after "assign to Period 2" and
  "the student's side" in the same serial file, and in all three runs one
  of those failed first, so it never started. Those failures are the
  slow-query problem described in `docs/review/hand-fit.md` (Checks), not
  this change.
- Unit 384/384, DB 311/311 (no database change).
