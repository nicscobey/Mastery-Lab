# Observers: invited by the school office, one student at a time (Dec 24, 2026)

An **observer** is a parent, guardian, tutor or anyone else who follows a student. The app
always says "observer". In the code and the database the role is still `parent`, and the
addresses still start with `/family`.

**Decided by Nic:** only the school office invites. One observer can follow several
students. They see everything the student sees and change nothing. (Attendance and conduct
depend on who they are to the student: `docs/attendance-conduct-design.md`.) Their Home shows **one
student at a time**, plain who it is and how to change. A weekly summary by email is on the
roadmap. No password reset.

## 1. The school office

- An admin adds office staff by email in **Admin › School office**, and types in the
  office's phone and email. Admins can do everything the office can.
- The office has one page, **Observers**: who follows whom, who was invited and hasn't
  joined. It never shows a grade, a class or any work, and the database doesn't return any.
- **Invite an observer** (`/observers/invite`, `?student=` picks one): one invitation for 1
  to 20 students. If that email already belongs to an observer, the students are added
  to their account and there's nothing to send.
- **Add many from a list** (`/observers/import`): a .csv with the student's email, the observer's name
  and the observer's email. It's checked first; lines with a problem can be fixed or skipped
  on the page. A student with no account yet is kept by email, and linked when they
  first join a class.
- **STEMwise sends nothing.** The office copies the message, downloads a list for the
  school's own mailing tool, or prints letters.

## 2. An invitation

- An 8-character code, also a link (`/join/CODE`) and a square to scan. It works once, for
  30 days. A new one stops the old one. Only its hash is kept, so it can't be shown again.
- Opening it uses nothing up. It shows the observer's name and the students' first names.
- The person makes an account with an email and a password, or adds the students to the
  account they have. With Google or Microsoft set up, those come first (section 5).
- No confirmation email: STEMwise has no way to send one. An address the office typed
  is taken as theirs. Any other address is marked "not checked": the office sees **Joined with a
  different email**, and until it's proven with Google or Microsoft, that address can't be used to
  become a teacher or office staff, or be matched to a student.
- 60 wrong codes from one place in 15 minutes, or 1,000 from everywhere, and codes stop
  working for a while.

## 3. Can't get in

Sign in has **I can't get in**, with the office's phone and email. The office makes a
one-time sign-in link: 24 hours, one use, and only used once its button is pressed. It replaces
the password, and the person picks a new one.

It's refused for anyone who is also a teacher, an admin, office staff or in a class, so the
office can't get into those accounts, and for a sign-in an admin turned off.

## 4. What observers see

- **Home** (`/`, `/family/[student]`): needs a look, classes and grades, new scores,
  coming up, class news. It opens on the student viewed last on that device.
- **The strip** at the top of every page: one button for each student. The one on screen is navy and says
  "Viewing now"; the others say what's missing. It stays while scrolling, always one row.
  With one student there's no strip. Changing student keeps the same kind of page.
- **Needs a look** is missing work (past due and not done, as the student's own
  pages say) and a class grade that fell 3 points or more in a week. Dismissing one takes it
  off this list only: the strip still counts it, and it can be put back.
- Scores show as soon as the student can see them, never before.

Students see who follows them in their Profile. Their teachers see it on the student's page,
with emails to copy. Neither can change it.

## 5. Google and Microsoft

Built, and hidden until they're set up. `NEXT_PUBLIC_SIGN_IN_WITH` says which are ready:
`google`, `azure` (Microsoft) or both. Each needs its keys in Supabase first
(Authentication › Sign In / Providers), and `/auth/confirm` on the app's address in Supabase's
list of allowed addresses.

## 6. How it's kept safe

- Nobody reads the new tables directly. Each function checks who's asking, every time.
- Every link made or removed is noted in `observer_events`.
- The code and the sign-in link work for someone with no session, so those functions return as
  little as they can, and never say whether an email has an account except to
  someone holding a live code.

## 7. Copying a class to next year

Nothing to copy. Observers follow students, not classes, so next year's classes show by
themselves.
