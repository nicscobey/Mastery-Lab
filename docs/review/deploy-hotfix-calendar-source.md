# Deploy: hotfix-calendar-source (2026-12-10)

What ships:
- the school calendar's "Mark days by hand instead" / "Use a Google Calendar
  instead";
- connect no longer saves a calendar that can't be read;
- school website calendar links, fetched safely;
- timed "Day A"/"Day B" events count.

Notes: `docs/review/hotfix-calendar-source.md`.

One migration: `supabase/migrations/20261220130000_mastery_lab_calendar_links.sql`.
- It holds two `create or replace function` statements with the same
  signatures. It changes no tables and no grants.
- The live code works with it. `save_school_calendar` only accepts more, and
  a sync only keeps more past days. So the database goes first and the code
  after.

## Steps

1. **Check what would be pushed** (from the repo, on the hotfix branch or
   after step 3):
   ```sh
   npx supabase db push --dry-run
   ```
   Expect exactly one migration: `20261220130000_mastery_lab_calendar_links.sql`.
   If anything else is listed, stop.
2. **Push the migration:**
   ```sh
   npx supabase db push
   ```
   Then spot-check it in the hosted SQL editor:
   ```sql
   select (select prosrc from pg_proc where proname = 'save_school_calendar') ~ 'calendar link' as links,
          (select prosrc from pg_proc where proname = 'apply_calendar_sync') ~ 'no longer has is kept' as window_kept;
   ```
   Expect `true, true`.
3. **Fast-forward main and push** (main is at `602947a`, the branch's base):
   ```sh
   git checkout main
   git merge --ff-only hotfix-calendar-source
   git push origin main
   ```
4. Wait for Vercel to show the deploy as **Ready**.

No new environment variables. CALENDAR_SYNC_KEY and CRON_SECRET are unchanged.

## Live checks

1. **Profile → School calendar.**
   - If the private Google calendar is still saved: the red "This calendar
     isn't public…" shows with "No days have synced yet.", and a **Mark
     days by hand instead** button.
   - Click it, then **Mark days by hand**. Enter the first and last day if
     asked.
   - It says "Now marked by hand", the usual week shows, and your kinds of
     day and bell times are still there.
2. **Switch to the school's link.** Click **Use a Google Calendar
   instead**, paste
   `webcal://www.pacificachristian.org/about/calendar/?export=1&t=1796953589&outlook=1`
   and click **Connect**.
   - Expect "Connected. Synced: N school days." (about 100 from mid-October
     on).
   - If you filled the year from the usual week in check 1, the message
     says those days still win. Use **School year settings → Clear my marks
     and use the school calendar**.
   - The sync status shows the link as `https://…`.
3. **Kinds of day:** Day A, Day B, Day A - Late Start, Day B - Late Start,
   Day B - Thanksgiving Potluck and the others are listed. Set any new
   ones' times.
4. **School year settings:** the first day of school will say Oct 13 (the
   feed starts there). Set the real first day.
5. **Next morning:** the status says "Synced today …", from the daily sync.
6. Optional: on a test teacher, try connecting a private Google Calendar
   ID. The error shows, the setup stays, and "My school doesn't have one"
   is there.

## If something's wrong

- **Code:** push the previous main (`602947a`) again. The new database
  functions work with the old code, so the database needs no rollback.
- **The migration itself:** re-run the two function bodies from
  `20261220120000_mastery_lab_school_calendar.sql` (`save_school_calendar`
  and `private.apply_calendar_sync`) as `create or replace`. Only do this
  if the old code is live again.
