# Due days and the student's "what's due next"

Status: **draft for review** (2026-12-09, revised the same day for schools
whose block schedule is a shared Google Calendar). Nothing here is built.

This designs two roadmap ideas together, because the second needs the first
to say "due Thursday, start of class":

1. **Due on a day, with bell schedules**: "Easier per-period due dates" in
   `docs/roadmap.md` (New ideas, 2026-12-08, item 2).
2. **Student Home: what's due next**: "Quizzes & tests · next 3 days" and the
   homework lists (`docs/roadmap.md`, New ideas, 2026-12-09, item 2).

Designs (STEMwise Labs Dashboard artifact): **R-AssignDueDay** (the Assign
panel beside the test builder) and **R-StudentDueNext** (student Home).

Words used below:

- **class** is a course (`courses`);
- **period** is one section of it (`classes`);
- **school period** is a slot in the bell schedule ("Period 3, 9:55–10:45");
- **day type** is a kind of school day, named by the school calendar's event
  ("Day A", "Day B - Minimum Day").

Wording rules still apply. Teachers never see the noun "assignment" (they
see practice, lab, quiz, test). Students see "homework". Skill levels are
Not started → Developing → Proficient.

---

## 1. What changes, in one paragraph

Many schools already publish their schedule as a shared, public Google
Calendar. Each school day has one all-day event naming its day: "Day A",
"Day B", "Day A - Late Start", "Day B - Minimum Day". A teacher pastes that
calendar's **Calendar ID** into STEMwise once. Then they set the bell times
for each kind of day it finds, and link each STEMwise period to its school
period. STEMwise keeps the calendar in sync every day. After that, assigning
means **picking a day**. STEMwise works out each period's time on that day:

- homework is due at the start of class;
- a quiz or test opens at the start of class and closes at the end;
- a period that doesn't meet that day (an A-day period on a B day) gets its
  next class meeting.

Schools without such a calendar mark their days by hand instead (§3.6).

The exact times are still stored on each period's row, exactly where they are
today. Grading, Late and Missing, the test cron job, extensions and Canvas
keep working unchanged. When the school's calendar changes a day that has
something due, nothing moves until the teacher confirms (§3.5). Students get a
Home that answers "what's next":

- quizzes and tests in the next 3 days, with what to study;
- then homework: past due, due tomorrow, coming up;
- a private calendar link.

---

## 2. Data model

### 2.1 Where schedules live: the teacher, per school year

There is no "school" in STEMwise yet. A **school calendar** belongs to a
teacher and a school year, and is shared by all their classes that year. It
holds the link to the school's Google Calendar, the kinds of days with their
bell times, and the school periods. Each STEMwise period points at a school
period.

When several teachers at one school use STEMwise, they will paste the same
Calendar ID. That makes it easy to move the shared parts up to a school
later (open question Q1).

### 2.2 How a school day is read from the calendar

STEMwise works for any school's schedule: the same day every day, A/B days, a
6-day rotation, odd/even block days, colors. Nothing about one school is in
the code. Every school is described by the same three things:

- **Kinds of day.** Each distinct day title is a **kind of day** ("Day A",
  "Day 3", "Odd Day", "Red", "Regular"). The teacher sets its bell times.
- **Bell times by weekday** (updated 2026-12-10). A kind of day has a set of
  times for **every weekday**, and optional sets for **some weekdays** ("Mon
  & Fri", "Wed"; one set can cover several weekdays, and a weekday belongs to
  at most one set of a kind of day). A date uses its kind of day's set for
  that weekday if there is one, else the "every weekday" set. A school whose
  Day A runs P1–P4 on Mondays and Fridays and P4–P1 on Wednesdays has two
  sets on Day A and no "every weekday" set.
- **Special days borrow.** A title "<kind of day> - <anything>" ("Day B -
  Pep Rally", "Day 3 - Minimum Day", "Red - Late Start", "Odd Day - Late
  Start") has that kind of day as its **parent**: the longest existing kind
  of day it starts with, followed by " - ". Until the teacher sets its own
  times it uses its parent's times for that weekday, and it's flagged. Once
  it has its own sets, a weekday none of them covers still borrows the
  parent's times for that weekday (flagged).

| Title | Kind of day | Parent |
|---|---|---|
| Day A | Day A | (none) |
| Day A - Late Start | Day A - Late Start | Day A |
| Day 3 - Minimum Day | Day 3 - Minimum Day | Day 3 |
| Red - Late Start | Red - Late Start | Red (when "Red" is a kind of day) |

- **Which events count.** An all-day event counts when its title starts with
  "Day ", is a title the teacher counts as a kind of day ("Use as a kind of
  day" on an ignored event, or added by hand), or is "<one of those> -
  <anything>". A **timed** event counts, for the date it starts on in the
  feed's zone, when its title is one of the calendar's kinds of day, a
  "Day <word>" title the feed itself names, or "<one of those> - <anything>";
  and only on a date without an all-day day event. Other events ("Back to
  School Night", "Winter Break", a timed "Basketball - Home") are ignored;
  ignored all-day events are listed under "Other events (ignored)".
- **No school.** A date with no day event is a day with no school: weekends,
  breaks, holidays, and the Fridays without school.
- **Rotations** that skip holidays need nothing special: the school's
  calendar names each date's kind of day ("Day 1" … "Day 6"), so a holiday
  simply has none and the next date carries on.
- **Titles are matched after trimming**, with runs of spaces and the dash
  variants (-, –, —) treated as the same, so "Day B – Pep Rally" and
  "Day B - Pep Rally" are one kind of day.
- **Two day events on one date** (a mistake in the school's calendar) is
  flagged on the School calendar page. Until the teacher picks one, the
  longest title is used, then the first by title (Q11).

**A new kind of day.** A title not seen before shows up as **"New kind of
day: set its times"**, in Needs attention and on the School calendar page.
Until the teacher sets its times, a kind of day with a parent uses the
parent's times ("Day B - Assembly: using Day B times until you set them");
one without a parent has no meetings, so nothing can be assigned to it by day
(an exact time still works).

**Setting times** (the "Set times" editor): "Every weekday" first, then "+
Different times on…" for a set of weekdays. Each set has the paste box, "Copy
from…" (any kind of day, any of its sets) and "Reverse the order" (the same
time slots, the periods the other way round). These are helpers only: no
school's rules are built in.

### 2.3 Tables

```
school_calendars                    -- one per teacher per school year
  id, teacher_id, school_year ('2026-27'),
  source text not null              -- 'google' | 'manual'
  google_calendar_id text null      -- e.g. 'c_abc123@group.calendar.google.com'
  time_zone text not null default 'America/Los_Angeles'  -- IANA name
  first_day date, last_day date,    -- from the feed (first and last day event), editable
  synced_at timestamptz null, sync_error text null, sync_failed_since timestamptz null,
  unique (teacher_id, school_year)

school_periods                      -- the slots: "Period 1" … "Period 7", "Advisory"
  id, school_calendar_id, name, position

day_types                           -- one per distinct day title
  id, school_calendar_id, title,    -- the normalized title, unique per calendar
  parent_id null                    -- the kind of day it starts with ("Day B" for "Day B - Pep Rally")
  times_set_at timestamptz null     -- null = no times yet: "set its times" (borrows the parent's)
  copied_from_id null, color        -- the calendar dot: kinds with a parent get a color
  first_seen_at

day_type_time_sets                  -- a kind of day's sets of times
  id, day_type_id,
  weekdays smallint[]               -- ISO weekdays (1 = Mon); '{}' = every weekday
  unique (day_type_id, weekdays)    -- and a weekday is in at most one set (checked on save)

day_type_times                      -- a slot's times in a set;
  set_id, day_type_id,              -- no row = that slot doesn't meet on those days
  school_period_id, starts_at time, ends_at time,
  check (starts_at < ends_at), check (starts_at >= '05:00' and ends_at <= '22:00')

school_days                         -- one row per date with school, plus teacher marks
  school_calendar_id, date,
  day_type_id null                  -- null = no school (only from a teacher mark)
  source text                       -- 'calendar' (from the sync) | 'teacher' (marked by hand)
  event_uid text null, event_title text null,
  primary key (school_calendar_id, date, source)

calendar_changes                    -- what a sync changed that moves due times (§3.5)
  id, school_calendar_id, detected_at,
  dates date[], moves jsonb,        -- the worked-out preview, recomputed when shown
  status text                       -- 'pending' | 'applied' | 'kept'
  decided_at null

classes  (existing table, the period)
  + school_period_id null           -- which slot this STEMwise period is
```

- **Which day a date is.** A teacher's mark wins over the calendar for that
  date. Otherwise the synced row decides, and no row means no school.
- **Teacher marks.** A teacher can override a date the calendar has wrong,
  for example a lockdown drill day the office never added. The mark shows as
  "Marked by you", with "Go back to the school calendar".
- **No A/B in the data.** `day_types.base` and `school_periods.meets` (A/B
  only) were replaced by `parent_id` and the times on 2026-12-10; the two
  columns are unused and dropped by a later migration.

**Meeting days** fall out of these tables. A period meets on a date when:

- that date has a kind of day, and
- that date's times (the kind of day's set for that weekday, else its "every
  weekday" set; or, with neither, its parent's, provisionally) include the
  period's school period.

All rows are teacher-owned with the usual RLS. Students can read only what
they need through a definer function: the resolved time of their own periods.
They never read the tables.

### 2.4 How a due time is worked out

One SQL function does it, so the database and the app always agree:

```
private.period_meeting(class_id, on_date date)
  returns (meets_on date, starts_at timestamptz, ends_at timestamptz, provisional boolean)
```

1. Find the day type for `on_date`: the teacher's mark if there is one,
   otherwise the synced day. If there's neither, there's no school that day.
2. Take that date's times (`private.day_times(day_type_id, date)`): the kind
   of day's set for the date's weekday, else its "every weekday" set; a kind
   with neither uses its parent's, the same way, and returns `provisional =
   true`. With nothing, the date has no meetings.
3. If the period's school period has no time that day, move to the next date
   and repeat, up to the year's `last_day`. Past that, return nothing, and the
   panel says "No class meeting after Jun 12".
4. Convert the local date and time to an instant in the calendar's time
   zone: `(meets_on + starts_at) at time zone tz`.

**"Next class"** is the next date, after today, on which the period meets.
**"In 2 classes"** is the second one. Both are counted separately for each
period, so an A-day period and a B-day period get different dates. The panel
shows each period's date.

The rules per kind:

| Kind | Opens | Due / closes |
|---|---|---|
| Practice, lab (homework) | When assigned (or a chosen day, at the start of class) | **Start of class** on the due day |
| Quiz, test | **Start of class** on the test day | **End of class** that day |

A time worked out from a provisional day is stored like any other. The Assign
panel marks it "(using Day B times)", and setting the kind of day's times
later goes through §3.5 like any other change. "Next class", due times and
the calendar-change preview all go through `private.period_meeting`.

### 2.5 What an assigned item stores

Each period row (`assignments`, `lab_assignments`, `assessment_assignments`)
keeps its existing `opens_at`, `due_at` or `closes_at`. Those stay the only
source of truth for grading. Each row gains the **rule** it was made from, so
the time can be worked out again when the calendar changes:

```
  + due_day date null          -- the day the teacher picked (before "next meeting")
  + due_rule text null         -- 'start_of_class' | 'end_of_class' | 'exact'
                               -- null = set by hand before this feature, or 'exact'
```

A row with `due_rule = 'exact'` or null is never moved by calendar changes.
That is how per-period hand overrides and all existing rows stay put.

### 2.6 Time zone and daylight saving time

- **Stored:**
  - bell times are local wall-clock `time`;
  - days are `date`;
  - every resolved moment is `timestamptz`.
- **The zone** comes from the Google Calendar feed (`X-WR-TIMEZONE`), and
  falls back to the browser's zone in setup. The teacher can change it.
- **Converted** only in Postgres with that IANA zone, which knows each date's
  offset. "8:00 AM on Mar 9 2027" (PDT) and "8:00 AM on Dec 11 2026" (PST)
  both come out right. There's no fixed offset anywhere.
- **The hour that doesn't exist and the hour that happens twice:** these fall
  around 2 AM. Bell times are limited to 5 AM–10 PM, so they can't happen.
- **All-day events have no time zone.** Their `DTSTART;VALUE=DATE` is a
  plain date, and it's read as that date. It is never converted.
- **Showing times:**
  - Due times are shown in the **school's zone**, not the viewer's, because
    "start of class" means a time at school.
  - If the browser's zone differs (a family trip), the time gets its zone
    abbreviation: "9:55 AM PST".
  - Today `LocalTime` uses the viewer's zone. Pages that show scheduled times
    switch to a `SchoolTime` that takes the zone.
- **Picking times by hand ("Exact time"):**
  - Today a datetime-local field is read in the browser's zone. Without a
    school calendar that stays as it is.
  - With one, the field is read in the school's zone instead.
- **Calendar feed:** times are written in UTC (`…Z`), so every calendar app
  converts them correctly with no time zone block to keep up to date.

### 2.7 Syncing the school's Google Calendar

**The feed.** A public Google Calendar has a public iCal feed:

```
https://calendar.google.com/calendar/ical/<Calendar ID, URL-encoded>/public/basic.ics
```

STEMwise reads that and nothing else. It needs no Google sign-in and no API
key, and it can read only calendars the school has made public.

**When it syncs:**
- **Daily.** A Vercel cron job once a day (around 4 AM Pacific) syncs every
  school calendar for the current school year.
- **On demand.** "Sync now" on the School calendar page syncs the teacher's
  own calendar at once.
- **In setup**, as soon as the Calendar ID is pasted.

**Reading it:**
- Only the school year's dates (`first_day` to `last_day`, or Jul 1 – Jun 30
  before those are known).
- Recurring events (`RRULE`, with `EXDATE` and edited instances) are expanded
  with an iCal library, not by hand.
- Cancelled events (`STATUS:CANCELLED`) are skipped.
- A multi-day all-day event ("Day A" spanning two dates) counts for each date
  it covers (`DTEND` is the day after the last).
- The feed is capped (5 MB, 10 seconds). A larger or slower feed is an error,
  not a partial sync.

**Writing it.** The app never uses the service-role key, so writes go
through definer RPCs:
- **"Sync now" and setup** run as the teacher. A server action fetches and
  parses the feed, then calls `public.sync_school_calendar(calendar_id,
  days jsonb, time_zone)`. The RPC checks the calendar is theirs.
- **The daily cron** has no signed-in user:
  - The route checks Vercel's `CRON_SECRET`.
  - It fetches each calendar ID returned by `public.calendars_to_sync(key)`,
    then calls `public.sync_school_calendar_by_key(key, calendar_id, days,
    time_zone)`.
  - Both functions require a sync key. Its hash is stored in the private
    schema, and the key itself is a Vercel environment variable
    (`CALENDAR_SYNC_KEY`), the same pattern as the lab score signing key.
  - Granted to `anon` only because the cron has no session. Without the key
    they do nothing.
- **What a sync does:**
  - It replaces that calendar's `source = 'calendar'` rows in one
    transaction.
  - It adds any new day types, flagged "new".
  - It works out what the change moves (§3.5).
  - Teacher marks are never touched.

**When a sync fails:**
- The calendar isn't public, the ID is wrong, Google is down, or the feed is
  invalid.
- The last good data stays in use, and `sync_error` says why in plain words:
  - "This calendar isn't public. In Google Calendar: Settings and sharing →
    Access permissions → Make available to public."
  - "Google Calendar didn't answer. STEMwise will try again tomorrow."
- After 3 days of failures, Needs attention shows "Your school calendar
  hasn't synced since Dec 9" (Q12).

---

## 3. Teacher setup

### 3.1 Where

**Profile → School calendar** (teachers only). The tile reads "School
calendar 2026-27", with the last sync time and any new kinds of day.

It's also linked from:
- the Assign panel, when no school calendar is set ("Set up your school
  calendar to pick days instead of times");
- each class's Students tab, next to the periods;
- Needs attention, for new kinds of day, calendar changes and failed syncs.

### 3.2 First setup (one sitting, about 5 minutes)

1. **Paste the Calendar ID.**
   - Where to find it, shown beside the field: "In Google Calendar, open the
     school calendar's **Settings and sharing**, then **Integrate calendar**,
     and copy the **Calendar ID**."
   - The field also accepts the public iCal address or the calendar's
     embed link, and takes the ID from either.
   - STEMwise syncs at once and shows what it found, or a plain error (§2.7).
   - "My school doesn't have one" switches to marking days by hand (§3.6).
2. **School year and time zone.** Both are filled in, from the teacher's
   current classes and the feed. The first and last day of school come from
   the first and last day events. All are editable.
3. **The day types it found this year**, most common first:

   > Day A · 71 days
   > Day B · 70 days
   > Day B - Minimum Day · 4 days
   > Day A - Late Start · 3 days
   > Day B - Pep Rally · 1 day

   Other events are listed folded: "12 other events ignored (Winter Break,
   Back to School Night, …)".
4. **Set the times for each kind of day.**
   - Start with the plain kinds of day (Day A and Day B, Day 1 … Day 6, …).
     Each is a grid: one row per school period, with start and end, for
     "Every weekday"; "+ Different times on…" adds a set for some weekdays
     (§2.2).
   - **Paste** from the school's bell schedule. Rows like "Period 3 9:55
     10:45" or "P3 9:55 AM - 10:45 AM" fill in. A period missing from a day
     doesn't meet that day.
   - A special kind of day starts as a **copy of its parent** ("Day B -
     Minimum Day" starts from "Day B"). "Copy from…" picks any kind of day
     and any of its sets; "Reverse the order" keeps the time slots and
     reverses the periods. Only the rows that differ need changing.
   - A kind of day can be left for later. It then shows as "Set its times"
     and uses its parent's times meanwhile (§2.2).
   - The school periods are the union of the rows typed.
5. **Link your periods.** Each STEMwise period gets a school period:
   - STEMwise guesses from the period's label ("Period 3" → Period 3).
   - The choice shows when it meets, for example "Period 3 · Day A (Mon &
     Fri) · 10:50–12:05".
   - The teacher fixes any guesses that are wrong.
   - A period left unlinked keeps working with exact times (§4.4).

### 3.3 The School calendar page

The page shows **a year at a glance**: months of small day cells, coming
from the calendar.

- Each cell shows its day type:
  - **A** or **B** for plain days;
  - a colored dot for special days ("Day B - Minimum Day");
  - grey for no school.
  - A cell marked by the teacher has a small corner mark.
- **Click a day** to see:
  - its event title;
  - which of the teacher's periods meet, and when;
  - **Mark this day…**, which overrides the calendar for that date with any
    day type or No school.
- **Day types** are listed beside the calendar, each with "Edit times". New
  ones are at the top: "New kind of day: set its times".
- **"Coming up"** lists the next special days and no-school days.
- **The calendar's status:** "Synced today at 4:02 AM" and **Sync now**, or
  the sync error.

The Assign panel's calendar shows the same marks. Its "Mark this day…" link
jumps to the School calendar on that date.

### 3.4 Next school year

When a teacher creates a class for a new school year with no school calendar
yet, **"Copy last year's times"** copies:
- the Calendar ID (schools usually keep one calendar, or the teacher pastes
  the new one);
- the school periods;
- the day types with their times, matched by title.

Teacher marks are not copied. The new year's days come from the sync. Day
types that appear in the new year without last year's times show as new, as
usual.

### 3.5 When the calendar or the times change

Due times can move in three ways:
- a sync brings a different day (a Day B becomes "Day B - Minimum Day", or a
  school day is removed);
- the teacher marks a day;
- the teacher edits a day type's times, or sets the times of a new kind of
  day.

**Nothing moves silently.** All three show the same preview, and nothing
moves until the teacher confirms:

> **This moves 5 due times.**
> Mole conversions practice · Period 3 · Wed Dec 16 9:55 → 10:40 AM (Day B - Minimum Day)
> Unit 3 test · Period 2 · Wed Dec 16 8:00–8:50 → 8:00–8:35 AM ⚠ shorter than the 45-minute time limit
> …
> **2 stay as they are**: Acid–base titration (Period 3): already past due · Cell quiz (Period 2): students have started
> [Keep the old times] [Move 5]

**When a sync changes things:**
- The sync stores the new days at once. Items assigned from then on use
  them.
- If the change moves due times, a `calendar_changes` row records it as
  pending.
- The **next time the teacher opens STEMwise**, the preview opens as a
  dialog over the page they opened. It also stays in Needs attention ("The
  school calendar changed Dec 16: 5 due times would move") until the teacher
  decides.
- **Move** applies the moves. **Keep the old times** leaves every item as it
  was, and those rows become `exact` so later syncs don't ask about them
  again.
- **The preview is worked out again when it's shown, not when the sync ran.**
  - An item whose time passes before the teacher decides drops out of it, and
    stays as it was.
  - A test someone started in the meantime moves to "stay as they are".
- Several syncs before the teacher looks are merged into one preview.
- A pending change due within 24 hours is shown first in Needs attention,
  in red: "Decide before Wed 9:55 AM".
- With no items affected, a sync changes nothing that's assigned, and there
  is nothing to confirm.

**Teacher marks and time edits** show the same preview as part of saving.

Which items move:

| Item | Moves when the calendar or times change? |
|---|---|
| `due_rule` is `exact` or null | Never |
| Due or close time already passed | Never |
| Quiz or test that any student has started | Never |
| Homework, not yet due | Yes, to the newly worked-out time |
| Graded practice, not yet due, new time **earlier** | Yes, but listed in the preview with "earlier", unticked by default |
| The due day is no longer a school day, or the period no longer meets | Moves to that period's next meeting (and is listed) |

Today a graded practice deadline can only move later (`extend_deadline`, with
a reason). Moving one earlier needs a new, narrow path: allowed only before
the deadline, recorded in `assignment_deadline_changes` with the reason
"School calendar: Day B - Minimum Day, Dec 16". See open question Q4.

Every move is logged with that automatic reason, so Grades shows why a time
changed. Labs and tests get the same kind of log (a small
`lab_deadline_changes` table, and the test period's existing change history
if any). A student's existing extension is a fixed time and does not move
(see §6).

### 3.6 Without a Google Calendar: marking days by hand

Some schools don't publish a calendar. For them, setup step 1 is "My school
doesn't have one", and the school calendar's `source` is `manual`:

1. **Day types** are made by hand: "Add a kind of day" → name it (Day A,
   Day B, Minimum Day, or anything) → set its times, copied from another if
   wanted.
2. **The usual week:** pick a day type for each weekday, or "No school".
   This only **fills** the year: it writes a `teacher` row for each date from
   the first to the last day. It isn't a rule kept beside the dates.
   - "Alternate A and B" fills school days alternately with two day types,
     for rotations that run by date.
3. **Days off and special days** are marked on the year view. Shift-click
   marks a range. Refilling from the usual week skips dates already marked by
   hand.

Everything else (meeting days, the Assign panel, the preview) works the same.
A teacher can switch to a Google Calendar later. Their hand marks then stay
as overrides, and the page offers "Clear my marks and use the school
calendar".

---

## 4. The Assign side panel

### 4.1 Where it opens

An **Assign** button on the page where the thing is built:

- the test builder (`/classes/[id]/tests/[testId]`);
- the practice page;
- the lab's page in the class.

The panel slides in from the right. The page stays visible and usable on the
left, so the teacher can still check questions. On narrow screens it opens
full width.

It **replaces** today's assign forms:

- `TestAssignForm` and `TestPeriodEditForm` (`app/ui/test-period-forms.tsx`);
- the practice assign forms (`app/ui/assignment-forms.tsx`,
  `app/ui/assign-now.tsx`);
- the lab assign forms (`app/ui/lab-assignment-forms.tsx`).

The same panel edits an existing period: "Edit dates and settings" on a
period row opens it with only that period ticked.

### 4.2 Layout (R-AssignDueDay)

1. **Day:**
   - quick picks: "Next class" and "In 2 classes" (counted per period);
   - a month calendar:
     - past days and no-school days are disabled;
     - each day shows its kind of day's short label (A for Day A, 3 for Day
       3), and special days have a dot.
       Screen readers hear it too ("December 16, Day B - Minimum Day").
     - A day using a new day type's fallback times says so ("using Day B
       times").
   - For a quiz or test this step is titled "Test day". For homework it is
     "Due".
2. **Periods.**
   - Every active period is ticked, each showing its worked-out time:
     - tests: "Fri, Dec 11 · 8:00–8:50 AM";
     - homework: "Due Fri, Dec 11 · 9:55 AM".
   - A period that doesn't meet that day is highlighted: "Doesn't meet on
     B days: next class (Mon, Dec 14 · Day A)".
   - Warnings appear inline. Example: "Minimum day: 35 minutes, shorter than
     the 45-minute time limit."
   - "Next class" and "In 2 classes" can land on different dates for A-day
     and B-day periods. Each row shows its own date.
3. **Options**, depending on the kind:
   - practice: graded or not, questions per attempt;
   - lab: graded, completion credit;
   - quiz or test: counts for a grade, when students see scores, answers
     shown, reference sheets.
   - "Opens: now" for homework, with "Change" to pick an opening day (it
     opens at the start of class that day).
4. **Footer:** Cancel · **Assign to 3 periods**.

### 4.3 Per-period overrides

"Change one period's day" turns each period row into its own small control:

- **A different day:** the same calendar, for that period only. It keeps the
  start-of-class (or class-time) rule.
- **Exact time:** a date and time in the school's zone, for one-offs like
  "due 11:59 PM". This sets `due_rule = 'exact'`, so that period's time
  never follows calendar changes. The row is marked "Set by hand".

Overrides are per period and stored on that period's row. There is no
separate overrides table, because each period already has its own row.

### 4.4 Without a school calendar

The panel still works, with:
- the same layout;
- a date and time field instead of the day picker;
- "Same time for all periods" on, which can be turned off to set each period.

That is today's behavior in the new panel. A small note links to setup. A
period with no school period linked behaves the same way inside an otherwise
scheduled panel.

---

## 5. Student Home (R-StudentDueNext)

### 5.1 Header

- Today's date.
- A one-line summary: "2 things due tomorrow", "Nothing due tomorrow", or
  "1 quiz tomorrow".
- **Add to my calendar** (§5.5).

### 5.2 Quizzes & tests · next 3 days

This is a card of its own at the top, and only appears when there's something
in it. It covers every quiz or test in the student's active periods that
opens within the next 3 days (Q3), soonest first. Each one shows:

- **A countdown badge:**
  - "Today" (with "opens 9:55 AM" in the meta line);
  - "Tmrw";
  - "2 days" or "3 days", counted in calendar days.
- **The title** with its Quiz or Test tag.
- **Its class:** a color dot and the class name.
- **When and how long:**
  - "Thu, in class · 20 min" when it opens at the start of class;
  - otherwise the exact opening time.
  - With extra time, the length is the student's own total: "30 min".
- **How many of its skills the student is proficient in.**
  - The test's skills are the skills of its questions. The hidden
    "Only on this test" skill is left out.
  - "Proficient" is the same skill level the student sees on their Skills
    page.
  - Example: "proficient in 1 of 2 skills".
- **Study N skills:** N is the skills not yet Proficient. It opens the
  class's Skills page filtered to those skills, each with its Practice
  button. When every skill is Proficient, the button becomes "Review".

Under the list, a single line names the **next one after those 3 days**:
"After that: Biology unit test, next Wednesday (7 days)". The line is left
out when there is none.

Quizzes and tests **never** appear in the homework lists below.

### 5.3 Homework

These lists cover practice and labs across **all** of the student's STEMwise
classes, review classes included. Every row has:

- the class color dot and class name;
- **the exact due time with the period**: "9:55 AM (Period 3)";
- progress: "1 of 3 skills proficient", "Trial 2 of 3 · saved", or "Not
  started";
- one action: Start, Practice, Resume, or Finish it.

The sections, in order:

1. **Past due · N** (red). Unfinished homework whose due time has passed:
   - Practice is unfinished when not every skill is Proficient.
   - A lab is unfinished when nothing has been handed in.
   - The meta line says "Was due Tue, start of class".
   - Each row has **Hide**, and the header has **Hide all**.
2. **Tomorrow · Thursday.** Due on the next school day. On Friday that's
   Monday, and the heading says "Monday".
   - Due today and still unfinished shows here too, under **"Today"**, above
     tomorrow. It's left out of the design but needed.
3. **Homework coming up.** Everything later, soonest first. Homework with no
   due date goes last, as "No due date".

Footer links:

- **Done this week (N):** finished this week, with its result.
- **Hidden past due (N):** this list shows the hidden items, each with
  "Show on Home".

**Class colors:**
- Each class (course) gets a `color` from a fixed palette of 8 accessible
  colors.
- It's assigned in order when a class is created; the teacher can change it.
- Colors never carry meaning alone, because the class name is always next to
  the dot.

### 5.4 Hiding past-due items

```
student_hidden_items
  student_id, item_kind ('practice' | 'lab'), item_id (the period row's id),
  hidden_at, primary key (student_id, item_kind, item_id)
```

- RLS: a student reads, inserts and deletes **only their own rows**. Teachers
  have no policy on it.
- Only past-due items can be hidden; the insert RPC checks this.
- If the teacher extends the deadline so the item is no longer past due, it
  comes back on Home automatically, because the hidden filter applies only to
  the past-due list.
- **Never hidden from the teacher:**
  - Grades, Late and Missing, Needs attention, and Canvas sync never read
    this table.
  - Hiding only tidies the student's Home.
  - Whether teachers should see "hid it" is Q5.
- The student's class page still shows everything, hidden or not.

### 5.5 The private calendar feed (iCal)

**Turning it on.** "Add to my calendar" opens a small dialog. Its first use
creates a link:

```
https://<app>/cal/<token>.ics
```

The dialog then offers buttons:
- **Add to Google Calendar:** opens Google's "add by URL" page with the link
  filled in.
- **Add to Apple Calendar:** a `webcal://` link.
- **Copy link.**

A note says: "Calendars check for changes a few times a day, so a change can
take a few hours to show."

**The token:**
- 32 random bytes, base64url.
- Only its **SHA-256 hash** is stored (`calendar_feeds`).
- The link is shown when it's made. "Show my link" isn't possible later,
  because the full link isn't stored. See Q7.
- "Make a new link" revokes the old one and shows the new one.

```
calendar_feeds
  student_id primary key, token_hash bytea unique, created_at, revoked_at null, last_fetched_at null
```

**Turning it off.**
- "Turn off calendar link" sets `revoked_at`. The old link then returns
  `404`, and the subscribed calendar stops updating.
- Removing a student's account revokes the link.
- Leaving a class removes that class's events on the next fetch.

**How the feed is served.**
- `app/cal/[token]/route.ts` calls a definer RPC
  `public.calendar_feed(p_token text)`, granted to `anon`. The RPC:
  - hashes the token;
  - finds a live feed;
  - returns that student's items.
- The app never uses the service-role key.
- The route turns the result into iCal text, with these headers:
  - `Cache-Control: private, max-age=900`;
  - `Content-Type: text/calendar; charset=utf-8`.
- The RPC is rate-limited per token, by `last_fetched_at` (at most one real
  build per 5 minutes; otherwise the cached copy is served).

**What's in it:**
- the student's active periods only;
- items from the last 14 days through the next 60 days;
- no archived items.

| Item | Event |
|---|---|
| Quiz / test | `DTSTART` opens, `DTEND` closes; `SUMMARY:Quiz: Cell transport quiz (Biology)` |
| Homework | `DTSTART` = due time, 15 minutes long; `SUMMARY:Due: Mole conversions practice (Honors Chemistry)` |

- Every event has:
  - `UID:<kind>-<row id>@stemwise`, stable, so changes update the event in
    place;
  - `LAST-MODIFIED`;
  - `URL` to the item in STEMwise;
  - `DESCRIPTION` with the period ("Period 3") and "Due at the start of
    class".
- A student's own extended due time is used where they have one.
- Times are UTC (§2.6).
- **Never in the feed:** scores, proficiency, teacher notes, extension
  reasons, extra-time multipliers, other students.

---

## 6. How this fits existing deadlines

- **Class-wide due times** stay in `due_at`, `opens_at` and `closes_at`. This
  feature only fills them in from a day. Everything that reads them keeps
  working unchanged:
  - graded practice finalizing at the deadline (results are fixed at
    `effective_due_at_used`);
  - Late and Missing;
  - the test cron that closes expired sittings;
  - Canvas sync (each period's own time goes to its Canvas section).
- **Per-student extensions** (`assignment_student_deadlines`,
  `lab_student_deadlines`):
  - These are fixed times, chosen by the teacher. They never follow calendar
    changes.
  - The extend dialog gains the same quick picks ("Next class", "In 2
    classes"), worked out from that student's period. It still stores a
    fixed time.
  - If a calendar change moves the class time **later** than a student's
    extension, the preview flags it: "Avery's extension (Dec 16 9:55) is now
    earlier than the class due time". The teacher can drop the extension.
    Otherwise a student would end up with less time than the class.
- **Extra time on tests:**
  - A student's close is still the period's close plus their extra minutes
    (`test_student_close_at`).
  - With class-time closing, that means extra time runs **past the bell**.
    That matches how accommodations work in class, and the panel says so:
    "Avery has extra time: until 9:15 AM".
  - The test card on student Home shows the total, extra time included.
- **Late and Missing:** unchanged rules against the student's effective due
  time. Past due on student Home is a student-side view of the same thing,
  but it is not the grade label. A practice that is past due but had
  everything Proficient at the deadline is not "past due" on Home.
- **Live view (8b) and Add time (8c):** unchanged. Add time adds to one
  sitting; it doesn't change the period's close.

---

## 7. Open questions, with my recommendation

**Q1. Per teacher or per school?** Two chemistry teachers at one school would
each set the same day-type times.
*Recommend:* per teacher now (§2.1). The Calendar ID makes sharing easy
later: teachers who paste the same Calendar ID are at the same school. When
the second one sets up, STEMwise can offer "Use the times another teacher set for
this calendar", copied rather than linked, with that teacher's permission.
Sharing the calendar sync itself (one fetch per Calendar ID rather than per
teacher) comes for free once calendars are keyed by ID.

**Q2. A/B days that rotate by date** (not by weekday, and shifting after a
day off).
*Now covered by the calendar.* The school's calendar says which day each date
is, so STEMwise never works out a rotation. Fridays that are sometimes
school and sometimes not need nothing special either. For schools without a
calendar, "Alternate A and B" in the manual setup fills the rotation (§3.6).

**Q3. "Next 3 days": calendar days or school days?**
*Recommend:* school days. On Friday, a Monday quiz shows ("Mon · 3 days").
Countdown labels still count calendar days. Without a schedule, school days
are weekdays.

**Q4. Schedule changes that make graded practice due earlier.**
*Recommend:* allowed only before the deadline, unticked in the preview by
default, and logged. Moving a deadline earlier is unfair if students planned
around it, so the teacher has to tick it.

**Q5. Should teachers see that a student hid an item?**
*Recommend:* no. It's the student's own Home, and the work still shows as
Late or Missing to the teacher. Showing it invites reading too much into a
tidy-up click.

**Q6. Import the school calendar?**
*Now the main path* (§2.7): a public Google Calendar's Calendar ID, synced
daily and on demand. Marking days by hand is the fallback (§3.6). Other
calendar sources (an `.ics` link from another system, or an Outlook
calendar) can use the same sync later, since both publish iCal. Only Google
is in the first version.

**Q7. Store the calendar token or only its hash?**
*Recommend:* only the hash. A leaked database never gives working feed links.
The cost is that a lost link means "Make a new link" and re-subscribing,
which is rare.

**Q8. Homework due "end of day" (11:59 PM) as a third rule**, next to start
of class?
*Recommend:* yes, as a quick pick in the panel ("Start of class" · "End of
day"), stored as `due_rule = 'end_of_day'`. It still follows no-school days.
Many teachers use it for online work.

**Q9. Past due: how long does an item stay on Home if not hidden?**
*Recommend:* 14 days after the due time, then it drops off Home on its own.
It's still on the class page, and still Late or Missing for the teacher.
That way a student who never clicks Hide doesn't end up with a wall of red.

**Q10. Opening time for homework.**
*Recommend:* default "now" (assigning opens it). The optional "opens on a
day" uses the start of class that day.

**Q11. A date with two day events** (the office added "Day B" and "Day B -
Minimum Day").
*Recommend:* flag it on the School calendar page and in Needs attention.
Meanwhile, use the more specific title (the longer one sharing the same
base). The teacher can mark the day to settle it.

**Q12. How long can a failing sync go before teachers hear about it?**
*Recommend:* say nothing for 3 days (Google blips, a calendar briefly
private), then Needs attention. The last good days stay in use throughout,
so nothing assigned moves because of a failed sync.

**Q13. A day event's title changes back and forth** (the office fixes a
typo, then fixes it again).
*Recommend:* new titles always become day types, but one that no date uses
any more is hidden from the list after the sync (kept, with its times, in
case it comes back). The preview (§3.5) only appears when a due time would
actually move, so a typo fix that maps to the same times asks nothing.

---

## 8. Build plan

Each part ships on its own branch and goes live alone. Each part's migration
is shown before it is applied.

**Part A: Student Home rework, using today's times.**
- Migration:
  - `courses.color` (filled in for existing classes);
  - `student_hidden_items` with its RPCs.
- What's built:
  - the two sections;
  - Hide, Hide all, and "Hidden past due (N)";
  - "Done this week";
  - Study N skills.
- Times show as exact times ("Thu 9:55 AM") until Part C. "start of class"
  wording appears only when a schedule exists.
- The class color picker goes in class settings.

**Part B: Calendar feed.**
- Migration: `calendar_feeds` and the `calendar_feed` RPC granted to anon.
- What's built:
  - the `/cal/[token].ics` route;
  - the "Add to my calendar" dialog;
  - Turn off and Make a new link.
- Tests: the token hash, revocation, and that no other student's data is
  returned.

**Part C: School calendar.** This part comes in two steps, both before
any assigning changes.
- **C1, the model and hand marking:**
  - Migration: the §2.3 tables, `classes.school_period_id`, and
    `private.period_meeting`.
  - What's built:
    - Profile → School calendar, with the year view and day types with their
      times (paste, copy from another);
    - marking days by hand, the usual week and "Alternate A and B" (§3.6);
    - linking periods;
    - "Copy last year's times";
    - `SchoolTime` display.
  - Home starts saying "(Period 3)" and "start of class" where it applies.
  - Database tests: the DST dates (Nov 1 and Mar 14 2027), "next meeting"
    across a break, A-day and B-day periods on the same date, a new kind of
    day falling back to its parent, a teacher mark winning over the calendar,
    and running past the year's end.
- **C2, the Google Calendar sync:**
  - Setup by Calendar ID (§3.2), "Sync now", and the daily Vercel cron with
    `CALENDAR_SYNC_KEY` (§2.7).
  - "New kind of day: set its times" in Needs attention and on the page.
  - The sync status and errors.
  - Tests:
    - the iCal parsing, against saved copies of real feeds: recurring
      events, cancelled ones, multi-day events, other events ignored, and
      titles with different dashes;
    - the key check on the cron RPCs;
    - that a sync never touches teacher marks;
    - that a failed sync keeps the last good days.
  - Deploying C2 adds `CALENDAR_SYNC_KEY` to Vercel and its hash to the
    hosted database, step by step like the lab signing key.

**Part D: The Assign panel**, one kind at a time:
- **D1 quizzes and tests:** replaces `TestAssignForm` and
  `TestPeriodEditForm`.
- **D2 practice.**
- **D3 labs.**
- Each adds `due_day` and `due_rule` to its table, works without a schedule
  (§4.4), and keeps the old form's server checks.

**Part E: Calendar changes move assigned items.**
- The preview-and-move flow (§3.5), with automatic reasons in the change logs:
  - from a teacher's mark or time edit, as part of saving;
  - from a sync, as `calendar_changes`: the dialog the next time the teacher
    opens STEMwise, and the Needs attention item.
- The narrow "earlier before the deadline" path for graded practice (Q4).
- The extension conflict warnings (§6).

**Later, from the same roadmap item:**
- "Copy dates from another activity";
- the snow-day "shift everything by a day" bulk change, now mostly a sync:
  the office changes the calendar, and §3.5 offers the moves.

These build on Part E.

Parts A and B need nothing from C–E and can go first. Part C must come before
D, and D before E.
