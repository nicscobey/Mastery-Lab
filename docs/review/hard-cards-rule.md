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
the class setting. They depend on questions 2 to 6 in the design.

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

1. **Question 6 in the design is new and matters most:** as chosen, one more
   Easy card answered right can cost a student Proficient. Recommended: don't
   let it.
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

## Hand test

None yet: there's nothing to see until the screens are built.
