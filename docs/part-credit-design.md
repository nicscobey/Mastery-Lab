# Part credit for practice

Status: **built** in migration `20270401120000_mastery_lab_part_credit.sql`.
Nic chose the formula on December 23, 2026: "10% each, up to 90%".

## Why

A practice's score used to be the share of its skills at Proficient. A student
with 8 of their last 10 right in every skill had 0%, the same as a student who
never opened it.

## The rule

- **A skill that isn't Proficient yet** earns 10% for each right answer in its
  last 10 (different) questions, up to 90%.
- **A Proficient skill** earns 100%. Nothing else does: ten of ten right with
  the Hard questions still missing (Choose your path) is 90%.
- **A practice's score** is the average of its skills.
- **Its grade** is still the best score by Due. After Due, the class's late
  policy decides, as before.
- What makes a skill Proficient, Fluent, stars and the game don't change.

Fewer than 10 answers counts the missing ones as not right yet: 6 right out of
6 is 60%, not 100%.

## Examples

| Practice with 4 skills | Before | Now |
|---|---|---|
| Nothing answered | 0% | 0% |
| 5 right in each skill's last 10 | 0% | 50% |
| 1 Proficient, 3 with 6 right | 25% | 70% |
| 3 Proficient, 1 with 8 right | 75% | 95% |
| All 4 Proficient | 100% | 100% |

## Guessing

With 4 choices, guessing at random gets about 25% after 10 questions. The best
score counts, so guessing for a long time can reach about 50% (a simulation of
60 questions). That is a failing grade, for more work than practicing.

## Where it lives

- Database: `private.skill_credit`, used by `private.replay_mastery`, the one
  place a practice is scored. Every score comes from there.
- App: `skillCredit` and `practiceScore` in `lib/mastery-rule.ts`, only for
  the teacher's preview and for explaining the rule.
- A stored score is allowed when it is at least the share of Proficient skills,
  and it is 100 exactly when every skill is Proficient.

## Practice already assigned

The migration works out stored scores again from the same answers, including
finished ones. A score can only go up. Answers, skill levels, grades a teacher
typed, and saved grades of closed semesters don't change.

## One number everywhere

Before a practice counts, the student's lists and practice page, the teacher's
Grades cell ("15% so far", with "0 of 2 skills" under it), the student's page
for the teacher and the export all give this same score. The averages on the
teacher's Home are averages of it, called "Average practice score".
