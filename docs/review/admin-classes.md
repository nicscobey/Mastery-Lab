# Admin › Classes: moving a class to another teacher (Dec 24, 2026)

**Live since Dec 24, 2026** (release 16, `docs/review/release-16.md`).

Branch `claude/admin-classes`, on `claude/release-15` (co-teachers and school years) and main. How it works:
`docs/admin-pages-design.md` §7. Build and deploy approved by Nic (Dec 24), once tested.

- **Classes** lists every class this year. Choose one or more, and give them to another teacher.
- **The old teacher keeps a copy** of its units, questions and settings, under **Archived** in My Classes.
- **Undo** puts them back, and takes the copy away again.
- **A class with no teacher** says so, with **Add a teacher**. The year menu shows other years.
- **The new teacher** sees "2 classes are now yours" on Home. Both teachers are told in News.
- **Classes whose teacher can't sign in** are pointed out at the top.

## Migrations

`20271025120000_mastery_lab_move_classes.sql`, after release 15's seven. **Database
first.** Nothing changes for anyone until an admin moves a class. It adds two tables, and
changes teacher functions and policies where they stand: it stops if one isn't as expected.

## Decisions to look at

1. **The old teacher loses the class completely.** To keep them on it, add them as a co-teacher.
2. **A class can't move while a student is taking a quiz or test in it.**
3. **Changes to who teaches a class are always on in News.** They can't be turned off.
4. **The copy has no students, scores or dates.** It starts put away, so it isn't in the old
   teacher's list of classes for this year.

## Checks

In the cloud, Dec 24, 2026: every database test, types, lint and unit tests pass (one unit test
needs the internet). The whole Chromium suite: 657 passed and 3 failed. Two still looked for the
Classes page this one replaces, and one signed someone in during the same second they were signed
out. The 3 tests are changed, and pass, with the 11 that waited on them. Not run: WebKit, the 3D labs
and Mac-only.

## Hand test

1. Open **Admin**, then **Classes**. Type part of a class's name, then a teacher's.
2. Select a class and press **Choose a teacher**. Pick one, read What happens, and move it.
3. Press **Undo**. The first teacher is back.
4. Move it again. Sign in as the new teacher: Home says the class is now yours. Open it, and look
   at Grades.
5. Sign in as the old teacher: the class is gone from My Classes, and News says who has it. The
   copy is under **Archived** in My Classes.
6. Sign in as a student in it: the new teacher's name shows, and all the work is there.
7. In **Classes**, find one with "No teacher yet" and press **Add a teacher**.
