# Help button, and problems and ideas (Nic, Dec 24, 2026)

Branch `claude/help-button`, on `b3d919c`. How it works and why: `docs/help-design.md`.

- **Help on every page:** at the bottom of the menu, and a ? beside the bell on phones.
  Something's broken, something's confusing, or an idea, with a picture if they want.
- **In quizzes, tests and practice:** a student can say a question is wrong. It goes to
  their teacher, under **Needs attention** on Home, without counting as leaving.
- **Admin › Problems and ideas:** one list with New, Planned, Fixed and Won't do, and a
  message back.
- **News** tells the sender what happened, and tells you when there's something new.

## Migration

`20270808120000_mastery_lab_help.sql`: two tables (`help_notes`, `question_notes`), the
private `help-pictures` bucket, and their functions. **Database first;** the app that's live
before it works with it, and no work, score or grade changes. Spot check (0, then false):

```sql
select count(*) from public.help_notes;
select public from storage.buckets where id = 'help-pictures';
```

## Decisions to look at

1. **The picture is drawn from the page itself,** so nobody is asked to share their screen.
   It can differ a little from what they saw. A screenshot can be chosen instead.
2. **Help is also in the phone's menu.** Held sideways, a phone has no top bar.
3. **"Practice what you missed" has Help too.** The drawings showed quizzes and practice.
4. **Every message a teacher sends in student view is the teacher's own,** marked "in
   student view".
5. **Reported questions are in the teacher's News too,** not only under Needs attention.
6. **The question's number is the one on the teacher's quiz,** since students can have the
   questions in their own order.
7. **Limits:** 20 messages a day for each person, and 30 about questions for each student.
8. **Pictures are kept until someone deletes them.** Cleaning up old ones is a follow-up.
9. **No email.** It waits for an email sender.

## Checks

Run in the cloud, on `b3d919c`: typecheck, lint, a production build, all 869 database
tests, and 1,040 unit tests (one in `safe-fetch.test.ts` can't finish there, as before). In
Chromium, every browser spec file except the lab ones: 627 passed, 0 failed. New:
`84-help` (8 tests), `help.test.ts`, `help.test.mjs`.

**Live Dec 24, 2026** (`a2bff763`, release 14): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51669977662) passed (browser, Chromium and WebKit: 867 passed, 0 failed; database 933; unit 1,098), and Mac-only 72 passed, 0 failed.

## Hand test

1. On Home, press **Help**, then **Something's broken**. Write a line, and tick **Add a
   picture of this page**. Does the picture look like the page?
2. Press **Cover part of it**, drag over a name, and send it.
3. Do the same on your phone, with the **?** at the top. Turn the phone sideways: Help is in
   the menu.
4. Open **Admin**, then **Problems and ideas**. Open yours, and the picture. The name is
   covered.
5. Choose **Planned**, write a message, and press the button. Then press **Undo**.
6. Choose **Fixed**. Open **News**: it says so, and opens what you've sent.
7. As a student, start a quiz. Press **Help**, choose a question, and send something.
8. As the teacher, open Home. The question is under **Needs attention**, and the live view
   doesn't say the student left.
9. Press **Open the question**. Is it the right one? Go back and press **Dismiss**.
10. Press **Copy for Claude** on one, and paste it somewhere. There's no name in it.
