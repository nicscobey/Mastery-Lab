# Co-teachers, helpers and private notes (Nic, Dec 24, 2026)

Branch `claude/co-teachers`, on release 14 (`claude/release-14`). How it works and why:
`docs/co-teachers-design.md`.

- **Class Settings › Teachers:** the main teacher adds a **co-teacher** (everything except
  adding teachers or archiving) or a **helper** (sees students and grades), for every period
  or some, all year or until a date.
- **Grading together:** who has a student's work open, who gave each score, and every change.
- **Private notes** on a student's page: Only me, or the class's teachers.
- Students and observers see **Your teachers**.

## Migrations

After release 14's seven (August 1 to 17, 2027). **Database first;** the app that's live before works with them, and nobody is on anybody
else's class until a teacher adds them.

1. `20270901120000_mastery_lab_class_staff.sql`: who's on a class, and what they can read.
2. `20270902120000_mastery_lab_staff_functions.sql`: changes the teacher functions in place.
   It stops, changing nothing, if one isn't the version it expects.
3. `20270903120000_mastery_lab_class_teachers_and_notes.sql`: adding people, names for
   students, notes, and grading together.

Spot check (0, 0, then a number above 200):

```sql
select count(*) from public.class_staff;
select count(*) from public.student_notes;
select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%private.act_teacher(%';
```

## Decisions to look at

1. **A co-teacher of only some periods can't change class settings,** since those reach
   every period.
2. **Only teachers already at the school can be added,** and nobody has to accept. They're
   told, and can leave.
3. **After a handover, only the new main teacher can hand the class back.**
4. **Canvas import stays with the class's first teacher.**
5. **Dismissing a student from "Needs attention" is for the whole class,** not one teacher.
   So is dismissing a question students reported, which co-teachers see and helpers don't.
6. **"Grading this now" doesn't lock anything.** Next student skips that work; you can open it.
7. **Helpers don't see class codes,** and students see a helper's name, never an address.
8. **Helpers read and write the notes shared with the class's teachers,** for students in
   their periods.
9. **Helpers see student groups** (Nic asked, Dec 24) for their periods, and can print them, but not
   change them. "Who gets it" is for co-teachers. Lists that said "only you
   see" say "only the class's teachers" once someone else teaches the class.
10. **Admin › People** counts the classes a teacher helps with among theirs.
11. **Helpers don't see a student's observers,** since that panel now has their emails.
12. **Merging two classes** doesn't bring the other class's teachers along.

## Checks

In the cloud, Dec 24, 2026:

- **Database:** `co-teachers.test.mjs` (each rule, tried as a main teacher, a co-teacher, a
  helper, a helper of one period, a stranger, a student and an observer) passes. The whole
  suite passed before joining release 14; after joining, the files for what changed did.
- **Browser, Chromium:** the whole suite but the Mac-only files, before joining observers. After joining:
  co-teachers, students, observers, Help, admin People, grades, overview and semesters.
  They found one problem that came with Help, fixed here: in the slim menu Help jumped up when
  the person's name arrived after it.
- **Unit tests, types and lint** pass (one address test needs the internet, which the cloud
  doesn't have).

**Live Dec 24, 2026** (`ff7b783c`, release 15): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51683694157) passed (browser, Chromium and WebKit: 901 passed, 0 failed; database 977; unit 1,124), and Mac-only 72 passed, 0 failed.

## Hand test

You need a second teacher account and one student.

1. Open a class, then **Settings**. Under **Teachers**, press **Add a teacher** and add the
   second teacher as a **Helper** for one period.
2. Sign in as them. Home says who added them, and the class is in **My Classes**.
3. Open it: Dashboard, Units, Students and Grades, for that period only. Is there anything
   there a helper shouldn't be able to change?
4. Both of you open the same hand-in's grader. Within half a minute each sees that the
   other is grading. Does **Next student** skip that work?
5. The helper gives a score. As yourself, open **Results**: it says who gave it. Change it,
   then open **Every change, and who made it**.
6. On a student's page, write a **private note** and leave it as **Only me**. The helper
   can't see it. Write one for **Teachers in this class**: they can.
7. Press **Show while I grade** on a note, and open that student's work.
8. As the student, open the class: **Your teachers** has the helper's name and no address.
9. Back in Settings, make them a **Co-teacher** with every period. They can now add work, but
   not teachers.
10. **Remove** them. The class is gone from their list, and the scores they gave are still
    there.
