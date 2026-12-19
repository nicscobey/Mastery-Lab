# Game mode, step 5: Hard cards count toward Proficient

Status: **the rule is built in the database, switched off, and waiting for
Nic's approval** (2026-12-17, branch `hard-cards-rule`, which no other branch
includes). It changes how Proficient is reached, so it changes practice
grades. **No stored progress changes,** and nothing can until the switch is
turned on. Nic chose 2 Hard among the last 10 on 2026-12-17; questions 2 to 6
at the end are still open. The screens (choosing Easy or Hard, labeling
questions, the meter's new words) aren't built yet. The other steps are in
`docs/game-mode-design.md`.

## What changes for students

Before each card, the student picks **Easy** or **Hard**.

| | Today | With paths |
|---|---|---|
| Proficient | 10 different questions, 9 of the last 10 right, 4 of the last 5 right | The same, **and 2 Hard cards right among the last 10** |
| Fluent | Proficient, plus 3 right answers at a steady speed | The same, but only Hard cards count toward the 3 |
| A card answered with 50/50 or a hint | Doesn't exist yet | Counts as an Easy card |

- **The meter** says what's missing: "2 more right, and 1 of them Hard, puts
  you at Proficient".
- **Grades:** a practice grade is the share of its skills at Proficient. The
  new rule is harder, so the same work can give a lower grade. That's why
  it's only for practice assigned after the change.

## "Last 10", not "last 5"

**Nic chose the last 10** (2026-12-17). With the last 5, a student who earns
Proficient and then answers four Easy cards right always loses it.

**Found while building:** with the last 10 it could still happen. If the two
Hard cards were the *first* of the ten, **one more Easy card answered right**
pushed one out and Proficient was lost.

**Nic decided (2026-12-17, question 6): a right answer never costs
Proficient.**
- Once a skill is Proficient, answering right keeps it, even when a Hard
  answer leaves the last 10.
- Only a wrong answer can take it away, and then the 2 Hard right are needed
  again. That's the same as today's rule, where a right answer never loses
  Proficient either.
- In the database, `objective_mastery.hard_kept` marks a skill held this
  way. `private.replay_mastery` works it out answer by answer.

## Skills without enough Hard questions

A skill with no Hard questions could never reach Proficient. So:

- When a practice is assigned, STEMwise counts each skill's Hard questions.
  **With 4 or more,** the skill needs 2 Hard right. **With fewer,** the skill
  keeps today's rule, and the teacher sees "Not enough Hard questions: this
  skill uses the standard rule".
- That's fixed for the practice from then on. Adding Hard questions later
  doesn't make it harder partway through.
- If archiving or relabeling questions leaves a skill with fewer than 2 Hard
  questions, the requirement is dropped for that skill, for good. It takes
  effect at each student's next answer, so nobody's level changes by itself.

## A card's difficulty is fixed when it's dealt

A teacher can relabel a question at any time, and STEMwise's suggestions
change as students answer. So each dealt card stores what it counted as
then. Relabeling never changes a past answer, a level or a grade.

## Teacher controls

- **Paths off for a class:** new practice uses today's rule.
- **Turned off after assigning:** the practice keeps its rule. Cards come
  mixed, and Hard ones still count as Hard.
- **Locked to Hard for a unit:** every card is Hard while there are Hard
  questions left.
- **Locked to Easy:** not offered, because Proficient couldn't be reached.

## Existing progress (migration plan)

**Nothing already assigned changes.** Every practice already stores its rule
version (`mastery_method_version`, always 1 today), and the database refuses
to change it. New practice gets version 2; old practice stays on 1 to the end.

One migration, `20270104120000_mastery_lab_hard_cards.sql`, only adding things.

**The switch:** `private.practice_rule_for()` says which rule a newly assigned
practice gets. It answers 1 for every class. Turning the rule on is one later
migration, best tied to the class's "Paths off" setting.

1. `questions`: `difficulty` (easy, hard or empty) and `difficulty_source`
   (teacher or suggested). Empty for every existing question; counts as Easy.
   A copy or a new version of a question keeps its label.
2. `attempt_items`: `counts_as_hard`, false for every existing card. Set when
   the card is dealt and never changed. (When help exists, using it will need
   its own record, because a dealt card can't be edited.)
3. `assignments`: allow version 2 in the check. Default stays 1.
4. `assignment_objectives`: `hard_required` (0 or 2), 0 for all existing, and
   `hard_waived_at`, when the requirement was dropped.
5. `objective_mastery`: `hard_correct` (default 0) and `hard_required`
   (default 0). The check that defines Proficient adds
   `hard_correct >= hard_required`, which is always true for existing rows.
6. `private.replay_mastery`: also counts Hard cards right in the last 10. This
   is the one place the rule is worked out, so answering, extensions,
   recomputing and finalizing all follow.
7. `student_objective_fluency`: on version 2, counts Hard cards only.
8. `private.deal_card`: takes the chosen path. If it has no card left, deals
   the other kind and says so.

**Order:** the database can go first, because nothing uses version 2 until the
switch is turned on.

**Changing period** between an old practice and a new one: each practice uses
its own rule on the same answers. Cards from an old practice count as Easy.

**Proof that nobody's progress moved:** before and after, on a copy of the
data, compare every row of `objective_mastery`, `assignment_progress`,
`student_assignment_grades` and `gradebook_cells`. Any difference stops the
deploy. On the live database, the spot check compares counts and a checksum.

**Undo:** set the app to assign version 1. Practice already on version 2 keeps
its rule, so nobody's grade moves back either.

**Two practices on one skill:** a skill counts as Proficient in a class if any
practice there says so (as today), even when one is on the old rule.

## Tests it needs

- Every golden case of today's rule gives the same result on version 1.
- Version 2: 10 right with 0, 1 and 2 Hard; Hard pushed out of the last 10; a
  Hard question answered again (the newest answer counts); a helped Hard card.
- As the student: can't change a card's difficulty, can't see which questions
  are labeled Hard before they're dealt, can't pick a path the teacher turned off.
- Relabeling, archiving and adding questions after answers exist.
- Extensions, late work and the grade lock on version 2.

## Questions for you

1. **How many Hard cards?** **Answered 2026-12-17:** 2 right among the last 10.
2. **How many Hard questions must a skill have before it's required?**
   Recommended: **4**, so a student isn't shown the same two over and over.
3. **Existing practice keeps today's rule to the end?** Recommended: **yes**.
4. **A class with both rules at once** (old practice and new) for a few weeks:
   recommended: accept it, and say on each practice's page which rule it uses.
5. **When to switch?** Recommended: at the start of a term, so one term's
   grades all use one rule.
6. **Should an Easy card answered right ever cost a student Proficient?**
   **Answered 2026-12-17: no.** Once a skill is Proficient, only a wrong
   answer can take it away, and then the 2 Hard are needed again. Built on
   `hard-cards-rule`. The rule stays switched off.
