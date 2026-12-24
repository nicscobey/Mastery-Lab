# Release 14: four pieces joined (Dec 24, 2026)

Branch `claude/release-14`, on release 13 (`claude/rubric-override`). It joins:

| Piece | Review and hand test |
| --- | --- |
| Work for only some students, and groups | `docs/review/some-students.md` |
| Help button, and problems and ideas | `docs/review/help-button.md` |
| Admin's tabs, and People | `docs/review/admin-people.md` |
| Observers: the office invites, one student at a time | `docs/review/observers.md` |

## Migrations, database first, in this order

1. `20270801120000_mastery_lab_student_groups.sql`
2. `20270802120000_mastery_lab_who_gets_it.sql`
3. `20270803120000_mastery_lab_group_hand_ins.sql`
4. `20270808120000_mastery_lab_help.sql`
5. `20270815120000_mastery_lab_admin_people.sql`
6. `20270816120000_mastery_lab_observers.sql`
7. `20270817120000_mastery_lab_office_help.sql`

Only 2 and 3 replace the same functions, on purpose: 3 builds on 2.

After the database step, `select rolconfig from pg_roles where rolname = 'authenticator'` must
name `check_sign_in`. If it doesn't, turning off sign-in still stops the next one, but someone
already signed in stays in for up to an hour.

## What changed in joining them

- **Admin has six tabs:** People, Classes, School years, Grading, School office, and Problems
  and ideas (which was a box on the old Admin page). On a phone they scroll sideways.
- **Help from the school office** says "school office" in the list. Without the last migration it
  would have said "student".
- Tests that made an observer with a student's code now add one the way the office does.
- **Help and your name in the menu arrive together.** Apart, Help jumped up when the name came.

## Checks

933 database tests, types, lint and unit tests pass (one unit test needs the internet and can't
run in the cloud). The whole Chromium suite: 649 of 650 passed. The one that failed was Help
jumping in the menu; it's fixed, and the menu, Help, observers, Home and page-jump tests pass
since. Not run yet: WebKit and the Mac-only tests.
