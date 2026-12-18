# Review: 2 Hard questions right among the last 10 (switched off)

Branch `hard-cards-rule`, from `grader-design`. **On its own: no other branch
includes it, and it isn't ready to deploy.** Design and migration plan:
`docs/game-mode-path-rule-design.md`.

## What's built

The rule itself, in the database: which questions are Hard, what each card
counted as when it was dealt, the new check for Proficient, and dealing an Easy
or a Hard card. **It's switched off.** Every practice, old or new, keeps
today's rule, and nothing on screen changes.

Not built: choosing Easy or Hard, labeling questions, the meter's new words and
the class setting. They depend on questions 2 to 5 in the design.

**Question 6 is answered and built (Nic, 2026-12-17): a right answer never
costs Proficient.** Once a skill is Proficient, only a wrong answer can take
it away, and then the 2 Hard right are needed again. The rule is still
switched off.

## Migration

`20270104120000_mastery_lab_hard_cards.sql`: new columns whose defaults mean
"nothing Hard, nothing required", and the functions that work out levels and
deal cards.

- **Changes no stored answer, level, score or grade.**
- A practice's rule is fixed when it's assigned, and the database refuses to
  change it. So turning the rule on later affects only practice assigned after
  that.
- It's **not applied to the local database,** so the other branches keep
  working there. The tests run on a separate database.

## Decisions to look at

1. **How "kept" works:** a skill is kept Proficient only by a right answer
   given while it was already Proficient. The skill also needs the rest of
   today's rule: 9 of the last 10 right and 4 of the last 5. A new column,
   `objective_mastery.hard_kept`, records it, and the database's check on
   stored levels allows Proficient with fewer than 2 Hard only when it's
   set. On today's rule it's always false.
2. **When a skill runs short of Hard questions,** the requirement is dropped at
   each student's next answer, not all at once, so no level changes by itself.

## Checks

- **No level changes.** On the local database, inside a transaction that was
  then undone: 336 students' practices replayed (5,558 answers), plus every
  stored progress and skill level, before and after the migration. No
  differences.
- Typecheck and lint: clean. Unit tests: 460 passed. Database tests: 373
  passed (2026-12-17).
- Build and browser tests weren't run on this branch. It changes only the
  database, its tests and documents; no app code.

- **After question 6 (2026-12-17):**
  - Hard cards tests: 19 passed. They include:
    - one Easy right after the 2 Hard were the first of the ten (stays
      Proficient);
    - 12 more Easy rights (stays);
    - a wrong answer (lost, and one Hard right isn't enough, two are);
    - the 90-answer comparison with a separately worked-out rule, on both
      versions.
  - Full database suite: 375 passed, 0 failed. That's 373 before, plus
    the 2 new tests.
  - No app code changed, so typecheck, unit tests, build and browser tests
    weren't needed.
  - The "no level changes" replay on the local database wasn't rerun. This
    change only acts when a skill needs Hard cards, which no practice does
    while the rule is off. The 90-answer test checks that today's rule never
    keeps anything.

## Hand test

None yet: there's nothing to see until the screens are built.
