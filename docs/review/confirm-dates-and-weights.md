# Dates and weights wait for a click (Nic, Dec 23)

Branch `confirm-dates-and-weights`, merged onto `claude/white-top-and-tabs`
(`ee79285`: white page tops, steps and typed grades). The rule it starts: `docs/ux-principles.md` §5. The rest of that
rule (Save changes on open work) is a later branch, once Nic OKs the pictures.

- **Dates on assigned work** (assessments, a practice's Grade locks, hand-ins,
  videos) used to save on every keystroke. Now a yellow box says "Not changed
  yet: Period 2 is still due Fri, Jan 8, 3:00 PM", with **Cancel** and a button
  that says what it does: "Move Period 2 to Mon, Jan 11".
- It warns when a step can't be taken back: "Students can start right away",
  and for an open assessment "you can't set an earlier date once you do this".
- **+1 day** fills in the dates and waits too.
- **Category weights** and the "Weight the categories" switch wait, show the
  weight used now under each new one, and say how many students' grades would
  change. **Cancel** or **Use these weights**.

## Migration

`20270325120000_mastery_lab_weight_drafts.sql`: a waiting weight on each
category (none), a small table for the switch while it waits (only its teacher
can read it), and three functions for the class's teacher. No grade changes by
going live.

**The database can go live before the code, and must.** Spot check (0):

```sql
select (select count(*) from public.gradebook_categories where weight_draft is not null)
     + (select count(*) from public.course_weight_drafts);
```

## Decisions to look at

1. **All dates wait, also before the work opens.** Typing an opening time can
   pass through one that's already gone, which would open a test at once.
2. **One period at a time.** Each row has its own box. "Shift all dates" already
   has its own button, and a change it makes replaces dates that were waiting.
3. **Leaving asks first**, for dates and weights: Leave puts them back, Keep
   editing stays. If the browser closes, new weights are there next time;
   new dates aren't. The browser's Back button doesn't ask yet.
4. **Names, order, adding and removing categories** still save as you make them.
5. **A new category counts 0%** until its weight is used. The starting set
   (Tests 40, Quizzes 25…) is used at once: a new class has nothing to change.
6. **Weights that don't add up to 100%** can still be used, as before; the total
   says what's missing.

## Checks

Typecheck, lint, unit tests (the button's words, `lib/test/confirm-dates.test.ts`)
and the full database suite (new: `weight-drafts.test.mjs`: nothing moves until
the click, who may, bad input). Browser, Chromium: new spec 95, and 15, 24, 26,
31, 44 and 52 now click the button.

**Live Dec 23, 2026**, as one release (`7aad94e`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51354014374) passed
(browser 672 passed, 0 failed; database 734; unit 938), and Mac-only 66 passed, 0 failed.

## Hand test

1. Open an assigned quiz, **Periods & dates**. Change a period's Due. Does the
   yellow box say clearly what is true now, and what the button will do?
2. Press **Cancel**: the old date is back.
3. Change it again and press the button. The box goes, and "✓ Saved" shows.
4. Change a date and close the tab: the browser asks first.
5. Do the same on a hand-in, on your phone.
6. Open **Class settings** and change two weights. Look at the message, then
   open Grades in another tab: nothing has changed.
7. Press **Use these weights**: the grades change.
