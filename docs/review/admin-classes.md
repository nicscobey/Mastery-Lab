# Admin › Classes: moving a class to another teacher (Dec 24, 2026)

Branch `claude/admin-classes`, on co-teachers and `claude/admin-people`. How it works:
`docs/admin-pages-design.md` §7. Build and deploy approved by Nic (Dec 24), once tested.

- **Classes** lists every class this year. Choose one or more, and give them to another teacher.
- **Undo** puts them back.
- **The new teacher** sees "2 classes are now yours" on Home. Both teachers are told in News.
- **Classes whose teacher can't sign in** are pointed out at the top.

## Migrations

`20271101120000_mastery_lab_move_classes.sql`, after co-teachers and school years. **Database
first.** Nothing changes for anyone until an admin moves a class. It adds two tables, and
changes teacher functions and policies where they stand: it stops if one isn't as expected.

## Still to do on this branch

- The old teacher keeps a copy of the class's units and questions (needs the copying that school
  years builds).
- "No teacher yet" and "Add a teacher", the year menu, and moving a closed class.

## Decisions to look at

1. **The old teacher loses the class completely.** To keep them on it, add them as a co-teacher.
2. **A class can't move while a student is taking a quiz or test in it.**
3. **Changes to who teaches a class are always on in News.** They can't be turned off.

## Hand test

1. Open **Admin**, then **Classes**. Type part of a class's name, then a teacher's.
2. Select a class and press **Choose a teacher**. Pick one, read What happens, and move it.
3. Press **Undo**. The first teacher is back.
4. Move it again. Sign in as the new teacher: Home says the class is now yours. Open it, and look
   at Grades.
5. Sign in as the old teacher: the class is gone from My Classes, and News says who has it.
6. Sign in as a student in it: the new teacher's name shows, and all the work is there.
