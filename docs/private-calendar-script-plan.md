# Private school calendars: a sync script (plan, not built)

Status: **plan only, 2026-12-10.** Nothing here is built. Roadmap item:
`docs/roadmap.md`, "New ideas (added 2026-12-10)" #2.

## The problem

STEMwise reads a school's Google Calendar through its public iCal feed
(`docs/due-days-design.md` §2.7). Many schools keep that calendar private,
so the feed answers "not found" and the calendar can never sync. Today such
a teacher has to mark days by hand (the 2026-12-10 hotfix added "Mark days
by hand instead").

## The idea

The teacher can already *see* the private calendar in their own Google
account. A small Google Apps Script, pasted once into that account, reads
the calendar's all-day events every morning and sends them to STEMwise. The
calendar stays private, Google never shares it with STEMwise, and STEMwise
never asks for a Google sign-in.

```
Teacher's Google account                         STEMwise
┌──────────────────────────────┐   HTTPS POST    ┌───────────────────────────────┐
│ Apps Script (daily, ~5 AM)    │ ──────────────▶ │ /api/school-calendar-push     │
│ reads all-day events          │  Bearer token   │ checks size → RPC with token  │
│ of the school calendar        │  JSON: days     │ DB: hash token → calendar,    │
└──────────────────────────────┘                 │ rate limit, same sync as now  │
                                                 └───────────────────────────────┘
```

## What the teacher sees in STEMwise

- On the setup screen, under the Calendar ID box, and in the red "This
  calendar isn't public" message: **"Calendar is private? Send it with a
  script instead."**
- That opens one page (one page per item) with the numbered steps below,
  the script already filled in with the teacher's token and Calendar ID,
  and a **Copy script** button. The token is shown only here, only once.
- After the first send, the School calendar page shows "Sent by your
  script · today 5:02 AM" where "Synced …" shows now. If nothing arrives
  for 3 school days, it says so in red, with "Check the script" steps.
- **School year settings** gets "Stop the script" (deletes the token: the
  script's next send is refused) and "New script token" (the old one stops
  working at once; the page shows a new script to paste).
- "Mark days by hand instead" still works; switching away from the script
  deletes its token.

## Security

1. **The token.** 32 random bytes from the server's CSPRNG, base64url,
   with a prefix: `stw_cal_…` (so it is recognizable if pasted somewhere
   it shouldn't be). It is shown once and **only its SHA-256 hash is
   stored** (`private.calendar_push_tokens.token_hash`, bytea, unique). A
   database leak doesn't reveal working tokens. 256 bits can't be guessed,
   so no lockout is needed; a wrong token gets the same 401 as a missing one.
2. **One token, one calendar, write only.** The token can only replace
   the synced days of that one teacher's calendar for this school year. It
   can't read anything, sign in, or reach any other data. Teacher marks
   still win over pushed days, exactly as with the public feed.
3. **No service-role key.** Same as the daily cron: the route calls an
   anon RPC (`push_school_calendar(p_token, p_events, p_time_zone)`,
   security definer) that hashes the token and finds the calendar itself.
4. **Rate limit, in the database** (Vercel has no shared memory): at most
   **24 sends per calendar per day**, counted on the token's row
   (`sends_today`, `sends_day`); more answer 429 and change nothing. The
   script sends once a day; 24 leaves room for "Run" while testing.
5. **Size limits.** The route refuses a body over **1 MB** (checks
   `content-length`, then reads at most 1 MB) with 413. The RPC already
   refuses more than **5,000 events**; each event must be
   `{date: "YYYY-MM-DD", title ≤ 200 chars, uid ≤ 300 chars}`, dates inside
   the school year, the time zone a real IANA zone. Anything else is a 400
   and nothing changes (never a partial sync).
6. **Same rules as the feed.** The events go through the same title rules
   (`dayTitle`, "Day A – Late Start" = "Day A - Late Start") and the same
   `private.apply_calendar_sync`, so moves, "This moves N due times" and
   ignored events work unchanged.
7. **HTTPS only**, `cache-control: no-store`, and logs hold counts only (no
   titles, no calendar IDs, no token). The response says only
   `{ok, days}` or an error word.
8. **Google's side.** The script asks only for *read-only* calendar access
   (`calendar.readonly`, set in the manifest), plus "connect to an external
   service" and "run when you're not present". It runs in the teacher's own
   account; nobody else sees it unless they share the script.
9. **Revoking.** "Stop the script" or "New script token" in STEMwise;
   deleting the trigger or the script in Google; or removing the script's
   access at myaccount.google.com → Security → Third-party apps.

## The script (what STEMwise fills in)

STEMwise fills in `CALENDAR_ID`, `TOKEN`, `URL` and the school year on the setup page.

```js
// STEMwise: sends your school calendar's all-day events once a day.
// Read-only: it never changes your calendar.
const CALENDAR_ID = "c_abc123@group.calendar.google.com"; // filled in by STEMwise
const TOKEN = "stw_cal_…";                                 // filled in by STEMwise; keep it private
const URL = "https://<this site>/api/school-calendar-push";    // filled in by STEMwise
const FIRST = "2026-07-01", LAST = "2027-06-30";           // this school year, filled in by STEMwise

function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sendSchoolCalendar").timeBased().everyDays(1).atHour(5).create();
  sendSchoolCalendar();
}

function sendSchoolCalendar() {
  const cal = CalendarApp.getCalendarById(CALENDAR_ID);
  if (!cal) throw new Error("Can't open the calendar. Is the Calendar ID right, and can you see it in Google Calendar?");
  const zone = cal.getTimeZone();
  const day = (d) => Utilities.formatDate(d, zone, "yyyy-MM-dd");
  const events = [];
  for (const e of cal.getEvents(new Date(FIRST + "T00:00:00"), new Date(LAST + "T23:59:59"))) {
    if (!e.isAllDayEvent()) continue;
    // A multi-day all-day event is one entry per date (the end date is exclusive).
    for (let d = e.getAllDayStartDate(); d < e.getAllDayEndDate(); d = new Date(d.getTime() + 86400000)) {
      events.push({ date: day(d), title: e.getTitle().slice(0, 200), uid: e.getId().slice(0, 300) });
    }
  }
  const res = UrlFetchApp.fetch(URL, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + TOKEN },
    payload: JSON.stringify({ timeZone: zone, events }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error("STEMwise said " + res.getResponseCode() + ": " + res.getContentText().slice(0, 200));
}
```

The manifest (`appsscript.json`), so Google asks for read-only access:

```json
{
  "timeZone": "America/Los_Angeles",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scheduletrigger"
  ]
}
```

A failed run (a throw) makes Google email the teacher, and STEMwise shows
"nothing sent for 3 school days". A daylight-saving note: dates are
formatted in the calendar's own zone, so an all-day event never shifts a
day.

## The teacher's steps (shown on the page, in this order)

1. In STEMwise: **Profile → School calendar → "Calendar is private? Send it
   with a script instead."** Paste your school calendar's **Calendar ID**
   (Google Calendar → the calendar's **Settings and sharing** → **Integrate
   calendar**). Click **Make my script**, then **Copy script**.
2. Open **script.google.com** (signed in to the Google account that can see
   the school calendar) and click **New project**. Name it "STEMwise
   calendar".
3. Select everything in the editor, delete it, and paste the script.
4. Click the gear (**Project Settings**), check **Show "appsscript.json"
   manifest file in editor**, go back to the editor (**< >**), open
   **appsscript.json**, and replace it with the second box from STEMwise
   (**Copy manifest**).
5. Click **Save** (the disk icon).
6. In the function menu next to **Run**, choose **setup**, then click
   **Run**.
7. Google asks for permission: **Review permissions** → choose your
   account. If it says "Google hasn't verified this app", click
   **Advanced** → **Go to STEMwise calendar (unsafe)**: it's your own
   script. Allow **See your calendars**, **Connect to an external
   service** and **Allow this application to run when you are not
   present**.
8. Back in STEMwise, the page shows **"Sent by your script · just now"**
   and the kinds of day it found. You're done: it sends again every
   morning around 5 AM.

If step 6 says the calendar can't be opened, check the Calendar ID and that
you can see the calendar in Google Calendar. If your school's Google
account doesn't allow scripts (some districts block Apps Script or outside
connections), use a personal Google account that can see the calendar, or
mark days by hand.

## What it needs (when built)

- **Migration** (shown to the user before it's applied):
  - `school_calendars.source` allows `'script'`;
  - `private.calendar_push_tokens (school_calendar_id pk, token_hash bytea unique, created_at, last_sent_at, sends_day date, sends_today int)`;
  - RPCs `make_calendar_push_token(p_calendar_id)` (teacher; returns the
    token once, replacing any old one), `revoke_calendar_push_token`
    (teacher), and `push_school_calendar(p_token, p_events, p_time_zone)`
    (anon, security definer, rate limited);
  - `save_school_calendar` deletes the token when the source changes away
    from `'script'`.
  - The daily cron skips `'script'` calendars (it lists `'google'` only
    already).
- **Route** `app/api/school-calendar-push/route.ts` (POST only, size check,
  JSON shape check with the same validation as `parseFeed`'s output).
- **UI**: the "Send it with a script" page, the status line, Stop / New
  token in School year settings, the "nothing sent for 3 school days"
  warning.
- **Tests**: DB (token hashed, wrong token refused, rate limit at 25,
  5,001 events refused, a revoked token refused, teacher marks still win,
  switching source deletes the token); route (413, 400 shapes, 401, 429);
  browser (make a script, push with the token like the script would, the
  status line, Stop the script).

## Open questions (recommendations)

1. **Token in the script, or in Script Properties?** Recommend in the
   script: one paste, and the script is private to the teacher. Script
   Properties would add a step for little gain.
2. **Show the script again later?** No: the token is only shown once. "New
   script token" makes a new script to paste.
3. **School-managed accounts that block Apps Script.** Can't be fixed on
   our side; the page says so and offers marking by hand.
4. **Several teachers at one school.** Each pastes their own script for
   now. A shared school calendar is a later idea.
