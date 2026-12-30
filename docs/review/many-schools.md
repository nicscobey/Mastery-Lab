# Many schools on one STEMwise (Dec 25, 2026)

Branch `claude/many-schools`, with main `07e1f1f` (the library, and releases 4 to 11) merged in. How it works: `docs/many-schools-design.md`.

**Built, not live.** Nic said yes to building it from the drawings (Dec 25). Going live needs
another yes (Dec 25: "not yet"). This prepares for more schools: no school is added, invited or emailed by it.

## What people notice

- **Teachers, students, observers:** nothing changes until an admin picks a name, color or logo.
- **Admins:** in Admin, "Your school" takes the place of "School office". It has the name and
  look, the calendar and bell schedule, choices for classes, and the office's phone and email.
  Old links to School office still work.
- **Nic:** a "Schools" menu at the top left, with "STEMwise staff".

## Migrations, database first, in this order

1. `20271215120000_mastery_lab_schools.sql`: schools, who is at which, and every school-wide
   answer kept to one school. Everyone and everything there today goes to one school.
2. `20271216120000_mastery_lab_your_school.sql`: look, school calendar, choices, changing schools.
3. `20271217120000_mastery_lab_staff.sql`: STEMwise staff.

The database goes first and the app right after. New columns default to how it works today.
No score, grade or date is changed. **Take a backup first:** the first migration touches
nearly every function that answers for the school.

These were dated December 1 to 3, 2027. Lessons' migration, December 10, went live first, so they were
moved to December 15 to 17 (Dec 26, 2026). They now come last everywhere, so the live database gets them
in the order the tests do, and the push doesn't need `--include-all`. If another release goes live
first, check that they're still last: `supabase migration list`, then `supabase db push --dry-run`
should name these three only.

**Check right after:**

```sql
select name, practice, opened_at is not null as open from public.schools;            -- one row, open
select count(*) from public.courses where school_id is null;                         -- 0
select count(*) filter (where teacher), count(*) filter (where admin) from public.school_members;
select role, count(*) from public.user_roles where role in ('teacher', 'admin') group by role;  -- the same two numbers
select count(*) from public.stemwise_staff;                                          -- 1
```

## Decisions made while building

Where the drawings left a question, or something had to be different:

- **Not built yet:** "Look inside a school" and "Download everything". Neither is needed until
  there's a second real school. Both are in `docs/roadmap.md`.
- **Who is staff first:** the oldest admin when the migration runs. **Check it's Nic** in
  Staff right after going live.
- **Late work starts as "No credit until the teacher changes it",** because that's what a
  new class does today. The drawing showed "Full credit".
- **Making late work the same for every class** works the points off out again in those classes,
  and one Undo puts it back. A score a teacher typed stays.
- **A school calendar never moves a due time by itself.** Each teacher says yes, as now.
- **The school calendar page** is the one teachers know, instead of a second design. An
  admin can also stop having one calendar.
- **A practice school** is a box to tick when adding a school. It doesn't come with made-up people.
- **A school with no logo and no color** keeps STEMwise's S, so nothing looks different on the
  day it goes live.
- **Someone at two schools:** one school can't change their name, email or sign-in. The page
  says to ask STEMwise staff.
- **A turned-off school's admins aren't told by STEMwise.** There's no email sender. Its people
  see "Your school's STEMwise is turned off" when they sign in.
- **An invitation is a message with a code,** as it is for teachers now, not a link.

## Found by the tests, and fixed

- A teacher invited to be the first admin of a second school also became an admin at their first.
- Someone whose school was turned off could still sign in, to an empty Home, when their name
  was also on another school's list.
- A link to a class at someone's other school said "This page could not be found".
- In Safari, School office's old address said "This page could not be found". The page that sends
  people on was built ahead of time, and Next.js then sends the new address twice. It checks who's
  signed in first now, as the other old addresses do. Found by GitHub's Safari tests.

## Checked when the library came in

- The library offers only the classes at the school you're using. Its lessons, labs and practice are
  STEMwise's own, the same for every school.
- The new forms here keep their page and what was typed when the connection drops, as the rest of
  the site does now. A class made just before the answer got lost isn't made twice.
- When the database doesn't say which school someone is at, the page says it couldn't load. Before,
  an admin would have been shown a page without Admin.

## Checked when release 7 came in

Attendance and conduct, who an observer is, labs whose proof you read, test drafts, and finding your way:

- **Attendance and conduct:** an observer sees nothing from a school that's turned off or has
  observers off. A conduct report from outside class now says its school, which Blackbaud's have to give.
- **Who an observer is** (parent or guardian, or tutor): only the office of a school the student is at can
  say. Without this, another school's office could have put the student's email on an invitation and
  opened their conduct reports to someone. For a student at two schools, the newest answer counts at both.
- **Proofs to read** are counted and listed at their own school only.
- **Test drafts** go only into your own classes, as practice and checks do. Nothing had to change.
- The check that calls every function with another school's ids had grown close to the 3 minutes a test
  file may take. It's three files now, `schools-isolation*.test.mjs`.

## Checked when release 8 came in

Notes made here or from files, their answer keys, notes in the library, and the anatomy labs:

- **Notes and answer keys** belong to a class, so they follow its school. What a student types on a handout
  is still theirs alone.
- **Observers:** the new code would have shown an answer key and its videos to an observer whose school has
  observers off. It doesn't now. A period that waits for its notes also keeps waiting, for observers too.
- **Color:** handouts, slides and drawings take the school's color, as the rest of the site does.
- **Library notes and anatomy** are STEMwise's own, the same for every school. Nothing had to change.

## Checked when release 9 came in

Leaving a quiz, the score so far, and bone lists:

- **Waiting to get back in:** a teacher at two schools sees, on Home, only the students of the school they're
  in now, like the rest of Home. A student waiting at the other school shows once they change to it.
- **Letting a student back in, scores so far and bone lists** belong to a class, so they follow its school.
- **Color:** the shadow under bars that stay put takes the school's color.

## Checked when releases 10 and 11 came in

Tests on Home only on their days, the new notes view, and small fixes:

- **Tests on their days:** the list behind "Happening now" is one of those many schools remakes. It keeps the new
  due time and make-up dates, for the school the teacher is in now.
- **A teacher's own handout or answer key** follows its class's school, and an observer whose school has observers
  off can't open it.
- **Color:** the notes view takes the school's color.
- **Who is signed in:** the check a page makes before a student saves or starts compares the person, never their
  school. A student at two schools starts work at both, and a student of one is refused on another's page
  (`e2e/86-two-schools-one-browser`).

## Checks

In the cloud, Dec 25, 2026:

- **Database:** every test, 1,001 passed. One calls every function with the ids of another school,
  and checks that none answers, changes anything, or says it exists.
  One exception, kept: removing another teacher's mark on a hand-in is refused, while a mark that's
  gone is not. It shows nothing, and the id can't be guessed.
- **Types and lint** pass. **Unit tests:** 1,176 pass, and one needs the internet, which the cloud
  does not have.
- **Browser, in Chrome only:** every test the cloud can run, 703 pass and 1 fails. The one is
  `42-page-jumps`, teacher Home: "Coming up" and "Needs grading" jump 354 pixels as the page loads.
  It fails the same way on main's code. Its fix (`docs/review/home-weekend-jump.md`) is now
  merged into this branch, and that test and the others the fix touches pass: 57.
- After that run, observers' pages went back to STEMwise's navy. The schools, observer and sidebar tests
  ran again: 36 pass.
- **Main's app on the new database:** 96 tests of the pages people use most pass, and the same one fails.
  So the database can go first.
- **On the Mac:** the Mac-only tests (3D labs, photo hand-ins in Safari), 76 pass.
- **On GitHub:** the full checks, Safari included, must be green on the last commit before this goes live.
- **With lessons merged in (Dec 26):** every database test, 1,010 pass, with a new one that lesson answers
  stay at their school. In Chrome, lessons, schools, observers, Admin › Classes, labs and Save changes:
  64 pass. The Mac-only tests and GitHub's checks have to run again on this version.
- **With the library and releases 4 and 5 merged in (Dec 27):** every database test, 1,037 pass. In Chrome,
  163 pass: schools, the library, Admin, Home, Help, lessons, and saving with a dropped connection.
  Main's app on the new database: 78 pass, so the database can still go first. The Mac-only tests and GitHub's checks
  passed on that version too.
- **With release 6 merged in (Dec 27):** every database test, 1,076 pass, and 62 in Chrome
  (schools, library, Materials, See as a student). Its short checks go through the same
  "whose class is it" question, and the isolation test covers them. GitHub's checks and the Mac-only tests
  have to run again on this version.
- **With release 7 merged in (Dec 28):** every database test, 1,123 pass and 4 are skipped. **Every** Chrome test the
  cloud can run, 890 pass and none fail. Main's app on the new database: 120 pass, so the database can still go
  first. Unit tests: 1,461 pass, and the one that needs the internet can't run. GitHub's checks and the
  Mac-only tests have to run again on this version.
- **With release 8 merged in (Dec 29):** every database test, 1,175 pass and 5 are skipped. **Every** Chrome test the
  cloud can run, 902 pass and none fail. Main's app on the new database: 155 pass, so the database can still go
  first. Unit tests: 1,511 pass, and the one that needs the internet can't run. GitHub's checks and the
  Mac-only tests have to run again on this version.
- **With release 9 merged in (Dec 29):** every database test, 1,224 pass and 5 are skipped. **Every** Chrome test the
  cloud can run, 970 pass. One more, `82-typed-and-paper-answers` 7 (points given again after a lost answer),
  failed once and then passed 10 of 10 repeats; its cause wasn't found, and that page's code is the same on main.
  Main's app on the new database: 221 pass, so the database can still go first. Unit tests: 1,547 pass, and the
  one that needs the internet can't run. GitHub's checks and the Mac-only tests have to run again on this version.
- **With release 10 and the small fixes after it merged in (Dec 30):** every database test, 1,226 pass and 5 are skipped. **Every** Chrome
  test the cloud can run, 994 pass and none fail (the points test above too: it hadn't waited for its
  save, and main fixed that: `docs/review/points-stay.md`).
  Main's app on the new database: 249 pass, so the database can still go first. Unit tests: 1,567 pass, and the one
  that needs the internet can't run. GitHub's checks and the Mac-only tests have to run again on this version.
- **Then the last of release 11 (a page checks who is signed in):** no database change, so the database tests stand.
  Unit tests: 1,568 pass. The 74 Chrome files it touches: 598 pass, and the new test, after a slip in it was fixed.
  Main's app on the new database, the pages this release changed: 114 pass and 1 failed. That one,
  `85-shared-browser`, a video's place, failed 6 of 10 on main's own database too: it looked before the save had landed.
  It now waits, and passes 10 of 10. The place was always saved.
- **Not tried** on a copy of the live data.

## Hand test (about 10 minutes, after it's live)

1. Open Home as yourself. It looks the same as before. The top left now says **Schools**.
2. Open **Schools**. Your school has the check mark. Pick **STEMwise staff**.
3. Open the **Staff** tab. Only you are there.
4. Back in **Schools**, press **+ Add a school**. Name it "Practice", tick **This is a practice
   school**, and add it. Press **Open its page**, then **+ Invite an admin** with your own email.
   Press **Copy**.
5. Open the invitation page in the message, and enter the code. You're in Practice now, with no classes.
6. Go to **Admin › Your school › Name and look**. Pick **Maroon**, add any picture as the logo,
   and save. The menu and the headings turn maroon.
7. Open the address after **Sign-in page** in a private window. It has the name, logo and color.
8. In **Choices for classes**, set **Stars** to Off and save. Then press **Undo the last change**.
9. Open **Schools** and pick your own school. It's navy again, with all your classes.
10. On your phone, open Home and Admin › Your school in both schools. Nothing runs off the side.
