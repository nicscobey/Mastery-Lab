# Balancing equations: a new question type (design, for review)

Status: **draft 2026-12-10, not approved yet.** Wireframes: design canvas,
page "Balancing equations" (R-EqPractice, R-EqPhone, R-EqAuthor, R-EqBank).

## 1. What this adds

A second question type, **Balance an equation**, next to multiple choice. It
works everywhere multiple choice works: in a skill's questions, Practice
(counts toward proficiency by the same rule), tests (sitting, grading,
Results, printing), the live view and Grades.

Decided with the teacher (2026-12-10):
- First skill: **balancing equations only.** Word → formula equations,
  predicting products and net ionic equations come later and reuse the same
  parser (§9).
- **A question type**, not a separate tool.
- **Both** a built-in set ("STEMwise equations") and teacher-written ones.
- **Question banks (2026-12-10):** every skill's questions are split by
  type and difficulty. A balancing skill has four banks: Multiple choice ·
  Easy, Multiple choice · Hard, Balance · Easy, Balance · Hard (§3.4).

## 2. Student experience

### 2.1 The card (Practice and tests)
- The equation shows each substance with a **coefficient box** before it.
  Formulas are fixed text: students can't edit subscripts (the classic
  mistake), and the instructions say "Change only the numbers in the boxes."
- A box left empty means **1** (shown as a faint "1" placeholder). Typing 1
  is also fine.
- Each box: digits only (`inputmode="numeric"`), 1–99, with + and − buttons
  (≥ 44 px touch targets). Keyboard: Tab between boxes, ↑/↓ change the
  number, Enter checks (Practice).
- Optional name above the equation ("Combustion of propane") and optional
  states, (g) (aq), if the teacher turns them on.
- Phone width: one substance per row with the arrow as ↓ (R-EqPhone).

### 2.2 Atom count (a scaffold)
- A small table: each element, its count on the left and right, ✓ or ≠.
  Updates as the student types (worked out in the browser from the formulas;
  nothing secret).
- **Practice: on by default. Tests: off by default.** Per question, and the
  test's settings can override it for the whole test.
- On a phone it's a collapsed "Atom count" section.

### 2.3 Practice: checking and feedback
Same loop as multiple choice: **one try per card**, it counts toward
proficiency, then "Next equation". Feedback after checking:

| Result | Message |
|---|---|
| Right | "Balanced ✓" with the counts (Fe: 4 = 4 · O: 6 = 6) |
| Not balanced | "Not balanced yet" + each unbalanced element with both counts |
| Balanced but not smallest | "Balanced, but every number can be divided by 2. Use the smallest whole numbers." (wrong unless the question accepts multiples) |

Then the teacher's explanation, if any. **Show a hint** shows the teacher's
hint before checking (hints and proficiency follow the roadmap item on
hints).

### 2.4 Tests
- No feedback until results are released; every change saves like a choice
  click (`save_assessment_answer`).
- A question whose boxes were never touched is **unanswered**. Once any box
  is touched, empty boxes mean 1.
- Results' "By question" shows the most common wrong answer as coefficients
  and its kind ("2, 4, 2: not smallest", "O not balanced").

## 3. Teacher experience

### 3.1 Writing one (R-EqAuthor)
- In a skill's "New question": a type switch, Multiple choice | Balance an
  equation.
- One text box: the **unbalanced equation as plain text**, e.g.
  `C3H8 + O2 -> CO2 + H2O`. Digits become subscripts. `->`, `→` or `=` for
  the arrow. Parentheses, hydrates (`CuSO4·5H2O`, also `*` or `.`), and
  states `(s) (l) (g) (aq)` are understood. Unicode subscripts are accepted.
- A live preview shows what students see, the solved coefficients
  ("Balances as 1, 5, 3, 4"), the elements, and a **level 1–4**.
- It won't save, with a plain message, when: a symbol isn't an element; an
  element is on only one side; it balances more than one way or not at all;
  it's already balanced as typed (all 1s); a coefficient over 20 would be
  needed.
- Options: atom count in practice (on), show the name (off), show states
  (off), accept any multiple (off). Optional name, hint, explanation.

### 3.2 STEMwise equations, the built-in set (R-EqBank)
- About 150 equations, tagged by reaction type (synthesis, decomposition,
  single replacement, double replacement, combustion), level 1–4, and
  "polyatomic ions".
- Filters, "Pick 10 at random", checkboxes, "Add N to <skill>".
- **Adding copies** them into the skill as the teacher's own questions
  (editable, with their own stats); the bank never changes them later.
  Already-added ones are greyed.
- Bank content lives in the repo (`lib/chem/equation-bank.json`), loaded by
  a migration. **The teacher reviews every bank equation before it ships**
  (chemistry accuracy); Claude Code drafts it and the solver verifies it.

### 3.3 Levels (worked out by the solver)
- **1:** 2–3 substances, every coefficient ≤ 2, no parentheses.
- **2:** up to 4 substances, coefficients ≤ 3.
- **3:** polyatomic groups / parentheses, or coefficients ≤ 5.
- **4:** anything larger (e.g. combustion needing 7 or 13 O₂).

### 3.4 Question banks: Easy and Hard (all skills, R-EqSkill)

A **bank** is a skill's questions of one type and one difficulty. Decided
with the teacher:

- **Difficulty** is Easy or Hard on every question, of every type.
  - Balancing: set from the level (1–2 Easy, 3–4 Hard); the teacher can move
    any question.
  - Multiple choice: starts Easy; the teacher marks Hard (one at a time or
    several at once).
  - Existing questions all start Easy, so nothing changes for current
    students until a teacher marks questions Hard.
- **The skill page** shows one section per bank with its count, "+ Add",
  and each question's share right.
- **Practice starts easy, then mixes in hard.** Dealing stays per skill:
  - until the student has 4 of their last 5 answers in this skill right,
    only Easy questions are dealt;
  - after that, 2 of every 3 cards are Hard when the skill has Hard
    questions;
  - 2 Hard misses in a row step back to Easy until 4 of the last 5 are
    right again.
  - Within a difficulty, the current rules (unanswered first, recently
    missed back, no repeats within 5) apply, across both types.
- **Proficient needs some Hard.** Today's rule (at least 10 different
  questions, 9 of the last 10 and 4 of the last 5 right) gains: **at least
  3 of the last 10 right answers are Hard**, but only when the skill has 5
  or more active Hard questions. Skills without enough Hard questions keep
  today's rule, so no existing proficiency changes until a teacher adds
  Hard questions. When they do, a student's status is recomputed by the
  same replay as now and can drop from Proficient to Developing; Grades
  for past due dates are not changed (they're frozen at the deadline today).
- **Tests draw from a bank.** A random block names a bank: "2 random from
  Balancing equations · Balance · Hard". Blocks from a whole skill stay
  possible ("any type, any difficulty").
- **Readiness:** a skill still needs 10 active questions to be practiced;
  the skill page warns when the Hard banks have fewer than 5 ("Practice
  will use today's rule until there are 5 Hard questions").

## 4. Data model (one additive migration)

- `questions.kind text not null default 'multiple_choice'`, check in
  (`multiple_choice`, `balance_equation`). Existing rows unchanged.
- `question_equations` (one row per balancing question): `question_id`
  (pk, fk), `source` (as typed), `species jsonb` (ordered list of
  `{side: 'reactant'|'product', formula, display, state, atoms: {"C":3,"H":8}}`),
  `name`, `show_name`, `show_states`, `show_counter`, `accept_multiples`,
  `hint`, `level`, `reaction_type`. Teacher-readable by RLS; students get it
  only through the dealing / sitting RPCs, like prompts and choices today.
- `question_answer_keys`: `correct_choice_id` becomes nullable; add
  `coefficients int[]`. A check: exactly one is set, matching the kind.
  Still teacher-only.
- `question_responses`: `selected_choice_id` nullable; add
  `coefficients int[]`, `error_kind text` (`not_balanced`,
  `not_smallest`), and a check matching the question's kind.
- `assessment_answers`: add `coefficients int[]` (choice_id stays null).
  `assessment_attempt_items.choice_order` is `'{}'` for equations
  (substances are never shuffled).
- `equation_bank` (id, source, species, coefficients, reaction_type, level,
  polyatomic): read by teachers; written only by migrations. (On screen:
  "STEMwise equations", so it isn't confused with a skill's banks.)
- `questions.difficulty text not null default 'easy'`, check in (`easy`,
  `hard`). Balancing questions set it from the level when saved.
- Random test blocks (`assessment_items` for random blocks / the planned
  `assessment_sections`) gain nullable `question_kind` and `difficulty`
  filters (null = any).
- Dealing (`private.deal_card`) and the proficiency replay
  (`replay_mastery`, `objective_mastery`) gain the Easy/Hard rules in §3.4.
  The proficiency change needs its own DB tests: a skill with fewer than 5
  Hard questions behaves exactly as today.
- RPCs: `create_question` / `update_question` take the equation and
  options for this kind; `add_bank_equations(objective_id, bank_ids[])`;
  the practice answer RPC and `save_assessment_answer` take
  `p_coefficients int[]` (default null) next to the choice, so the live
  app's calls keep working.

## 5. Grading (in the database, as now)

`private.grade_balance(question_id, coefficients int[])`:
1. Null entries → 1. Reject anything outside 1–99 or the wrong length.
2. For each element: Σ(coefficient × atoms) on the left vs the right, from
   `species`.
3. Balanced and gcd = 1 → right. Balanced, gcd > 1 → right only with
   `accept_multiples`, else `not_smallest`. Otherwise `not_balanced`, with
   the unbalanced elements (for the feedback).

Because each equation balances one way only, "balanced" equals "matches
the key up to a multiple", so the key is a cross-check: when a question is
saved, the database re-checks that the key balances, using `species`, and
refuses it if not. The browser's solver is never trusted.

## 6. Parser and solver (`lib/chem/`, TypeScript, shared by browser and server)

- **Parser:** element symbols (all 118, case-sensitive), subscripts,
  nested parentheses, hydrate dot, states, Unicode subscripts. Charges and
  electrons are refused for now (net ionic is later). Output: the species
  list with atom counts and display markup.
- **Solver:** matrix of elements × substances (products negative),
  fraction-free Gaussian elimination with BigInt; the null space must be
  one-dimensional with all-positive entries; scale to integers and divide
  by the gcd. Reports "balances more than one way" / "can't be balanced".
- Unit tests: a few hundred equations including the bank, parentheses,
  hydrates, combustion, redox-free double replacement, and every refusal.

## 7. Accessibility and devices

- Each box is labelled "Coefficient for C3H8"; formulas have spoken labels
  ("C 3 H 8"); the equation group has a label in words.
- Feedback is in a live region; the atom count table isn't live (too
  chatty) but is a real table.
- Works with keyboard only, at phone width, and on Chromebooks.

## 8. Printing

Printed tests show an empty line before each substance. The answer key
prints the coefficients. Unique versions shuffle question order only.

## 9. Later skills (reuse the parser)

1. Word equation → formula equation (names → formulas, then balance).
2. Predicting products by reaction type.
3. Net ionic equations (adds charges, (aq) splitting, spectator ions).

## 10. Open questions (my recommendation in bold)

1. Empty box means 1? **Yes.**
2. Smallest whole numbers required? **Yes by default**, with "accept any
   multiple" per question.
3. One try per card in Practice? **Yes**, like multiple choice; the
   feedback teaches, and the equation comes back later.
4. Atom count in tests? **Off by default**, test setting can turn it on.
5. Largest coefficient allowed in a question? **20.**
6. Thresholds for banks (§3.4): unlock Hard at 4 of last 5 right; 2 of 3
   cards Hard; back to Easy after 2 Hard misses in a row; Proficient needs
   3 Hard among the last 10 right; applies with 5+ Hard questions. **As
   listed**; tune after a real class uses it.

## 11. Build plan (each part ships on its own)

| Part | What | Database |
|---|---|---|
| A | `lib/chem` parser and solver with unit tests | none |
| B0 | Easy/Hard on every question, the skill page's banks, dealing easy → hard, the proficiency rule, random blocks by bank (multiple choice only, before balancing exists) | migration 0 |
| B | Question kind, `question_equations`, keys and responses, grading; Practice card with atom count and feedback | migration 1 |
| C | Teacher authoring (live preview, validation, options); the bank (drafted, solver-verified, teacher-reviewed) and "Add from bank" | migration 2 (bank) |
| D | Tests: sitting, saves, Results by question, live view, printing | small, if any |
| E | Later skills (§9) | later |
