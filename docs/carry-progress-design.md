# Carrying practice progress when a student changes period

Status: **design only, nothing built** (2026-12-16). Marked "next follow-up"
on the roadmap (2026-12-06, item 2). It changes levels and grades in the new
period, so the questions at the end need answers first.

## Today

Ana moves from Period 3 to Period 5. Her Period 3 work stays hers and shows
in My skills and Grades. But if Period 5 has the same practice, she starts it
from zero.

## Proposed

When a student moves, any practice that **both periods have** continues in the
new period from where it was: the same last 10 answers, the same levels, and
the same cards left to see.

- **Only the same practice.** A different practice on the same skill still
  starts fresh, as it does for everyone.
- **Nothing is copied or rewritten.** The new period's practice gets a link
  saying "start from Ana's Period 3 answers, up to this one". Her Period 3
  record stays as it was.
- **Moving back** continues from the newest work in either period.
- **What she sees:** "Your progress came with you from Period 3."
- **What the teacher sees** when moving her: "3 practices continue in Period
  5. 1 isn't assigned there, so it stays with Period 3."
- **Already started in both?** Her Period 5 answers count as the newest, after
  the Period 3 ones. Her level can go down if they were weaker, so the teacher
  is told before confirming.

## How it would work

- **New table** `carried_progress`: new assignment, student, old assignment,
  the last answer that counts, who moved them and when. Teachers read their
  own; students read their own; only `move_student_period` writes.
- **`private.replay_mastery`** (the one place levels are worked out) reads the
  carried answers first, then the new period's.
- **Dealing cards** treats carried answers as already seen.
- **`my_recent_answers`** includes them, so the meter and My skills agree.
- **Migration:** one new table, empty. Students who moved before it keep what
  they have. Undo: stop writing links and delete them.

**The hard part** is the record kept for every answer, which the database
checks by replaying each practice from its own first answer. Those checks must
learn about carried answers, with tests, before anything else is built.

## Questions for you

1. **Does carried work count toward the grade in the new period?**
   Recommended: **yes, with the dates it was really done,** so work done on
   time stays on time under the new period's Due date.
2. **If the new period's grade is already locked?** Recommended: it still counts
   if it was done before the lock.
3. **Students who already moved:** recommended: leave them as they are.
