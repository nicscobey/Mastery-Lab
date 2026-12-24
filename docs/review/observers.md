# Observers: the office invites, one student at a time (Dec 24, 2026)

Branch `claude/observers`, on `claude/admin-people` (25d0151), which goes live first or with it.
How it works: `docs/observers-design.md`. Drawn, then approved by Nic to build and put live
once every test passes (Dec 24).

- **The office's page:** invite one person, add many from a list, see who has joined, help
  someone back in, add or remove a student.
- **Joining:** a link, a code or a printed letter. A new account, or the one they have.
- **Observers' Home:** one student at a time, with everyone they follow at the top.
- **Students no longer make observer codes.** Links made before stay.
- **Admin:** a School office tab, and "+ Invite" and a student's page open the invite page.

## Migrations

`20270816120000_mastery_lab_observers.sql`, after `20270815120000` (Admin › People).
**Database first:** the app that's live keeps working, except that "Make an observer code"
says it can't. It adds seven tables and changes no rows.

## Decisions to look at

1. One open invitation for each email. A new one covers the old one's students too.
2. 1 to 20 students on an invitation. Codes work for 30 days, sign-in links for 24 hours.
3. "Needs a look": anything past due and not done, graded or not, and a class grade that fell 3
   points or more in a week. New scores are the last 7 days.
4. A dismissed item stays in a "Dismissed" list, and the strip still counts it.
5. A sign-in link replaces the old password.
6. The office can't make a sign-in link for someone who is also a teacher, admin or student.
7. The strip is one row that slides sideways when there are many students.
8. Links and codes can't be shown again after leaving the page. The office makes a new one.
9. Office staff who are nothing else show as "Student" in Admin › People for now.

## Checks

- Browser checks: the whole suite in Chromium in the cloud, 625 passed and 3 failed. Those three
  are fixed and pass: an old check of the class news page, the word "Observers" too small in the
  slim menu, and an older bug where student view's "cleared" message could get lost. The Observers,
  Admin, student view, class news and Grades checks ran again afterwards.
- Database checks: all 874 pass. Unit tests, types and lint: pass (one unit test needs the
  internet, so it can't run in the cloud).
- **Live Dec 24, 2026** (`a2bff763`, release 14): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51669977662) passed (browser, Chromium and WebKit: 867 passed, 0 failed; database 933; unit 1,098), and Mac-only 72 passed, 0 failed.

Not tested: Google and Microsoft sign-in, which need setting up first.

## Hand test

1. **Admin › School office:** type the office's phone and email, and press Save.
2. Open **Observers** in the menu, then **Invite an observer**. Pick two students, type a name
   and an email you can use, and make the invitation.
3. Press **Print the letter**. Look at the print preview.
4. On a phone, scan the square on the letter. Make an account.
5. On the phone, press the other student at the top. Everything below changes to them. Scroll
   down: the names stay.
6. Open a class, then **Grades**. Press the other student.
7. On the computer, open **Observers**, find the person and press **Open**, then **Make a
   sign-in link**. Scan its square with the phone, and pick a new password.
8. Remove one student, then press **Undo**.
9. Press **Add many from a list**, download the example, and choose it. Read the check. Don't press Make.
10. Sign in as a student: **Profile** says who can see their work.
