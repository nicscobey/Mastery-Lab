# Deploying the school calendar

Branch `school-calendar`, with `main` merged in (efcd3dd). Nothing is pushed
or deployed. The decisions behind it are in `school-calendar.md`.

## What goes live

- **One migration:** `supabase/migrations/20261220120000_mastery_lab_school_calendar.sql`.
  - It only adds things: new tables, nullable columns and functions. It
    changes nothing that already exists.
  - Hosted already has everything up to `20261219120000` (student Home),
    so this is the only migration that should be pending.
- **The app:**
  - Profile → School calendar;
  - a Needs attention entry on the teacher's Home;
  - `/api/school-calendar-sync`.
- **A new dependency:** `ical.js` 2.2.1.
- **A second Vercel cron** in `vercel.json`: `/api/school-calendar-sync`,
  daily at 12:00 UTC (4 or 5 AM Pacific).

## Checks (on `school-calendar` after the merge)

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 258/258 |
| DB | 247/247 |
| Browser (Chromium + WebKit) | see `README.md` |

## Two secrets

- **`CRON_SECRET`.**
  - Vercel sends it to cron routes as `Authorization: Bearer …`.
  - Without it, the sync route returns 401 and the daily sync never runs.
    Keep-alive doesn't check it, so it may not be set yet.
- **`CALENDAR_SYNC_KEY`.**
  - The cron route uses it to call the three sync functions open to
    signed-out callers.
  - The database keeps only its SHA-256, in `private.calendar_sync_keys`,
    and refuses any key it doesn't know.
  - The key must be at least 32 characters.

I didn't make, print or store either value. The steps below do it on your
Mac without the key ever being shown. The clipboard is cleared at the end.
I tested the hash command locally with a throwaway key: `shasum` gives
exactly what the database computes.

## Steps

Pick a time outside school hours.

### 1. Set the two secrets in Vercel (before the code goes live)

Vercel reads environment variables when it builds, so set them first.

1. In Terminal, copy a new random key to the clipboard (nothing is printed):

   ```sh
   openssl rand -hex 32 | tr -d '\n' | pbcopy
   ```

2. Open Vercel → the STEMwise project → Settings → Environment Variables →
   Add:
   - Key `CALENDAR_SYNC_KEY`, value: paste;
   - Environment: **Production** only;
   - mark it **Sensitive**;
   - Save.
3. Still with the key on the clipboard, print **only its hash** (64 hex
   characters; the hash is safe to show):

   ```sh
   pbpaste | shasum -a 256 | cut -d' ' -f1
   ```

   Keep this hash for step 3 below.
4. If `CRON_SECRET` isn't in that list yet:

   ```sh
   openssl rand -hex 32 | tr -d '\n' | pbcopy
   ```

   Add `CRON_SECRET` with that value, Production, Sensitive, then Save.
5. Clear the clipboard:

   ```sh
   printf '' | pbcopy
   ```

The key isn't saved anywhere else. If it's lost, make a new one (see
"Changing the key" below).

### 2. Dry run, then the migration (hosted)

From `school-calendar`:

```sh
npx supabase db push --remote --dry-run
```

It should list only `20261220120000_mastery_lab_school_calendar.sql`.
Then:

```sh
npx supabase db push --remote
```

The old code doesn't read the new tables, so the site is fine between this
step and the code going live.

### 3. Add the key's hash (hosted SQL editor)

Replace `<hash>` with the 64 characters from step 1.3. This is the hash,
not the key.

```sql
insert into private.calendar_sync_keys (key_hash) values (decode('<hash>', 'hex'));
```

### 4. Spot-check (hosted SQL editor)

```sql
select
  (select count(*) from information_schema.tables where table_schema = 'public'
     and table_name in ('school_calendars','school_periods','day_types','day_type_times',
                        'school_days','calendar_changes','lab_deadline_changes')) as tables_7,
  (select count(*) from private.calendar_sync_keys where retired_at is null) as keys_1,
  (select count(*) from information_schema.columns where table_schema = 'public'
     and table_name = 'classes' and column_name = 'school_period_id') as col_1,
  has_function_privilege('anon', 'public.calendars_to_sync(text)', 'execute') as anon_sync_true,
  has_table_privilege('anon', 'public.school_calendars', 'select') as anon_read_false;
```

Expected: 7, 1, 1, true, false.

### 5. The code

```sh
git checkout main
git merge --ff-only school-calendar
git push origin main
```

Wait for Vercel to show Ready.

## On the live site

1. Sign in as a teacher: Profile shows a **School calendar** card, and the
   page shows the setup steps.
2. **With a Google calendar:** paste the school's Calendar ID. The kinds of
   day appear (Day A, Day B, special days) along with "N other events
   ignored".
3. Set times for Day A, copy them for Day B, and link a period. Its
   option shows "· A days · 8:00 AM–8:50 AM" (or whatever times you set).
4. **Year view:** click a day to see its periods; mark one "No school",
   then "Go back to the school calendar".
5. **The cron:** Vercel → Settings → Cron Jobs → `/api/school-calendar-sync`
   → **Run**. The log should show a 200 with
   `{"ok":true,"synced":N,"failed":0}`.
   - **401:** `CRON_SECRET` is missing.
   - **503 "not configured":** `CALENDAR_SYNC_KEY` is missing.
   - **502:** the key's hash isn't in the database, or doesn't match.
6. Home: no school-calendar entry in Needs attention unless something
   needs doing.
7. Students: nothing changes for them yet.

## Changing the key (if it leaks or is lost)

1. Make a new key and add its hash (steps 1 and 3).
2. Update `CALENDAR_SYNC_KEY` in Vercel and redeploy.
3. Retire the old key:
   `update private.calendar_sync_keys set retired_at = now() where id = <old id>;`

## Risks

- **Fetching Google:** the sync reads each teacher's public Google feed
  (10-second timeout, 5 MB cap). If Google is down, the last good days
  stay in use, and teachers only hear about it after 3 days of failures.
- **Vercel cron limits:** this is the project's second cron. If the
  Vercel plan refuses another cron, the build fails at deploy. Remove the
  entry from `vercel.json` and use Sync now until the plan allows it.
- **Rollback:** revert the code alone. The tables can stay, because no
  old code reads them.
