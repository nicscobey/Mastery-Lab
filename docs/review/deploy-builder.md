# Deploying builder (one-page builder, steps 1–4)

Prepared 2026-12-11. **Nothing has been pushed, deployed or run against
hosted.** You run every step below.

## Where things stand

- **Branches:** `builder` contains `main` (9948d07, the same as
  `origin/main` here), so `main` can fast-forward to it.
- **New migrations,** compared with `origin/main`:
  1. `20261221120000_mastery_lab_gradebook.sql`: gradebook categories and
     course defaults. Additive: two tables, two columns, two triggers on new
     items.
  2. `20261222120000_mastery_lab_assessment_page.sql`: the assessment page,
     Due and the grade lock, access codes and "Lock after N wrong codes",
     and "assessment" wording in database messages.
- **New environment variables:** none. (`STEMWISE_DEV_PAGES` is for local
  dev pages only and is ignored in production.)
- **Checks:** see "Results" at the end of `docs/review/builder.md`.

## Order: database first, then code

The old code keeps working on the new database:

- the old functions (`publish_test`, `assign_test`, `update_test`,
  `update_test_period`, Close now) stay, and a trigger fills Due from them;
- `start_assessment_attempt` gains an optional second argument, so the old
  page's call (assignment only) still matches;
- nothing the old code reads is dropped or renamed.

Code first would break pages for a few minutes, because they would call
functions that don't exist yet (`new_assessment`, `assign_assessment`,
`save_gradebook_categories`, …).

Do it **outside school hours**: the second migration replaces
`start_assessment_attempt` and other test-taking functions while they may
be in use.

## Steps

1. **Dry run.** On `builder`:
   ```bash
   npx supabase db push --remote --dry-run
   ```
   It should list exactly the two migrations above, in that order. If it
   lists anything else, stop. (It needs your Supabase login; from here it
   hung at the "Target" line.)
2. **Apply both migrations:**
   ```bash
   npx supabase db push --remote
   ```
3. **Spot-check hosted** (SQL editor). Each should return what's shown:
   ```sql
   -- 1: both new tables exist (two non-null names)
   select to_regclass('public.gradebook_categories'), to_regclass('public.course_defaults');
   -- 2: every period with a close time has a Due (0)
   select count(*) from public.assessment_assignments where closes_at is not null and due_at is null;
   -- 2: the new start function, callable by signed-in users (true)
   select has_function_privilege('authenticated', 'public.start_assessment_attempt(uuid, text)', 'execute');
   -- 2: nothing in the app's schemas sleeps (0)
   select count(*) from pg_proc
    where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosrc ilike '%pg_sleep%';
   ```
   If the live app reports "could not find the function" afterwards, run
   `notify pgrst, 'reload schema';` once.
4. **Move `main` forward:**
   ```bash
   git checkout main
   git merge --ff-only builder
   ```
5. **Push:** `git push origin main`. Vercel builds and deploys `main`.

## What to check on the live site

As a teacher:

- **Class settings:** gradebook categories save; course defaults (time
  limit, shuffles, which attempt counts, "Lock after N wrong codes") save.
- **+ Add to unit → Assessment** opens a new "Untitled assessment" page;
  questions, Settings and Periods & dates save with the saved state shown.
- **Assign** a short assessment to one period with an access code.
- An existing test from before the deploy still opens, and its periods
  show Due.

As a test student, on that assessment:

- A wrong code says "That access code isn't right." and empties the box.
- Another try within 2 seconds says "Wait a moment and try again." and
  keeps what you typed; after 2 seconds it's checked again.
- The right code (exact case) starts the attempt.

## Rollback

Revert the code (redeploy the previous `main`). Both migrations can stay:
the old pages don't read the new tables or columns, and the old functions
still work.
