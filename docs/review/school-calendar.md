# School calendar (Part C of due-days-design.md): review notes

Branch `school-calendar`, from `student-home`. Not pushed, not deployed. The
migration is applied to the local database only.

Built: C1 and C2 of `docs/due-days-design.md` Part C, plus the "This moves N
due times" preview from §3.5. The assigning screens (Part D) are not built.

## What to look at locally

1. Profile → **School calendar** (`/profile/school-calendar`).
2. To try the sync without the real calendar, start the app with
   `STEMWISE_ICAL_FIXTURES_DIR=<folder>`, put `school.ics` in that folder
   (for example `lib/test/fixtures/school-calendar/ab-days.ics`), and paste
   the Calendar ID `fixture-school@test`. This only works outside
   production.
3. Home (teacher) shows a **Needs attention** entry for the school calendar
   when there's something to do.

## The migration's path

File: `supabase/migrations/20261220120000_mastery_lab_school_calendar.sql`.
It is purely additive: new tables, new nullable columns and new functions.
No existing function, trigger, policy or view changes.

Order on the hosted database, after `student-home`'s two migrations
(20261218120000, 20261219120000):

1. `npx supabase db push --remote --dry-run`: this should list only
   20261220120000 (once 8c and student Home are live).
2. `npx supabase db push --remote`, before the code goes live. The old code
   never reads the new tables, so the gap is harmless.
3. **Sync key.** Do this the same way as the lab signing key; it's not part
   of the migration:
   - Make a random key, set it as `CALENDAR_SYNC_KEY` in Vercel, and
     insert only its SHA-256 (a `bytea`) into the hosted
     `private.calendar_sync_keys` with `decode('<hash hex>', 'hex')`. The
     key itself never goes into the SQL editor. The exact steps are in
     `docs/review/deploy-school-calendar.md`.
   - `CRON_SECRET` must be set in Vercel. If it's missing, the cron route
     refuses (401).
4. Deploy the code (`vercel.json` adds the second cron at 12:00 UTC daily).
5. **Rollback.** The code can go back on its own. The tables can stay: no
   old code reads them.

Locally: applied with the scratchpad `apply-sql.mjs` (no reset). The DB
test harness builds its own database from the migrations folder.

## Decisions

Wherever the design doc gave a recommendation, I used it. Everything else is
listed here.

1. **Per teacher, per school year** (Q1). There's one `school_calendars` row
   per teacher and year. Two teachers who paste the same Calendar ID each
   fetch it. Sharing is later work.
2. **Reading the feed.** The app fetches
   `https://calendar.google.com/calendar/ical/<id>/public/basic.ics`, with
   a 10-second timeout and a 5 MB cap, and parses it with `ical.js`
   (2.2.1, pinned). Recurring events are expanded, with EXDATE and
   edited instances (RECURRENCE-ID); cancelled events are left out. Only all-day events are kept; a
   multi-day event counts on each of its days. The database gets
   `[{date, title, uid}]` and does the rest in one transaction.
3. **What counts as a day.** A title counts as a day if it starts with "Day
   A" or "Day B". The base is A or B, and anything after a dash (`-`, `–`,
   `—`) or colon is the variant ("Day A - Minimum Day"). Other all-day
   events are listed as "N other events ignored". The teacher can turn one
   into a kind of day (`extra_day_titles`).
4. **Two day events on one date** (Q11). The longer title with the same
   base is used. The date is flagged on the page and in Needs attention.
   Marking the day settles it.
5. **Title churn** (Q13). A new title always becomes a kind of day,
   flagged "New kind of day: set its times". Until it has times, it uses
   its base day's times. A title no date uses any more is hidden, not
   deleted, so its times come back with it.
6. **A failed sync** (Q12). The last good days stay in use. The page shows
   the error right away; Needs attention says so only after 3 days of
   failures.
7. **Teacher marks always win.** A sync never touches `source = 'teacher'`
   rows. "Go back to the school calendar" clears marks for a date, a range
   or everything.
8. **The first sync sets the school year's first and last day** from the
   feed. The teacher can change them in School year settings. The time
   zone defaults to America/Los_Angeles and is checked against
   `pg_timezone_names`.
9. **Times and daylight saving time.** A meeting is computed in Postgres as
   `(date + time) at time zone <calendar zone>`, so DST is never worked out
   by hand. DB tests cover Nov 1 2026 and Mar 14 2027.
10. **Next class.** `public.next_class_meetings(class, from, n)` and
    `public.period_meeting(class, date)` look at most 366 days ahead and
    stop at the year's last day. A period with no meeting left returns
    nothing.
11. **A/B guessing for school periods.** A period meets on A days when only
    A-based kinds of day give it times, and likewise for B. Otherwise it's
    "both" or unknown. This is only a label in the UI.
12. **Linking periods.** "Looks like Period N" comes from the period's
    section name: an exact name match first, then its number. "Link all N
    as guessed" is a single server action, with one refresh at the end.
13. **Pasting the bell schedule.** A line needs a name and two `h:mm` times
    with a separator. Times from 1:00 to 5:59 with no AM/PM are read as PM. Lines
    that don't fit are listed as "skipped".
14. **Moves (§3.5), built early.** I added `due_day` and `due_rule` to
    `assignments`, `lab_assignments` and `assessment_assignments` here, not
    in Part D, so that the preview has something to work on. The rules are
    `start_of_class`, `end_of_day` and `exact` for practice and labs, and
    `end_of_class` and `exact` for quizzes and tests. Nothing in the app
    sets them yet except `set_item_due_day`, which the tests call and the
    Assign panel will use later.
15. **What can move.** Each row goes through the same checks as editing it
    by hand:
    - graded practice: `extend_deadline`;
    - formative practice: a direct update;
    - labs: `update_lab_assignment`, plus a lab deadline log row;
    - quizzes and tests: `update_test_period`.

    The preview's states are move, earlier (unticked), past, started,
    graded_earlier and no_meeting.
16. **Q4 is only partly done. Graded practice can't move earlier.** The
    existing rule (`due_at >= original_due_at`, enforced by a trigger) only
    lets graded practice deadlines move later. Changing that isn't
    additive, so these rows show as "stays: graded practice only moves
    later". Formative practice, labs and tests that move earlier are listed
    unticked, as Q4 recommends. Proper support belongs to Part E.
17. **After Move or Keep**, every row that could have moved but wasn't
    ticked becomes `exact`, so the next sync doesn't ask about it again.
    The pending change is then closed. Each calendar has at most one
    pending change.
18. **No pop-up on the next visit.** §3.5 describes a dialog the next time
    the teacher opens STEMwise. I didn't build it. The teacher sees the
    Needs attention entry on Home, which links to the preview on the page.
    That's one page per item, and a pop-up can follow in Part E.
19. **Home's "(Period 3)" and "start of class" wording** (from C1) is left
    for Part D. No item has a due-day rule until the Assign panel sets one,
    so there would be nothing to show.
20. **The daily cron** (`/api/school-calendar-sync`, 12:00 UTC, which is
    4–5 AM Pacific). It needs `CRON_SECRET` from Vercel and then calls the
    anon RPCs with `CALENDAR_SYNC_KEY`. The database stores only the key's
    hash. The app never uses the service-role key. The route is public in
    the proxy, the same as keep-alive.
21. **Manual calendars** (§3.6) get the usual week, "Alternate A and B",
    and marking by hand in the year view (click a day; shift-click to pick
    a range). Kinds of day are added by hand.
22. **"Copy last year's times"** copies the Calendar ID, school periods,
    kinds of day and times into the new year. It doesn't copy marks.
23. **Fixture feeds.** Tests never fetch the real calendar. With
    `STEMWISE_ICAL_FIXTURES_DIR` set, and only outside production, IDs of
    the form `fixture-<name>@test` read `<name>.ics` from that folder. The
    browser tests write a feed for the current school year into
    `e2e/.ical/`, which is gitignored.

## Tests

- **DB** (`supabase/tests/school-calendar.test.mjs`), 10 tests:
  - DST dates;
  - next meeting across a break;
  - A and B periods on one date;
  - a new kind of day falling back to its base day;
  - teacher marks winning and surviving a sync;
  - running past the year's end;
  - the sync key check;
  - a failed sync keeping the last good days;
  - double days;
  - moves, Move and Keep.

  The catalog tests were updated: 66 tables, 140 RPCs, 5 anon functions.
- **Unit** (`lib/test/school-calendar.test.ts`), 8 tests:
  - recurring and cancelled events;
  - multi-day events;
  - dashes in titles;
  - other events ignored;
  - Calendar ID parsing;
  - bell schedule pasting;
  - guessing periods;
  - the year grid.
- **Browser** (`e2e/23-school-calendar.spec.ts`), 5 tests:
  - setup by Calendar ID;
  - bell times (paste, copy) and linking periods;
  - marking and unmarking in the year view;
  - a sync that removes a day → Needs attention on Home → Move 1;
  - phone width (screenshot 37).

Full results are in `docs/review/README.md`.
