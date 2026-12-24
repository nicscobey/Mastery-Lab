# The Admin pages (Dec 24, 2026)

Drawings and approval: Nic, Dec 24, 2026. Admin has **People**, **Classes**,
**School years**, **Grading** and **Problems and ideas** (`docs/help-design.md`). This page covers People, and what admins can and can't see.
Classes (moving a class to another teacher) comes next, on top of co-teachers. School years
and "+ New classes" are designed with the school years work.

## 1. What admins see

Who is in the school, who is in which class, and how someone signs in. Never students' work,
scores or grades in other teachers' classes (`docs/roles-design.md`). The database gives
none of it back, so no page can show it by mistake. Test students are left out everywhere.

## 2. Finding someone

- One search box for a name, an email, a class or a student. Every word has to match
  somewhere, so "park chemistry" finds Kim Park in Chemistry. Searching a class finds its
  students and its teacher; searching a student finds their observers.
- Everyone, Students, Teachers, Observers. If someone matches under another kind, the page
  says so and offers it.
- The search is in the address, so Back returns to the same list. 50 people at a time.
- Only current classes count: archived classes and periods don't show.

## 3. One person

"Signing in" says in one sentence whether they can get in, with the one thing that fixes it:
their sign-in is off (Turn it back on), the email was never confirmed, or a student is in no
class. Rare changes are in the "⋯" menu: name, email, sign out everywhere, turn off sign-in.

"Changes by admins" lists every change made here, with who and when. Admins can read it and
nobody can edit it.

## 4. Turning off sign-in

Nothing is deleted. Classes, work and scores stay, and it can be turned back on.

- Supabase refuses a new sign-in (`auth.users.banned_until`) and the sessions are deleted,
  so nothing can be renewed.
- A sign-in someone already has would keep working for up to an hour. So
  `public.check_sign_in()` runs before **every** request to the database (PostgREST's
  `db_pre_request`): one lookup by the person's id. It answers 401 for someone whose
  sign-in is off, or whose sign-in is older than "sign out everywhere".
- The app sees that answer in `getCurrentUser`, forgets the sign-in (`/auth/signed-out`,
  which asks the database again first, so the link alone signs nobody out) and shows Sign in.
- A teacher's Test students are signed out with them (student view).
- **Limit:** the live connection (Supabase Realtime) and a picture link already open don't go
  through that check. They end within an hour, when the sign-in runs out.

Sign-ins are timed to the second. Someone who signs in within the same second as being signed out
is signed out too, and signs in again.

## 5. Safeguards

- Every function checks the admin role itself, and locks the person while it works.
- You can't turn off your own sign-in, sign yourself out here, or change whether you're an
  admin. So there is always at least one admin.
- Only a teacher can be made an admin, and any admin can do it. It asks first.
- A changed email works at once, with the same password, and doesn't need confirming: the
  admin vouches for it. Another account's email is refused.

## 6. Not built

Signing in with a school Google account, and putting two accounts of one person together:
drawn and approved, waiting for the school's IT. There is no password reset, on purpose.
