# Signing out, and what counts as missing (Dec 28, 2026)

**Live since Dec 28, `6a6083b8`.** Branch `claude/live-site-fixes-8`, on `claude/live-site-fixes-7`. No migration,
no scoring change. All found by using the live site as a student.

1. **Signing out signed the person out on every computer.** It now ends only the sign-in on
   the computer where it's pressed. (An admin's "Sign out everywhere" is as it was.)
2. **A hand-in's page said "could not be found"** when the sign-in service didn't answer for
   the student: signed out elsewhere, or the service busy. It was the only page that asked
   the service. It now reads the sign-in the way every other page does.
3. **Practice with full credit showed as missing.** A student who reached 100% by the due time
   and then answered more, so their score now is lower, was told it was Missing or Late until
   the teacher gave final grades. Grades already counted 100%. It's now done on Home, My work,
   the class pages and in the notifications, and on an observer's page of the class.
4. **A lab nobody handed in** said "Late" on the class's Overview and in Up next, and "Missing"
   on Home and in Grades. It says "Missing" everywhere.

Not changed: practice that's past due with part credit. Home says "Missing" and the class page
"Late", while Grades counts the part earned on time.

## Checked

`e2e/22-full-credit.spec.ts` (new: student and observer), `e2e/56-grader-student.both.spec.ts`
test 6 (two browsers), `lib/test/student-pages.test.ts`, `lib/test/observer-home.test.ts`.

## Hand test

1. Sign in as the same student in two browsers. Sign out in one. In the other, open a hand-in:
   it opens, and the student stays signed in.
2. As a student with 100% on a practice before it was due, open Home after the due time: it
   isn't under Missing, and Unit work says Done · 100%.
