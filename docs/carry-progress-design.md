# Carrying practice progress when a student changes period

Status: **built** 2026-12-17 on branch `carry-progress`
(`docs/review/carry-progress.md`), migration `20270102120000`. Nic's answers
are at the end.

## Before

Ana moved from Period 3 to Period 5. Her Period 3 work stayed hers and showed
in My skills and Grades. But if Period 5 had the same practice, she started it
from zero.

## Now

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
- **Already started in both?** Answers count in the order they were really
  given, whichever period they were in. Her level in Period 5 can go up or
  down, so the teacher is told before confirming. (The first draft put the
  Period 5 answers last; real dates and "moving back continues from the newest
  work" both need date order.)
- **Labs and assessments** don't carry: they stay with the old period, and the
  teacher is told.

## How it works

- **`carried_progress`**: new practice, student, old practice, the range of
  answers that count, who moved them and when. Only `move_student_period`
  writes it; rows are never changed or removed.
- **`practice_answers`** (a view): a practice's own answers plus the carried
  ones. Levels (`private.replay_mastery`), the next card, the meter
  (`my_recent_answers`) and Fluent all read it.
- **`carried_progress_steps`**: the practice's % over time as it stood at the
  move, for late points and Grade locks.
- **The old period's record is untouched**, and the new period's own answers
  still number from 1, so the checks on every answer didn't have to change.
  When the best score comes from a carried answer, the new period keeps its
  date but not its number (`best_carried`), because that answer belongs to the
  old period's record.
- **Saving a grade** replays everything, carried answers included. It skips
  comparing notes taken before the move, which couldn't know about them.

## Nic's answers (2026-12-17)

1. **Carried work counts toward the grade in the new period,** with the dates
   it was really done.
2. **Grade already locked?** It counts if it was done before the lock.
3. **Students who already moved** stay as they are.
