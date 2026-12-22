# Review: roles, step 1–3 (parents and the Admin page)

Branch `roles`, from `ui-polish` (it changes the same navigation, Home and
Profile files, so it builds on them). Not pushed: waits for "deploy".
Design: `docs/roles-design.md` (with the decisions for you at its end).
You asked for parents to "mimic the access they currently would get in
canvas": this is Canvas's linked Observer, read-only, limited to the
parent's own linked students.

## What's built

- **Student › Profile › Family access:** "Make a family code" shows a
  6-character code once (works once, for 7 days; a new code stops the
  old one) and lists who is linked. A student can't unlink anyone (as in
  Canvas); that will be the teacher's or admin's (step 5).
- **Parents:** a parent signs up like anyone (the sign-up page now says
  so), then follows "A parent or guardian? Enter a family code" on Home,
  or goes to `/family`. Once linked, **Home is their Family page**: for
  each student, what's coming up, their classes and teachers, and how many
  skills are Proficient; "See everything" opens the student's page (the
  next three weeks, the last week, every skill's level by class). A
  parent's navigation has only Home. Nothing is clickable into the
  student's work, and nothing can be changed.
- **Admin page** (`/admin`, and Admin in the navigation for admins only):
  the school's teachers with their emails, "Invite a teacher" (shows the
  code once, as the database already did), invitations waiting with
  "Cancel invitation". Until now inviting a teacher needed SQL.

**Not yet (next steps in the design):** released scores and feedback for
parents, each due item's status (Done, Late, Missing), teachers seeing
"1 parent linked" on a student's page, and admins removing a link or a
teacher.

## Migrations

Two, both new things only; nothing existing changes.

1. `20270215120000_mastery_lab_parent_role.sql`: adds `parent` to
   `app_role` and `parent_link` to `code_attempt_kind` (own file: Postgres
   can't use a new enum value in the transaction that adds it).
   **Can't be undone** without rebuilding the type, but unused values are
   harmless.
2. `20270215120100_mastery_lab_parents.sql`:
   - `parent_links (parent_id, student_id)`: RLS, readable only by the two
     people in the link (and admins). No one writes it directly.
   - `parent_family_codes`: only the code's SHA-256 hash, one use, 7 days.
     RLS on with a policy that shows nothing, and no table privileges.
   - `make_family_code()`, `my_family()`: students only
     (`require_role('student')`).
   - `link_family_code(code)`: anyone signed in; rate-limited with the
     class-code limit (5 wrong in 15 minutes, 20 a day), logged in
     `enrollment_code_attempts`; unknown, used, expired and own codes all
     get the same answer. A right code adds the `parent` role and the link.
   - `my_linked_students()`, `parent_student_view(student)`: **fail
     closed**: null unless the caller has the parent role *and* a link to
     that student. Only the student's active periods in classes that
     aren't archived; due items are exactly what the student's own
     calendar feed shows (opened, not hidden, not archived); skill levels
     from `student_skill_status`. Never answers, scores, extra time or
     other students.
   - All security definer with `search_path = ''`; execute revoked from
     public, anon and service_role, granted to authenticated only.

**Database first?** Yes: the new tables and functions are unused by the
current code, so the database can go live before the code.

**Local database:** the enum migration is applied. The second one is
**not**: your local database is missing a run of earlier migrations
(`private.unit_shown` from `20270130120000` isn't there, for example), so
it can't apply alone, and catching the local database up is yours to
decide. The DB suite and the browser suite run every migration on fresh
databases, so both are tested.

## Decisions (mine, with alternatives)

1. **"Family code"** on screen instead of Canvas's "pairing code":
   plainer. Alternative: "pairing code" for parents who know Canvas.
2. **A parent with no class of their own gets the Family page as Home**
   and only Home in the navigation. A student or teacher who is also a
   parent keeps their Home and gets a **Family** link. Alternative: a
   role switcher.
3. **One code at a time per student**; making a new one stops the old.
   Alternative: several codes at once (one per parent).
4. **Parents see three weeks ahead and one week back.** Alternative: the
   whole term.
5. **Teachers can link as parents of their own children** (a teacher is
   also a parent). Only students make codes.
6. **Admins see teachers' emails** from their accepted invitations; a
   teacher made by hand before invitations shows only a name.
7. **The admin icon reuses the Reports icon** for now.

## Security self-review

- New tables have RLS; the codes table has no readable rows and no
  privileges; links are readable only by the two people in them.
- Every new function checks the caller (`require_role`, `require_user`
  plus the link) and sets `search_path = ''`.
- Tested **as the parent** (`supabase/tests/parents.test.mjs`, 7 tests):
  linked vs not linked; a classmate, a stranger, the teacher and a parent
  role given by hand without a link all get nothing; the student's tables
  and the skill view show the parent nothing; codes can't be read; used,
  replaced, expired and own codes refused; guessing is rate-limited and a
  refused try doesn't use up the code; removed from a period and archived
  class drop out; practice not yet open doesn't show.
- `catalog.test.mjs` names the 2 new tables and 5 new functions.

## Checks

All on this branch, with `ui-polish` merged in:

- Typecheck, lint, build: pass. Unit tests: 752 pass (2 new).
- DB suite: 604 pass (8 new parent tests, catalog updated).
- New browser spec `86-family` (Chromium and WebKit): 13 pass.
- **Full browser suite** (`npm run test:e2e`, screen kept awake): **539
  passed, 0 failed**, 18 skipped, in 33 minutes.

## Hand test

Use two browsers (or one normal and one private window).

1. As the TEST student: Profile › Family access › **Make a family code**.
   A 6-character code shows, with when it stops working.
2. In the other window, create a new account (any email you can use), and
   on Home follow **"A parent or guardian? Enter a family code"**.
3. Type the code wrong once: a plain message says what to do. Then the
   right one: "You're linked to …".
4. Go Home: it's the Family page. Is what's there what you'd want a
   parent to see? (Coming up, classes and teachers, skills Proficient.)
5. Open **See everything**: the next three weeks, the last week, and every
   skill's level. Anything a parent shouldn't see?
6. As the student again, reload Profile: the parent is listed under
   Family access.
7. As yourself (admin): **Admin** in the navigation shows the teachers.
   Invite a test email, see it under Invitations waiting, then cancel it.
8. On a phone, the parent's Family page reads well at phone width.
