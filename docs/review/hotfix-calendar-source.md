# Hotfix: switching a school calendar's source (2026-12-10)

Branch `hotfix-calendar-source`, from main `602947a` (live).

## The bug

A school's Google Calendar that isn't public was saved as a Google calendar
when it was connected. It could never sync, and "My school doesn't have one"
only showed during setup, so the teacher had no way to mark days by hand.

## What changed

1. **Connecting reads the calendar first** (`connectGoogleCalendar`,
   `lib/school-calendar-actions.ts`). If the feed can't be read, nothing is
   saved: the setup screen stays, with the error and "My school doesn't
   have one".
2. **"Mark days by hand instead"** on a Google calendar (`switchToManual`).
   It is a button under the sync status, made more prominent when there's a
   sync error. It switches the source to by hand and keeps the kinds of
   day, bell times and linked periods. The usual week and "Fill the year"
   then show. If the first and last day of school aren't known yet, the
   form asks for them.
3. **"Use a Google Calendar instead"** on a by-hand calendar
   (`switchToGoogle`). It switches only once the calendar's feed reads, then
   syncs at once. Days marked by hand (the usual week's fill too) are kept
   and still win. The success message says how many, and points to "Clear my
   marks and use the school calendar" in School year settings.
4. The sync error now says whether earlier days are still in use ("The
   last days that synced are still used." / "No days have synced yet.").

## Decisions (made by me, following the request and the docs)

- **No migration for switching** (links need one: see Part 2). `save_school_calendar` already handles a change of
  source. It drops the days synced from Google, and clears the sync time,
  error and ignored events. Kinds of day, times, school periods, linked
  classes and teacher marks are tied to the calendar's row, so they stay.
- **Any failure to read blocks connecting, not only "isn't public".** A
  calendar that is too big, can't be parsed, or doesn't answer would hit the
  same dead end. Saving only after a good read covers all of these.
- **Switching to by hand drops the Google days** rather than turning them
  into hand marks. The request asked for the usual week and Fill the year,
  and copying ~170 synced days as hand marks would then block Fill the year
  on all of them. The form says so: "The days from the Google Calendar are
  no longer used."
- **Switching back keeps hand marks, and they win** (as asked). The
  existing "Clear my marks…" removes them.
- Test fixtures: a `fixture-<name>@test` Calendar ID with no
  `e2e/.ical/<name>.ics` file now reads as "This calendar isn't public",
  the same answer Google gives (404). This applies only outside production
  with `STEMWISE_ICAL_FIXTURES_DIR` set.

## Tests

- DB: `supabase/tests/school-calendar.test.mjs`, "switching a Google
  calendar to by hand and back…". Switching to by hand keeps kinds of day,
  times, periods, linked classes and marks, and drops the synced days. Fill
  the year works around a mark. Switching back re-syncs, and marks still win
  until cleared.
- Browser: `e2e/23-school-calendar-switch.spec.ts` (new teacher):
  - a private calendar isn't saved, and the setup stays after a reload;
  - a calendar that stops syncing switches to by hand, keeps its 7 kinds of
    day, and the usual week fills the year;
  - switching back: a private ID is refused, a public one connects, and the
    message says the hand marks still win.

## Part 2 (same day): a school website's calendar link

The teacher's school publishes a public feed on its own website
(`webcal://www.pacificachristian.org/about/calendar/?export=1&t=…&outlook=1`).

1. **A link, not only a Calendar ID** (`calendarSourceFrom`,
   `lib/school-calendar.ts`). Setup and "Use a Google Calendar instead"
   take a Google Calendar ID (as before), or an https:// or webcal:// link
   (webcal becomes https). http://, user:password@, ports other than 443
   and links over 300 characters are refused with plain words. The link is
   stored on the calendar (not a secret).
2. **Fetched safely** (`lib/safe-fetch.ts`, used only for links; the
   Google path is unchanged):
   - https only;
   - the host is resolved, and every address must be public. Private,
     loopback, link-local and metadata (169.254.169.254, fd00:ec2::254)
     addresses are refused, as are CGNAT, multicast, reserved, NAT64/6to4
     and IPv4-mapped ones;
   - the connection goes only to the checked addresses (no DNS rebinding);
   - redirects are followed by hand, at most 3, each one checked again;
   - the same 10 s limit (whole fetch) and 5 MB cap. The text must parse
     as iCal.
3. **Timed day events count** (`parseFeed`). A timed event whose title
   starts with "Day A" / "Day B" counts for the date it starts on in the
   feed's zone. A UTC start, or one in another zone, is converted first.
   Other timed events are skipped as before, and aren't listed as ignored.
4. **The feed's date range.** The school's export is a rolling window. On
   2026-12-10 it held events from **2026-10-10** (two months back) to
   **2027-12-08**, and day events from **2026-10-13** to **2027-05-14**.
   It doesn't hold the whole school year: August to early October were
   already gone, and day events after May 14 hadn't been posted (or the
   year ends then).

### Decisions

- **A migration after all** (approved 2026-12-10):
  `supabase/migrations/20261220130000_mastery_lab_calendar_links.sql`,
  applied locally on 2026-12-10, not recorded in
  `supabase_migrations.schema_migrations` (as before).
  - Part 1: `save_school_calendar` accepts a link
    (`^https://[^\s/?#@]+(/[^\s]*)?$`) as well as an ID. The link lives in
    `google_calendar_id` (an internal name, never on screen) with source
    `'google'`, so the daily sync, Sync now, switching and copying last year
    work unchanged.
  - Part 2: a sync keeps synced days **before today** (in the calendar's
    zone) that the feed no longer has, so a rolling window doesn't wipe the
    past. Past days the feed still has update as before.
- **Timed events: "Day A"/"Day B" titles only**, not every "Day …" title,
  so a timed "Day of Giving" isn't a kind of day. On a date that already has
  an all-day day event, the all-day one wins: a timed "Day B staff meeting"
  doesn't replace that date's Day B. Extra kinds of day (titles the teacher
  added) still count for all-day events only. The daily sync doesn't know
  those titles, and the teacher can only pick them from all-day events
  anyway.
- **First day of school:** the first sync takes the earliest day in the
  feed, which for this school is Oct 13. The teacher corrects it once in
  School year settings.
- **The fixture** `lib/test/fixtures/school-calendar/pacifica-christian.ics`
  was fetched once on 2026-12-10 and trimmed: day events, No School and
  Minimum Day events, plus 6 others, without descriptions or locations.
- In browser tests, `https://fixture.test/<name>.ics` reads
  `e2e/.ical/<name>.ics`, like the `fixture-<name>@test` IDs. This applies
  only outside production.

### More tests

- Unit: `lib/test/safe-fetch.test.ts` covers address ranges, https only,
  refusal before any request, pinned addresses, redirects (to private
  addresses, to http, more than 3) and too big / not found / no answer.
  `lib/test/school-calendar.test.ts` covers the school's feed (Day A 49,
  Day B 52, "Day A - Late Start" 3 including "Day A- Late Start", "Day B -
  Late Start", "Day B - Thanksgiving Potluck"; every No School and
  "Minimum Day - No Classes" date has no day event), timed events across
  zones, and links.
- DB: a link is saved and synced, bad links are refused, and a windowed
  feed keeps past days.
- Browser: http:// is refused, a missing link isn't saved, and switching
  back with a webcal:// link stores it as https://.

## Results

After the migration was applied locally (2026-12-10):

- tsc and lint clean
- unit: 267/267
- DB: 250/250
- build OK
- browser: 183 passed

An earlier full run (before Part 2) had one failure, in
`e2e/17-test-results.spec.ts` ("1.5× time"). It passed when specs 15–17 were
rerun after a fresh seed, and in this run: a flaky test, not this change.

The deploy steps are in `docs/review/deploy-hotfix-calendar-source.md`.
