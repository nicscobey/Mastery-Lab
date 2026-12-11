# Calendar: bell times by weekday, any school's kinds of day (2026-12-10)

Branch `calendar-weekday-times`, from main `2e0df21` (live). Design:
`docs/due-days-design.md` §2.2–2.4 (updated).

## What changed

1. **Bell times by weekday.** A kind of day has "Every weekday" times and
   optional sets for some weekdays (one set can cover several, e.g. Mon &
   Fri). A date uses its kind of day's set for that weekday, else "Every
   weekday". `private.day_times` does this, and `private.period_meeting` uses
   it, so "Next class", due times and the calendar-change preview all follow
   the same rule.
2. **The editor** ("Set times" / "Edit times"):
   - "Every weekday", then "+ Different times on…" with weekday checkboxes.
     Weekdays another set already has are disabled.
   - Each set has Paste, "Copy from…" (any kind of day and any of its sets:
     "Day A · Mon & Fri"), "Reverse the order" (the same slots, the periods
     the other way round), Save and "Remove these times".
   - The kind-of-day row shows its sets ("Mon & Fri · Wed").
3. **A period meets on a date only if that date's times include it.** This
   was already so, and is now per weekday.
4. **No Day A / Day B in the code.**
   - A title "<kind of day> - <anything>" has that kind of day as its parent:
     the longest one it starts with, followed by " - ". It borrows the
     parent's times for that weekday until it has its own, and is flagged.
   - Timed events count when their title is one of the calendar's kinds of
     day, a "Day <word>" title the feed names, or "<one of those> - …".
   - Badges use a short label ("A", "3", "R").
   - The linking list reads "Period 2 · Day B · 8:00 AM–8:50 AM" (was "B
     days").
   - Gone: `private.day_title_base`, `guess_period_meets`,
     `next_day_type_color` (which had 'Day A'/'Day B' written in),
     `dayTitleBase` and the A/B guess.
5. **Fixtures for very different schools** (DB tests,
   `supabase/tests/school-schedules.test.mjs`). Each checks every period's
   start and end on sample dates:
   - the same day every day (by hand);
   - a 6-day rotation that skips Thanksgiving
     (`lib/test/fixtures/school-calendar/rotation-6-day.ics`), with "Day 3 -
     Minimum Day" borrowing, then with its own times;
   - odd/even block days (`odd-even.ics`): the teacher counts "Odd Day" and
     "Even Day", and "Even Day - Late Start" borrows Even Day;
   - Pacifica Christian's real timed feed, with the given Day A (Mon & Fri,
     Wed) and Day B (Tue, Thu, Fri) times. "Day A - Late Start" has its own
     Wednesday times (made-up test values) and borrows Day A's on a Monday.
     "Day B - Thanksgiving Potluck" and "Day B - Pep Rally" borrow Day B's
     Friday times.

## Decisions

- **Migration** (shown and approved 2026-12-10):
  `supabase/migrations/20261220140000_mastery_lab_weekday_times.sql`.
  Applied locally 2026-12-10 (not recorded in schema_migrations, as before).
  - Existing times become each kind of day's "Every weekday" set.
  - `day_types.base` and `school_periods.meets` stay, unused, so the code live
    during the deploy keeps working. A later migration drops them (roadmap,
    New ideas 2026-12-10 #4).
- **A kind of day with its own sets, on a weekday none covers**, borrows its
  parent's times for that weekday (flagged), rather than "no class". A
  late-start day on an unexpected weekday still has classes, and the flag
  says the times are borrowed.
- **A set saved with no rows** means no period meets on those weekdays.
  Removing every set makes the kind of day "Times not set" again.
- **The calendar dot:** kinds with a parent get a color; kinds of their own
  ("Day A", "Day 3", "Red", "Regular") show a short label. Before, every
  title but "Day A"/"Day B" got a color.
- **Timed events titled with a kind that isn't "Day …"** ("Red") count only
  once the teacher has that kind of day. Timed events aren't in "Other
  events" yet, so the teacher adds it by hand (roadmap, New ideas
  2026-12-10 #3).
- Phone width: the editor's sets are `min-w-0` with the table in its own
  scroll box (a fieldset defaults to `min-width: min-content`). The browser
  spec checks a 390 px width.

## Tests

- Unit (`lib/test/school-calendar.test.ts`):
  - parents of any kind ("Day 3 - Minimum Day", "Red - Late Start", "Odd
    Day - Late Start");
  - short labels;
  - timed events matched by the calendar's kinds or a "Day <word>" in the
    feed;
  - `timesOn` (weekday set, every weekday, borrowing, an empty set);
  - "Reverse the order".
- DB: `school-schedules.test.mjs` (the four schools, time-set rules, copying
  last year, another teacher refused). `school-calendar.test.mjs` and
  `catalog.test.mjs` are updated for parents and the new table and RPC.
- Browser: `e2e/23-school-calendar-weekdays.spec.ts` covers Mon & Fri by
  paste, then Wed copied from "Day A · Mon & Fri" and reversed, saved,
  reloaded, at phone width. `e2e/23-school-calendar.spec.ts` now expects
  "Period 2 · Day B".

## Results

After the migration was applied locally (2026-12-10):

- tsc and lint clean
- unit: 270/270
- DB: 255/255
- build OK
- browser: 185 passed

The deploy steps are in `docs/review/deploy-calendar-weekday-times.md`.
