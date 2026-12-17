# Review: practice progress follows a student to a new period

Branch `carry-progress`, from `settings-wait`. Design:
`docs/carry-progress-design.md`.

## What's new

- **Changing a student's period keeps their practice going.** If both periods
  have the same practice, it continues in the new one: same last 10 answers,
  same levels, same questions left to see, and the dates they were really done.
- **Before you move them,** their page says what will happen: "3 practices
  continue in Period 5, with the work done in Period 3 and its real dates. 1
  practice isn't assigned in Period 5, so it stays with Period 3."
- **The student sees** "Your progress came with you from Period 3." on the
  practice.

## Migration

`20270102120000_mastery_lab_carry_progress.sql`

- Adds two empty tables (`carried_progress`, `carried_progress_steps`), a view
  (`practice_answers`), and columns on `assignment_progress` and
  `assignment_results` whose defaults mean "nothing carried".
- Replaces the functions that work out levels, grades and the next card so
  they also read carried answers. **A student with nothing carried gets exactly
  what they got before.**
- **No existing answer, level, score or grade is changed.** Students who moved
  before it stay as they are.
- It can be undone: put the old functions back and drop the new tables (moved
  students would go back to a fresh start in the new period).

**Can the database go live before the code?** Yes. From then on a move carries
progress, but the live page would still say "Progress doesn't carry over yet"
until the code follows, so deploy them together.

Spot-check after the database push (both numbers should be 0):

```sql
select (select count(*) from public.carried_progress) as carried,
       (select count(*) from public.assignment_progress where best_carried) as best_carried;
```

## Decisions to look at

1. **Answers count in the order they were really given,** even when the student
   had started the practice in both periods. Weaker newer work can lower a
   level; the best score before Due never goes down.
2. **A grade already saved in the new period isn't changed.** This only happens
   if a student was in Period 5 when its practice was graded, left, and came
   back. Their levels still carry; change the grade by hand if you want to.
3. **If the new period's Due passed before they joined,** Grades keeps showing
   the grade from the old period, as it does today.
4. **Their own extra days stay behind.** A later Due you gave one student in
   Period 3 doesn't follow them to Period 5.
5. **Only Change period carries.** Remove, then joining with the new code,
   still starts fresh.
6. **Labs and assessments don't carry.** The page says so.
7. **Watch-list and class statistics** count real answers only, so nothing is
   counted twice.

## Checks

All run on `drop-ab-columns`, which includes this branch, on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 460 passed. Database tests: 356 passed.
- Browser tests: 318 passed, none failed, in Chromium and WebKit. 18 are
  skipped in WebKit on purpose: they need Chromium to slow the page down or
  measure jumps.

## Hand test

1. As a teacher, open a class, then **Students**, and pick a student who has
   practiced. Under **Period**, choose another period without pressing the
   button. You should see which practices continue and which stay.
2. Press **Change period**. Their name should now show the new period.
3. Open **Grades** for the new period. Their practice should show the progress
   they had, not "Not started".
4. Sign in as that student and open the practice. It should say "Your progress
   came with you from …", with the same levels as before.
5. Practice a few questions. New questions should come before ones they have
   already answered.
