# Admin: four tabs, and People (Dec 24, 2026)

Branch `claude/admin-people`, on main `b3d919c`. How it works: `docs/admin-pages-design.md`.
Build and deploy approved by Nic (Dec 24), once built and tested.

- **Admin has four tabs:** People, Classes, School years, Grading. What was on one long page
  is now under its own tab; Classes is still a plain list.
- **People:** find anyone by name, email, class or student.
- **A person's page** says whether they can sign in, and fixes it: turn sign-in off or on,
  sign out everywhere, change a name or an email, remove an observer, make a teacher an admin.
- **Changes by admins** are listed on each person's page.

## Migrations

`20270815120000_mastery_lab_admin_people.sql`. **Database first:** the app that's live now
keeps working with it. It adds two tables, eight functions and one trigger, and:

- **Every request to the database now runs one small check first** (`check_sign_in`, a setting
  on the `authenticator` role). It's what ends a sign-in at once. To undo only that:
  `alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`
- `tg_append_only` lets an admin role be taken away again (only from inside `admin_set_admin`).

After the deploy, check that the setting took (it should name the function):

```sql
select rolconfig from pg_roles where rolname = 'authenticator';
```

## Decisions to look at

1. **Any admin can make a teacher an admin,** or stop them being one. Never yourself.
2. **Turning off sign-in deletes nothing.** Observers of that student still see the grades.
3. **A teacher with classes can still be turned off,** after a warning.
4. **A changed email isn't confirmed by a link:** it works at once, with the same password.
5. **Only current classes show.** Archived ones don't.

## Checks

- Browser checks: the whole suite in Chromium in the cloud, 624 passed. After it, the short messages
  with Undo were found not to show on Admin; that's fixed, and the Admin checks ran again.
- Database checks: all pass. Unit tests, types and lint: pass (one unit test needs the internet, so
  it can't run in the cloud).
- **Live Dec 24, 2026** (`a2bff763`, release 14): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51669977662) passed (browser, Chromium and WebKit: 867 passed, 0 failed; database 933; unit 1,098), and Mac-only 72 passed, 0 failed.

## Hand test

1. Open **Admin**. It opens on **People**. Type part of a student's name, then a class's name.
2. Press **Observers**, then **Everyone**.
3. Open a test student's account you can sign in to on your phone, and sign in there.
4. On the computer, press **⋯** and **Turn off sign-in**. Read what it says, and turn it off.
5. On the phone, open any page: it goes to Sign in, and signing in says it's turned off.
6. Press **Turn it back on**. The phone can sign in again.
7. Press **⋯** and **Change name**, change it and change it back. Both are under Changes by admins.
8. Open a teacher, tick **is an admin**, and untick it.
9. Look at the other three tabs: Classes, School years, Grading.
