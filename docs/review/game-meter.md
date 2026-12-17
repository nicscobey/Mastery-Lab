# game-meter: how close am I to Proficient?

Game mode, step 1 (`docs/game-mode-design.md`). Branch `game-meter`, from
`fix-new-link-test` (a one-line-cause test fix that isn't live yet), so both
go live together. Not pushed, not deployed.

- **On each practice card:** the skill's last 10 answers as ✓ and ✕, and
  "3 more right puts you at Proficient". It updates with each answer.
- **On getting there:** "You reached Proficient!" with the skill's name,
  once. A small pop, or none if the student's device asks for less motion.
- Nothing about grades, proficiency or which card comes next changes.

## Migrations

One: `20261230120000_mastery_lab_answers_by_attempt.sql`, applied to the
local database only. It adds an index, so one session's answers are found
directly.

**Why it's here:** in the first test run, "Continue practice" failed once
with "Something went wrong": the database stopped it at the 8-second limit.
Starting or opening practice read every answer in the database several
times. On the local data (107,738 answers), the same call:

| | Before | After |
|---|---|---|
| Answers already in memory | 9 ms | 0.8 ms |
| Answers read from disk | 1.5 s in all; one of its reads took 0.9 s | not measured |

The busy computer added to that 8 seconds, so the index may not be the whole
story. It does remove a cost that grows with every answer given.

**Can the database go first?** Yes. Nothing else changes, and the app works
with or without it. Undo: `drop index public.question_responses_attempt_idx;`

Spot check (expect one row):

```sql
select indexname from pg_indexes where indexname = 'question_responses_attempt_idx';
```

## Decisions

1. **Game mode was chosen as the next phase:** the queue was empty, and this
   is the newest plan you agreed, with the meter marked "build first".
2. **Dots, not the ring, beaker or checklist.** They show why one wrong
   answer matters, and match My skills.
3. **No teacher setting.** The on/off setting comes with the quest look.
4. **The sentence under an answer is shorter:** "2 more right puts you at
   Proficient" in place of "8 of 10 different questions answered · 8 of your
   last 10 correct (need 9)". The full counts stay on the practice's page.
5. **The number can go up after a wrong answer,** at worst from 1 to
   9 (two wrong among the newest few), because the rule looks at the last 10. That's the rule as it
   is; My skills says the same.
6. **Not in the teacher's preview,** which saves no answers to count.

## Checks

- Typecheck, lint and production build clean. Unit 427/427. Database suite
  326/326, with a new test for the index.
- The student pages and practice browser tests (specs 10 and 11) passed
  14/14, including two new ones: counting down to Proficient, and phone
  width. A wording and spacing touch-up came after that run.
- **Full browser run, Chromium and WebKit, on the new Mac (2026-12-16):**
  297 tests: 278 passed, 2 failed, 4 didn't run because of the first
  failure, and 13 were skipped on purpose (page-jump checks only Chromium
  can do). The 16 failures from the old Mac's stopped run didn't come back.
  - **Spec 24, Class settings: passed on 3 of 3 reruns,** with the 4 that
    hadn't run. In the failed run, the test clicked "Weight the categories"
    about half a second after a reload. The switch didn't move and no save
    was sent: most likely the click came before the page had woken up.
    This branch doesn't change that page.
  - **Spec 41, density lab speed: still fails here,** at 26 to 27 frames a
    second in 4 of 4 runs (the limit is 30). Titration passes at 41 to 44.
    This branch changes no lab code, and density is still Coming soon.
    **Nic's decision (2026-12-16):** this branch may go live with this one
    check failing on this Mac, once the hand test passes.

## Hand test

As a student, on a school Chromebook if you can:

1. Open a practice and go full screen. Above the question: ten boxes and
   "N more right puts you at Proficient". Is it clear without explaining?
2. Answer one right. A ✓ joins on the right, and the number goes down.
3. Answer one wrong. A ✕ joins, and the number may go up. Does that feel
   fair, or discouraging?
4. Keep going until Proficient. Is "You reached Proficient!" about right:
   not too much, not too little?
5. Open My skills. The same boxes are there.
