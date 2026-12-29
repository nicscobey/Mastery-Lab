# Attendance and conduct for observers (Dec 28, 2026)

Branch `claude/observer-attendance`, on `claude/library-test-drafts`. How it works:
`docs/attendance-conduct-design.md`. **Live since Dec 28, `6a6083b8`.** Nic approved building it from the
drawings on Dec 27; going live is its own question.

## Migration

`20271214160000_mastery_lab_attendance_conduct.sql`. **The database can go first**: it adds
four tables, a column on `parent_links` and two on `observer_invitation_students`, a trigger
on `parent_links` and one on `observer_invitations`, and new functions. No existing function changes, and no stored data changes.
The code needs it, so never the code first.

On release day, after the app: fill in the made-up test student, on the database:
`select private.make_up_records('<id>', '<name exactly as shown>');` It only works
when the name has the word "Test" in it ("Avery Test"), so it can't land on a real student. The days are fixed when it runs, so run it again if they look old.

## Joining with many schools

No function is changed by both. These new ones need that branch's rules when they meet:

- `private.record_reader`: read `private.open_parent_links` instead of `public.parent_links`.
- `set_observer_relation`, `set_invited_relation`, `office_observer_relations`: only the
  caller's own school.
- `observer_answers`, `private.settle_relation`, `private.say_relation`: about one observer and
  one student, so nothing to change unless a student or observer can be in two schools.
- `private.record_days`: the school's own time zone, where a class has none.
- `invite_observers` calls `make_observer_invitations` and `private.user_of_email`, so it
  follows whatever those do.

## Decisions to check

1. Observers who are there already have no answer yet, so they see attendance without reasons
   and no conduct until the office chooses. **Recommended**: it fails to the safe side.
2. Tutors never see a reason or a place. Parents and guardians see "nurse" with no reason.
3. Every bathroom trip is listed for parents and guardians, never under Needs a look.
4. The student sees the same two boxes.
5. On a computer, New scores moved to the right column, as drawn.

## Fixed after the first retest

Three ways someone stayed a parent or guardian after the office said "tutor": an out-of-date
Observers page, a second invitation used by the same person, and one student on an invitation
twice. Now the office's newest answer about an observer and a student counts, wherever it was
given (`observer_answers`); at a tie it's "tutor". Each has its own test. Made-up records are
now refused unless the name has "Test" in it.

## Checked

- Database tests as each real role: a tutor gets no conduct, reason or place, also when asking
  the database directly; an observer gets only their own students; nothing from today or later,
  also across time zones; nothing before home is contacted; nobody reads the tables.
- What arrives in a tutor's browser, not only what shows.
- `e2e/87-attendance-conduct.both.spec.ts` and `e2e/86-observers.both.spec.ts` in Chromium, at
  1280 and 375 wide. **Not run: Safari's engine (WebKit) and the full browser suite.**

## Hand test (about 5 minutes, made-up people)

1. As the school office, invite an observer for the test student. Try without choosing who they
   are: it asks. Choose **Parent or guardian**.
2. Join as that person. Home shows Attendance and Conduct after the classes.
3. Press **This week** in one box. The other doesn't change.
4. Open **See every date**. Try Absent, Tardy, Left, and one class.
5. Check that today isn't in the list.
6. Open **See every report**.
7. As the office, open the person on the Observers page and choose **Tutor or someone else**.
8. As that person, reload Home. Conduct is gone, and "Left class" doesn't say where.
9. Look at a student with no records: there are no boxes, not zeros.
10. On a phone, do steps 2 and 4.
