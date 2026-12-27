# Navigation and naming redesign

Status: **designed, not built**. Decided 2026-12-06 with the PM (Claude).
Wireframes: https://claude.ai/artifact/BtExPR4E9EKNMqrKKNqPZF, page
"Redesign: classes & units".

Do this **before** phase 2 of `docs/assessments-design.md`, so tests are
built on the new model instead of being refactored later.

## Problem

Teachers can't tell how objectives, reviews, assignments, labs and
(soon) assessments relate, or where to click. The sidebar lists database
object types; teachers think in classes and units.

## The model

- A **class** is a course, like Honors Chemistry. It has several
  **periods** (Period 2, 3, 5). Each period keeps its own roster and join
  code. Today's `classes` rows become periods inside a class.
- A class's content lives **inside the class**, grouped by **unit**
  (Unit 3: Stoichiometry). There is no global library at the root, so the
  app works the same for any STEM subject. *(Since Dec 27, 2026 teachers have one
  to find STEMwise's own lessons and labs: `docs/library-design.md`. What they add still lives in a class.)*
- Content:
  - **Skill**: one skill and its pool of questions. Questions always live
    inside a skill.
  - Activities, built from skills:
    - **Practice**: practice until proficient (today's reviews).
    - **Test**: a quiz or test, one timed, locked sitting (today's
      "assessments"). The teacher picks the exact questions; order is
      shuffled. Random-per-skill draws may be an option later.
    - **Lab**: from STEMwise's catalog, filtered to the class's subject.
- An activity is **assigned to periods** (the verb "assign" is fine; the
  noun "assignment" is only for students), with per-period settings (dates,
  counts for a grade, reference sheets, extra time). This is the
  review-classes pattern, with periods in place of classes.
- Reusing content: "Copy a unit to another class" and "Copy this class for
  next year".

## Names on screen

| Database (unchanged) | On screen (teachers) | On screen (students) |
|---|---|---|
| (new) course level | Class | Class |
| `classes` row | Period | (shown as the class + period) |
| `learning_objectives` | Skill | Skill |
| `reviews` | Practice | Practice |
| `assignments` | "assigned to Period 3" / period settings | Assignment |
| `assessments` | Assessment (no quiz/test type; 2026-12-10) | The teacher's title ("Moles quiz") |
| labs | Lab | Lab |
| (new) units | Unit | Unit |

Never show database names to users. Keep this table up to date; it is the
glossary for anyone working on the code.

**Assessment (decided 2026-12-10, `docs/one-page-builder-design.md` §17.1).**
The Quiz/Test switch is gone, so there is one name. Teacher screens say
**Assessment** ("New assessment", "Assessments" in course defaults).
Students see the teacher's own title for it ("Start Moles quiz"), never a
generic word. This replaces "Test" in the model above. Screens built
before this change still say "Test" until the one-page builder (§16 step
3) replaces them.

## Navigation

- Teachers: **Home · My Classes · Reports** (Reports later). My Classes
  lists each class under it in the sidebar.
  - **Home**: needs attention, due this week, live now, class cards.
  - **A class**: tabs **Overview · Units · Students · Grades**, with a
    period filter.
  - **Units**: units in order; each lists its activities (type, periods
    given to, due) and its skills. **+ New**: Practice, Test, Lab, Skill,
    Unit.
  - **An activity**: content at the top, then one row per period with
    settings and progress, Apply to all periods, Assign to more periods.
  - **A skill**: name and description, question count with readiness
    (10 active needed for practice), proficiency by period, where it's used
    (practice and tests), and its questions (Active / Drafts / Archived),
    with "correct this year" (practice answers from the current school
    year's active classes only) and the most-picked wrong answer.
  - **Building a test**: type (quiz or test), time limit, shuffle options
    at the top (dates, extra time and sheets are per period). Left: the
    test's questions grouped by skill, drag to reorder, points each.
    Right: "Add questions" with two modes: **Pick questions** (tick
    specific ones) or **Random from a skill** (each student gets N
    different questions from that skill's pool). "Correct in practice" =
    share of practice answers that were correct, current school year only.
    A strip shows which periods it's assigned to this school year and when
    (past years hidden). Button: **Assign to periods**.
  - **Writing a new question in a test**: a panel beside the test with
    the question, choices (mark the correct one), points, and **Save to a
    skill? (optional)**: "Only on this test", "Add to an existing skill",
    or "Add to a new skill" (name + unit; it needs 10 active questions
    before practice can use it). A
    question saved to a skill stays out of practice until the test has
    closed in every period.
  - **Students tab**: per-period class code (copy, new code), Import from
    Canvas, Manage periods; roster with period, last active, skills
    proficient in the current unit, extra time (1.5x, 2x) and needs
    attention. A student opens their work across units, test results and
    settings (extra time, move period, remove).
  - **Grades tab**: gradebook for one period (or all) and one unit (or all),
    "Only what counts for a grade", columns in unit order (Practice shows
    proficiency, Tests show points, Labs show percent), a unit average, a
    period average row, Export CSV, Send to Canvas (later). Missing and
    late are labeled in words, not color alone. Current school year only.
  - **One student** (from Students or any student name): needs-attention
    banner with "Mark as helped", work in a unit (practice: share of skills proficient,
    test scores with departures, labs), skills with status and last 10,
    settings (extra time for all tests in the class, change period keeping
    work, remove from class keeping work), previous/next student.
- Students: **Home · Classes**.
  - **Student class page**: the current unit with the student's skills
    (proficient / developing / not started, shown with words and icons),
    its activities with status and due date, and past units collapsed.
    Labs only when a teacher assigns them (Dec 22, 2026). Tabs:
    **Unit work · My skills**.
  - **My skills** (student): "Proficient in 14 of 18 skills" with a bar; a
    plain-language definition of proficient; **Practice next** (developing skills,
    most work needed first) with the last 10 answers shown
    as ✓/✕ marks, how close they are, a trend ("↑ improving") and a
    Practice button; **Not started**; **Going well** (proficient, grouped by
    unit, can be practiced again). The definition of proficient shown must
    match the real rule (the assignment's windows for recent answers and
    consistency), not a simplified one. Home has Continue, Assignments (soonest
  due first, across classes), and class cards with Join a class.

## Next

Claude Code writes the technical design (tables, migration of existing
data into one class per teacher, routes, phases), with decisions for the
user, before any code.

## Statistics rule

Question and skill statistics ("correct this year", proficiency) count only
the **current school year's active classes**. Comparing school years is a
roadmap item (Analytics).

## Grading decisions

- A **practice** set counts as the **share of its skills the student is
  proficient in** (2 of 3 skills = 67%). Decided 2026-12-06.

## Wording rule: no "master"

Never use "master", "mastered", "mastery" or any other form of the word in
anything users see (screens, emails, exports, docs for teachers). Use:

| Instead of | Use |
|---|---|
| mastered | **proficient** ("Proficient in 4 of 5 skills") |
| mastery | **proficiency** |
| in progress (a skill) | **developing** |

Skill levels: **Not started → Developing → Proficient**. Internal code
and database names (`objective_mastery`, `mastery_window`, the repo name)
stay for now and change gradually; they never appear on screen. Decided
2026-12-06.
