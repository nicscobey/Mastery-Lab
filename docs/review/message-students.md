# message-students: "Message N", and students' emails for teachers

Branch `message-students`, from `unit-video-results`. It needs the video
Results tab, so it goes live with the video line or after it. Not deployed.
Nic said yes to teachers seeing their students' sign-in emails on
2026-12-17. This is the small first step of roadmap item 6, "Message a
student or teacher".

**What's new:**

- **Video Results › Needs attention:** under "N students haven't started",
  there are now three buttons:
  - **Message N students** opens a new Gmail message in a new tab. The
    students are in **Bcc**, so they don't see each other's addresses. The
    subject is the video's title. Nothing is sent until the teacher presses
    Send in Gmail.
  - **Copy N emails**.
  - **Copy N names**, as before.

  Below them, **"Use my email app instead"** opens the computer's own email
  program, for schools that don't use Gmail.
- **Students tab:** each active student's sign-in email shows under their
  name, in small grey text. The search box finds students by email too.

## Migration: `20270108120000_mastery_lab_student_emails.sql`

Read only. No table changes, and no stored data changes.

- New function `public.student_emails(student_ids)`:
  - Returns each student's sign-in email, only for students **active** in
    a period the caller teaches.
  - Removed students, other teachers' students, and ids that aren't
    students return nothing.
  - Students and anon are refused (42501). More than 2000 ids at once, or
    none, is refused (22023).
  - Security definer, `search_path = ''`.
  - Execute is revoked from everyone, then granted to `authenticated`
    only.
- Emails stay in the sign-in table (`auth.users`). This function is the
  only way to read them.

**Can the database go live before the code?** Yes. Nothing uses the new
function until the code does.

Spot check after the push (expect 1 row, `true`):

```sql
select has_function_privilege('authenticated', 'public.student_emails(uuid[])', 'execute')
   and not has_function_privilege('anon', 'public.student_emails(uuid[])', 'execute');
```

## Decisions

1. **Bcc, never To.** A teacher messaging several students shouldn't share
   their addresses with each other.
2. **The teacher's own Gmail account.** The link opens Gmail in the
   teacher's own account (`mail.google.com/mail/u/<their email>`), so
   Gmail picks the school account when they're signed into more than one.
3. **The subject is the video's title.** It never includes scores or
   grades, because the link stays in the browser's history.
4. **Too many students for one link.** Past about 1900 characters, roughly
   60 students, the Gmail and email-app links are left out. The note says
   "Too many to fill in for you: copy the N emails and paste them into
   Bcc."
5. **No email on file:** the note names those students. Their names can
   still be copied.
6. **If the emails can't be read,** the page still loads. Names show, and
   Message says there are no emails to use.
7. **Only active students' emails show.** Removed students show none, on
   the roster or anywhere else.
8. **On the roster, the name cell is still labeled by the student's name
   alone,** so screen readers and keyboard users find rows as before.
9. **Not in this batch:** the sidebar's Message picker from roadmap item 6,
   and "Message my teacher" for students. Both stay on the roadmap.

## Checks

(filled in below)

## Hand test

1. Students tab: does the email under each name look tidy, and still fit
   on a phone?
2. On a video assigned to a period, due tomorrow, open Results. With a
   student who hasn't started, press **Message 1 student**. Gmail opens in
   a new tab: are the student in Bcc, the subject the video's title, and
   your school account the sender?
3. Try **Use my email app instead**. Does your computer's email app open
   the same way?
