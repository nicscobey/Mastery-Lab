# Signed out during a quiz, and a covered button (Dec 28, 2026)

**Live since Dec 28, `6a6083b8`.** Branch `claude/live-site-fixes-9`, on `claude/live-site-fixes-8`. No migration,
no scoring change.

1. **A sign-in that ended during a quiz or test** (signed out everywhere, or simply over) looked
   like a lost connection: "Check your connection; we'll keep trying", for good, and nothing
   saved. Now a box says "You've been signed out" and asks for the password right there. The
   page stays, so answers that hadn't saved save as soon as the student is in. "Not now" closes
   the box, and a red line with Sign in stays at the top. Submit, and time running out, open the
   same box. The clock isn't stopped.
2. **"Submit now" was covered** by a reference sheet or the calculator docked at the right. The
   question is now above them.

Limits: reloading the page while signed out still loses answers that haven't saved (the browser
asks first). When school Google accounts are on, a student without a password gets a Sign in
button that opens another tab, which counts as leaving the quiz: look at this again then.

## Checked

`e2e/85-signed-out-quiz.spec.ts` (new) and `lib/test/test-sitting-send.test.ts`.

## Hand test

1. Start a quiz as a student. As an admin, open Admin > People > that student > Sign out
   everywhere. Answer another question: the box opens. Sign in, and the page says Saved.
2. In a quiz with a periodic table, open Reference, dock it, and press Submit: Submit now is
   in full view.
