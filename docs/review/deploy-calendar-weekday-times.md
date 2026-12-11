# Deploy: calendar-weekday-times (2026-12-10)

What ships: bell times by weekday, and kinds of day for any school's schedule
(no Day A/B in the code). Notes: `docs/review/calendar-weekday-times.md`.

One migration: `supabase/migrations/20261220140000_mastery_lab_weekday_times.sql`.
- It adds a table (`day_type_time_sets`), two columns (`day_types.parent_id`,
  `day_type_times.set_id`), and new and replaced functions.
- Existing times become each kind of day's "Every weekday" set, so every date
  keeps the times it has today.
- The live code works with it: its `save_day_type_times` call still resolves
  and saves "Every weekday", the cron ignores the extra column, and the A/B
  columns it reads are still there. So the **database goes first**.

## Steps

1. **Dry run** (on the branch, or on main after step 3):
   ```sh
   npx supabase db push --dry-run
   ```
   Expect exactly one migration: `20261220140000_mastery_lab_weekday_times.sql`.
   If anything else is listed, stop.
2. **Push it:**
   ```sh
   npx supabase db push
   ```
   Then spot-check in the hosted SQL editor:
   ```sql
   select to_regclass('public.day_type_time_sets') is not null as sets_table,
          (select count(*) from public.day_type_times where set_id is null) as times_without_set,
          to_regproc('private.day_title_base') is null as ab_function_gone,
          (select count(*) from public.day_types d
            where d.times_set_at is not null
              and not exists (select 1 from public.day_type_time_sets s where s.day_type_id = d.id)) as kinds_missing_sets;
   ```
   Expect `true, 0, true, 0`.
3. **Fast-forward main and push** (main is at `2e0df21`, the branch's base):
   ```sh
   git checkout main
   git merge --ff-only calendar-weekday-times
   git push origin main
   ```
4. Wait for Vercel to show the deploy as **Ready**.

No environment variables change.

## Live checks

1. **Profile → School calendar.** Your kinds of day are listed as before, and
   the special days say "using Day A times" / "using Day B times" where they
   have none of their own.
2. **Paste your school's rows** (below). Then check the summary on Day A:
   "Mon & Fri · Wed", and on Day B: "Tue · Thu · Fri".
3. **Click a Wednesday Day A** in the year view: your linked periods show the
   Wednesday times. Click a Monday: the Monday times.
4. A class page's **"Next class"** for a Day A period shows the right time
   for that weekday.
5. The next morning, the daily sync runs as before.

## If something's wrong

- **Code:** push the previous main (`2e0df21`) again. The old code works with
  the new database: due times and "Next class" come from the new functions,
  and it saves "Every weekday" times. Its School calendar page doesn't know
  about weekday sets, though: a kind of day with several sets shows them
  mixed in one grid there, so don't edit those kinds of day until the new
  code is back.
- Don't undo the migration by hand. If you need to, ask first: the new sets
  would have to be folded back into one set per kind of day.
