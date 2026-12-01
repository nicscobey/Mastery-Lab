# Go-live checklist

Production = **Vercel** (the Next.js app) + **your hosted Supabase project**
(database and sign-in). Do the steps in order. Nothing here involves the
Canvas integration yet. That comes after this is live.

Placeholders: `<project-ref>` is your Supabase project ID (the
`https://<project-ref>.supabase.co` part of its URL). `<app-domain>` is the
address Vercel gives you, e.g. `mastery-lab.vercel.app`.

## 1. Code on GitHub

From the project folder, in your terminal:

```bash
git push -u origin main
```

`main` already contains everything.

## 2. Database: push the migrations to hosted Supabase

> These commands change your hosted database. They create all Mastery Lab
> tables, functions and security rules (17 migrations). Run them on a project
> with no data you care about.

```bash
npx supabase login                               # opens the browser once
npx supabase link --project-ref <project-ref>    # asks for the database password
npx supabase db push --dry-run                   # lists the 17 migrations; changes nothing
npx supabase db push                             # applies them (asks to confirm)
```

**Check:** in the Supabase dashboard's **Table Editor**, schema `public`
should list 32 tables (`classes`, `questions`, `practice_events`, …).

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
- Copy the **Project URL** and the **publishable key** (`sb_publishable_…`)
  for step 4.
- **Don't copy the secret or service-role key into the app yet.** It's only
  needed later, for Canvas.

(The database design's §16.2 has the same checks with background.)

## 4. Vercel

1. In Vercel: **Add New… → Project → Import** `nicscobey/Mastery-Lab`.
2. **Framework preset:** Next.js (detected). Root directory: the repository
   root. Build and output settings: the defaults.
3. **Environment Variables** (Production and Preview):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_…` key |
   | `CRON_SECRET` | any long random string, e.g. from `openssl rand -hex 32` (Production only) |

   `CRON_SECRET` protects the daily keep-alive (step 7): Vercel sends it
   automatically, and other callers are refused.

4. **Deploy.** Note the production address (`<app-domain>`) and, if it
   differs from what you used in step 3, update the Site URL and Redirect URLs
   there.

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
   invitation for yourself in the same SQL editor. It prints a 32-character
   code; redeem it at `https://<app-domain>/invite`.

   ```sql
   do $$
   declare v_admin uuid := (select id from auth.users where email = 'you@yourschool.org');
   begin
     perform set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
     set local role authenticated;
     raise notice 'Invitation code: %', public.create_teacher_invite('you@yourschool.org');
   end $$;
   ```

   (The code appears under **Messages/Notices**.)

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
  no restorable backups, and real grades will live there.
- Local development keeps using your local Supabase (`.env.development.local`
  overrides `.env.local`).
- **Next:** the Canvas integration (`docs/canvas-integration-design.md`). Its
  setup adds environment variables in Vercel and a secret in Supabase Vault,
  and your Canvas admin installs the tool. A separate guide will cover those.
