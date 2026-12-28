# Go-live checklist

Production = **Vercel** (the Next.js app) + **your hosted Supabase project**
(database and sign-in). Do the steps in order. Nothing here involves the
Canvas integration yet. That comes after this is live.

Placeholders: `<project-ref>` is your Supabase project ID (the
`https://<project-ref>.supabase.co` part of its URL). `<app-domain>` is the
address Vercel gives you, e.g. `stemwise.vercel.app`.

> **Already live?** Later changes add migrations. After `git push`, run
> `npx supabase db push --remote --dry-run`; it lists only the new ones. Then
> `npx supabase db push --remote`. Vercel redeploys from GitHub by itself.

## 1. Code on GitHub

From the project folder, in your terminal:

```bash
git push -u origin main
```

`main` already contains everything.

## 2. Database: push the migrations to hosted Supabase

> These commands change your hosted database. They create all STEMwise
> tables, functions and security rules (18 migrations). Run them on a project
> with no data you care about.

```bash
npx supabase login                               # opens the browser once
npx supabase link --project-ref <project-ref>    # asks for the database password
npx supabase db push --remote --dry-run          # lists the 18 migrations; changes nothing
npx supabase db push --remote                    # applies them (asks to confirm)
```

**Use `--remote`.** Without it, this version of the CLI targets your *local*
database and just reports "Local database is up to date". The first line of
the output names the target; it should say `project mastery-lab`.

**Check:** in the Supabase dashboard's **Table Editor**, schema `public`
should list 33 tables (`classes`, `questions`, `practice_events`, …).

## 3. Supabase dashboard settings

**Authentication → URL Configuration:**
- **Site URL:** `https://<app-domain>`
- **Redirect URLs:** add `https://<app-domain>/auth/confirm`

**Authentication → Sign In / Providers → Email:**
- **Confirm email: ON.**

**Authentication → Emails → SMTP settings:**
- Supabase's built-in sender is limited to a few emails per hour, which is
  fine for trying things out but not for real sign-ups.
- For production, add an SMTP provider (e.g. Resend, Postmark, Amazon SES,
  or your school's).
- Students coming from Canvas won't need email. This is only for accounts
  created on the website.

**Project Settings → Data API:**
- **Exposed schemas:** `public` and `graphql_public` only. **`private` must
  not be listed.**

**Project Settings → API Keys:**
- Copy the **publishable key** (`sb_publishable_…`) for step 4.
- The **Project URL** isn't on this page. It's `https://<project-ref>.supabase.co`
  (also shown under **Project Settings → Data API** and the **Connect**
  button). Nothing after `.co`: not `/rest/v1`, not a trailing `/`.
- **Don't copy the secret or service-role key into the app yet.** It's only
  needed later, for Canvas.

(The database design's §16.2 has the same checks with background.)

## 4. Vercel

1. In Vercel: **Add New… → Project → Import** `nicscobey/Mastery-Lab`.
2. **Framework preset:** Next.js (detected). Root directory: the repository
   root. Build and output settings: the defaults.
3. **Optional Integrations → Supabase: don't click Add.** It would create or
   connect a separate Supabase project and copy secret keys (service-role,
   database passwords) into Vercel. The app doesn't use them.
4. **Environment Variables** (Production and Preview):

   | Name | Value | Type |
   |---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co`, nothing after `.co` | **Config** |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_…` key | **Config** |
   | `CRON_SECRET` | any long random string, e.g. from `openssl rand -hex 32` | Sensitive (Production only) |

   - Vercel warns that `NEXT_PUBLIC_` values are visible in the browser. That's
     intended for these two (the browser needs them to sign in), so keep the
     names and choose **Config**. A variable saved as a secret can't be
     switched to Config: remove it and add it again.
   - `CRON_SECRET` protects the daily keep-alive (step 7): Vercel sends it
     automatically, and other callers are refused.
   - **After changing any variable, redeploy** (Deployments → **⋯** →
     **Redeploy**). `NEXT_PUBLIC_` values are built into the site, so a saved
     change has no effect until then.
   - **"Invalid path specified in request URL"** when signing up means the
     Supabase URL has something after `.co`. Fix it and redeploy.

5. **Deploy.** The production address (`<app-domain>`) is under **Domains**
   on the project page (and is what **Visit** opens). Use that, not the longer
   per-deployment address. Then set the Site URL and Redirect URLs in step 3.

## 5. Your admin account (production)

1. Open `https://<app-domain>/signup` and create your account with your
   school email. Confirm it from the email.
2. In Supabase: **SQL Editor → New query**. Replace the email and run:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'you@yourschool.org'
   on conflict do nothing;
   ```

3. **To also be a teacher** (before Canvas makes this automatic), create an
   invitation for yourself in the same SQL editor. Replace **both** emails.
   The **Results** tab shows one row, `invitation_code`, with a 32-character
   code; redeem it at `https://<app-domain>/invite`.

   ```sql
   do $$
   declare v_admin uuid := (select id from auth.users where email = 'you@yourschool.org');
   begin
     if v_admin is null then
       raise exception 'No account with that email';
     end if;
     perform set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
     set local role authenticated;
     perform set_config('mastery_lab.invite_code', public.create_teacher_invite('you@yourschool.org'), false);
   end $$;
   select current_setting('mastery_lab.invite_code') as invitation_code;
   ```

   Running it again cancels the unused code and makes a new one. A
   permission error means step 2 (admin) hasn't run.

## 6. Smoke test (about 10 minutes)

In a normal window, as yourself (teacher):

1. Create a class and note its join code.
2. Question Bank: create an objective and add 10 questions (or **Import from
   Canvas**). Make them active.
3. Reviews: create a review, add the objective, publish it, and assign it to
   the class as Practice.

In a private window, as a test student (any email you can receive):

4. Sign up, confirm the email, and join with the code.
5. Open the assignment, start practice, enter full screen, answer a few cards,
   switch tabs once (the card should be voided), and end the session.

Back as the teacher:

6. The dashboard shows the assignment's progress and the student **on watch**.
   Details shows the activity log.

## 7. Afterwards

- **Keep-alive:** free Supabase projects pause after a week of low
  activity. `vercel.json` schedules a daily job (12:00 UTC) that calls
  `/api/keep-alive`, which makes one tiny database request. **Check** after a
  day: Vercel → your project → **Settings → Cron Jobs** lists
  `/api/keep-alive`, and its logs show status 200.
- **Before real classes, upgrade Supabase to Pro** anyway: the free plan has
  no restorable backups, and real grades will live there. Until then,
  a weekly locked copy is kept in a separate private repository
  (`docs/backups.md`).
- Local development keeps using your local Supabase (`.env.development.local`
  overrides `.env.local`).
- **Next:** the Canvas integration (`docs/canvas-integration-design.md`). Its
  setup adds environment variables in Vercel and a secret in Supabase Vault,
  and your Canvas admin installs the tool. A separate guide will cover those.
