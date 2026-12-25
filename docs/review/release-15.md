# Release 15: co-teachers and school years, joined (Dec 24, 2026)

Branch `claude/release-15`, on release 14's final commit (`2a961236`). It joins:

| Piece | Review and hand test |
| --- | --- |
| Co-teachers, helpers and private notes | `docs/review/co-teachers.md` |
| School years, new classes and past classes | `docs/review/school-years.md` |

Nic approved both to go live once tested (Dec 24, 2026).

## Migrations, database first, in this order

After release 14's seven:

1. `20270901120000_mastery_lab_class_staff.sql`
2. `20270902120000_mastery_lab_staff_functions.sql`
3. `20270903120000_mastery_lab_class_teachers_and_notes.sql`
4. `20271015120000_mastery_lab_school_years.sql`
5. `20271016120000_mastery_lab_admins_make_classes.sql`
6. `20271017120000_mastery_lab_copy_class.sql`
7. `20271018120000_mastery_lab_closed_classes.sql`

The October four differ from the ones on `claude/school-years`: use these. Put the app live right
after: until then a teacher who isn't an admin sees an error if they try to make a class.
Afterwards, both of these should be 0:

```sql
select count(*) from public.class_staff;
select count(*) from public.courses where closed_at is not null;
```

## What joining them changed

- **A past class shared by several teachers** is under each one's Past years. Once it's closed,
  each can look at what was theirs, and nobody changes anything.
- **Copying:** the main teacher and a co-teacher with every period can copy a class into another
  one they have all of. So a teacher who was handed a class can copy it into their own. Everything
  in the copy belongs to the new class, files and pictures stay with it, and Undo still works.
  Helpers and co-teachers of some periods can't copy.
- **Work given to only some students** is copied without dates, since those students aren't in
  the new class.
- **Asking to change a grade, and showing questions after closing,** is for the main teacher and
  co-teachers with every period.
- **Admin** shows a class's main teacher, also after it was handed over.
- **Observers** find a student's past years at the bottom of that student's Home.
- **Helpers see student groups,** to look at and print (Nic asked, Dec 24).
- **"Grading this now" goes away at once** when that person closes the page. It could stay up to
  90 seconds.

## Checks

In the cloud, Dec 24, 2026, on this version:

- **Database:** every test file passes.
- **Browser, Chromium:** every test but the 3D labs passes (634), with new ones for a closed class
  with several teachers and for a helper looking at groups.
- **Types, lint and unit tests** pass, except one unit test that needs the internet.

**Live Dec 24, 2026** (`ff7b783c`, release 15): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51683694157) passed (browser, Chromium and WebKit: 901 passed, 0 failed; database 977; unit 1,124), and Mac-only 72 passed, 0 failed.

- Stored scores and grades were the same before and after the migrations. Functions, views, access
  rules, triggers and table grants on the live database match a freshly built one. Two functions
  differ (`loop_epoch`, `lab_is_available`); this release didn't change either.
- No one was added to a class and no class was closed by the migrations (both counts 0).
- Only tests changed after the cloud's checks: each browser's run adds its own teacher (both had a
  "Mr. Osei"), looks only at what's on screen, and closes its windows.

## Hand test, for what's only here

1. As an admin, make a class for this year. As its teacher, open it, then **Settings**, and add a
   second teacher as a co-teacher for every period.
2. Hand the class over to that second teacher.
3. As the second teacher, open **My Classes**, then a past class or the shared one, and copy a unit
   into a class of your own. Open the copy, and change something in it.
4. As a helper, open **Students**, then **Groups**. You can look and print, not change.
5. As an admin, close that class's year. Everyone who taught it still opens it from **Past years**.
