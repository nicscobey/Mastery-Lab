# Navigation redesign, phase 6: student pages

Status: **live 2026-12-08** (migration applied to hosted first, then the app merged into main). Plan and all 12
decisions approved as recommended; see "Built" at the end.

Background: `docs/navigation-redesign-tech.md` (§1.6 `student_skill_status`,
§3.2 student routes, phase 6 row) and the wireframes "Student — Home",
"Student — Class page" and "Student — My skills" on the "Redesign: classes &
units" page.

Students keep the word **assignment**. Like every screen, they never see
"master"; skills are **Not started → Developing → Proficient**.

## What exists today

- **Home** (`/`): "Welcome, name", a list of every open assignment (title,
  period, due date, a proficiency bar), a list of classes, a Join a class
  card and an "Are you a teacher?" card. A guided tour points at these.
- **Class page**: `/classes/[periodId]` (the period's id, not the class's):
  the class name and that period's assignments. No units, no skills.
- **Practice**: `/assignments/[id]` (overview) and `/attempts/[id]`
  (practice). They stay as they are.
- **What students can read**: their periods (`classes`), assignments,
  progress, per-skill proficiency per assignment (`objective_mastery`), their
  own answers, and `student_skill_status` (their own rows). They **can't**
  read `courses` (the class), `units`, `activities` (which unit a practice is
  in, and its order) or `course_shared_skills`. So the new pages need a small
  migration.
- **Wording**: the practice overview says "objective" ("Proficient in 2 of 3
  objectives"); the teacher side says "skill".

## What phase 6 builds

### 1. Home (`/`), "Student — Home"

- **Greeting**: "Hi, Maya" and "Here's what to work on next."
- **Continue** (decision 1): the practice they were last in the middle of
  (an unfinished session), as "Pick up where you left off: Moles practice",
  with the class, the progress ("2 of 3 skills proficient") and the due
  date, and a **Resume** button. Hidden when nothing is in progress. Labs
  join it in phase 7 and tests in phase 8.
- **Assignments**, across all classes (decision 2): soonest due first; no
  due date last. Each row: a **Practice** label (Test and Lab labels arrive
  with phases 7 and 8; the layout leaves room), the title, the class, a bar
  with "2 of 3 skills proficient", the due date, and **Start →**,
  **Practice →** or **Resume →**. Work that's done or past due is under
  "Done and past due (N)", closed by default.
- **My classes**: one card per class with the class name, "Period 3 · Unit 2:
  Moles" (its current unit) and "Proficient in 2 of 5 Unit 2 skills"
  (decision 6). A dashed **Join a class** card with the code box sits at the
  end of the grid.
- "Are you a teacher?" becomes one small link under the classes (decision
  10).
- The guided tour's steps move to the new parts (Continue, Assignments, My
  classes, Join a class).

### 2. Class page: `/classes/[class]`, tab **Unit work** ("Student — Class page")

- **Address** (decision 3): the class's id, like teachers. An old link with
  a period's id redirects to the class.
- **Header**: class name, "Period 3 · Now: Unit 2: Moles", tabs **Unit
  work · My skills**.
- **The current unit, open** (decision 4):
  - "You're proficient in **2 of 5 skills** · What to practice next" (the
    link goes to My skills).
  - A chip per skill: ✓ proficient, ◐ developing, ○ not started, each with
    the word too.
  - The unit's assignments in the unit's order: label, title, progress, due
    date, and Start / Practice / Resume (or "Done" with the grade once a
    graded one is finalized).
- **Other units, closed**: one line each, "Proficient in 6 of 7 skills · 3
  activities done", opening to the same list. Order: the current unit, then
  the others in reverse unit order, so the most recent come first. Units
  with nothing assigned to the student are left out. Practice in No unit
  shows as "Other assignments" at the end.
- **Practice on your own** (decision 7): "Try a lab in free play. It
  doesn't count for a grade." with a **Labs** button. "Practice a skill" is
  phase 9 (roadmap); it isn't shown until then.

### 3. My skills: `/classes/[class]/skills` ("Student — My skills")

- **Summary**: "Proficient in 14 of 18 skills", "3 developing · 1 not
  started", a bar in two shades (proficient, developing), and the rule in
  plain words: "A skill is proficient when you've answered at least 10
  different questions, getting 9 of your last 10 and 4 of your last 5
  right." (same numbers as the database's rule, from `lib/mastery-rule.ts`).
- **Which skills count** (decision 5): the skills in practice assigned to
  the student in this class (any of their periods), not archived.
- **Practice next**: every developing skill, the most work needed first
  ("These need the most work. Start at the top."). Each row:
  - the skill, its unit, and a trend line when there is one (decision 9);
  - **Your last 10**: ✓ / ✕ marks, oldest to newest, with a text label for
    screen readers ("4 of your last 10 right");
  - **How close** (decision 8): "4 of 10 · 5 more right to go", or "almost
    there" when 1 or 2 more right would do it;
  - a **Practice** button that opens the assignment those marks come from.
- **Not started**: the skills with no answers yet, with **Start** (opens an
  open assignment that has the skill; "Not open yet" when none is).
- **Going well · proficient (N)**: chips grouped by unit, the current unit
  first; units before it are closed ("Show Unit 1 (6 of 6)"). "Practice any
  of these again to keep them sharp."

### 4. Sidebar and the Classes list

- Student sidebar: **Home · Classes**, with each current class listed under
  Classes (like teachers' My Classes). `/classes` keeps the list, including
  classes they were removed from (as today).

### 5. Small changes elsewhere

- The practice overview (`/assignments/[id]`) says **skill** instead of
  "objective" (decision 11), so it matches My skills. The proficiency
  sentence there gets the same wording.

## Migration 6 (shown to you before it's applied anywhere)

Only additions. Order: **migration first, then the app**.

1. **Students can read their class's structure**: a new helper
   `private.is_course_student(course)` (an active enrollment in any period of
   the class) added to the read rules of `courses`, `units`, `activities` and
   `course_shared_skills`. What students gain is the class name, subject,
   school year and current unit, unit titles and order, and where each
   practice sits.
   Titles of practice not assigned to them stay hidden (`reviews` keeps its
   own rule).
2. **`my_recent_answers`** view (security invoker): the student's own last
   10 answers per assignment and skill, newest first, with right or wrong.
   The proficiency rule uses exactly these 10, so the ✓ / ✕ marks and "how
   close" match the database. (It's a convenience: the same rows are
   readable today, but only all of them at once.)
3. Catalog test: one new helper, one new view, four changed read rules.

## Testing

- **DB tests**: a student reads the class, units, activities and shared
  skills of a class they're in, and nothing from another class or one
  they've been removed from; another student in another period of the same
  class sees the same structure but none of the first student's answers;
  `my_recent_answers` holds 10 per assignment and skill, newest first, own
  rows only; teachers' access is unchanged.
- **Unit tests**: "how close" (more right answers needed under the rule,
  including the distinct-question and last-5 parts), trend, Practice next
  order, assignment order and Done/past due, unit order on the class page.
- **Browser tests** (new `10-student-pages.spec.ts`, with screenshots):
  Home (Continue, Assignments order and labels, class cards, Join a class),
  the class page (current unit open, chips in words, other units closed),
  My skills (summary and rule, Practice next with marks, Not started, Going
  well), the old period link redirecting, Practice opening the right
  assignment. The seed's student gets a developing skill, an improving one,
  a proficient one and one not started.
- A wording check: no "master" anywhere; students still see "assignment".

## Suggested order of work (commits)

1. Migration 6 and its DB tests (shown to you before applying).
2. Data layer (`lib/student-pages.ts`) and unit tests.
3. Home.
4. Class page (Unit work) and the old-link redirect; sidebar.
5. My skills.
6. Practice overview wording; browser tests, screenshots, docs.

## Not in phase 6

Labs and tests in Continue, Assignments and Unit work (phases 7, 8); Practice
a skill on your own (phase 9, roadmap); carrying progress over after a period
move (roadmap); notifications.

## Decisions for you

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Continue** | a) the most recent unfinished practice session; hidden when there's none. b) also suggest the soonest due assignment when nothing is in progress | **a.** Matches "pick up where you left off"; the Assignments list right below already starts with the soonest due. |
| 2 | **Assignments on Home** | a) open work only, soonest due first (no due date last); done and past due under "Done and past due (N)", closed. b) everything in one list | **a.** As in the wireframe. "Done" = proficient in every skill (formative) or finalized (graded); "past due" = graded and past their own deadline. |
| 3 | **Class page address** | a) `/classes/[class]` with the class's id; old period links redirect. b) keep the period's id | **a.** The approved route plan (tech doc §3.2), and the same address teachers use. |
| 4 | **Unit work layout** | a) current unit open with skill chips and its assignments; other units closed, current first then the rest newest first; units with nothing assigned hidden. b) every unit open, in unit order | **a.** Students mostly need the current unit; older ones are a click away. With no current unit, the unit with the soonest due open assignment opens instead. |
| 5 | **Which skills count** ("N of M") | a) skills in practice assigned to the student in this class. b) every skill in the class's units | **a.** b would count skills the teacher hasn't assigned yet, so "Not started" would list things the student can't practice. |
| 6 | **Class card line** | a) "Proficient in 2 of 5 Unit 2 skills" (current unit); without a current unit, the whole class. b) always the whole class | **a.** As in the wireframe. |
| 7 | **Practice on your own** | a) the card with Labs only until "Practice a skill" is built (phase 9). b) leave the card out until then | **a.** Labs free play already exists. |
| 8 | **How close** | a) the fewest right answers in a row that would make it proficient, from the last 10 in the assignment where they're closest ("5 more right to go"; "almost there" at 1–2). b) just "4 of 10" | **a.** It's exact under the real rule (including 10 different questions and 4 of the last 5), and the Practice button opens that same assignment. |
| 9 | **Trend** | a) "↑ Improving: 4 of your last 5 right" when the last 5 have more right than the 5 before; nothing otherwise (no "slipping" label). b) also show a downward trend | **a.** Encouraging only; Practice next already orders by need. |
| 10 | **"Are you a teacher?"** | a) one small link under My classes. b) keep the card | **a.** The wireframe has no card; the link keeps the way in. |
| 11 | **"Objective" on student pages** | a) say "skill" on the practice overview too. b) leave it | **a.** One word for one thing; teachers already see "skill". |
| 12 | **Students removed from a class** | a) the class stays under Classes (marked Removed) with no class page content, as today; it isn't on Home. b) hide it | **a.** Matches today's behavior. |

## Built

- **Migration 6** (`20261212120000_mastery_lab_student_pages.sql`): as
  planned, with one correction found by the DB tests: `my_recent_answers`
  holds the latest answer to **each question** (newest 10), not the last 10
  answers, because that's what the proficiency rule counts. Also found by
  the DB tests: `skill_question_stats` and `skill_proficiency_by_period`
  relied on `courses`' read rule to hide rows from students, so the
  migration replaces them with an explicit "the class's teacher" condition
  (same columns). An audit of every view reading `courses`, `units`,
  `activities` or `course_shared_skills` found no others: `gradebook_cells`
  and `student_inactive` already check the teacher, and
  `student_missing_work` reads `gradebook_cells`. Applied to the local
  database only.
- **Which assignments count**: students can only read open assignments, so
  "assigned" means open; a skill in practice that hasn't opened yet doesn't
  appear, and "Not open yet" never shows.
- **How close** assumes each new answer is to a question not answered
  before (exact then); when a question repeats, its old answer leaves the
  list and the real number can differ.
- **Sidebar**: Home · Classes (the student's current classes under it) ·
  Labs. Labs stays, as for teachers, until labs move into units (phase 7).
- **Class card line**: "Proficient in 2 of 5 skills in this unit" (unit
  titles are free text, so "Unit 2 skills" isn't built from them).
- **Code**: `lib/student-pages.ts` (rules, unit tested),
  `lib/student-pages-data.ts` (reads), `app/ui/student-home.tsx`,
  `student-class.tsx`, `my-skills.tsx`, `student-work.tsx`; route
  `/classes/[id]/skills` (teachers are sent to the Units tab's skills).
- **Tests**: `supabase/tests/student-pages.test.mjs`,
  `lib/test/student-pages.test.ts`, `e2e/10-student-pages.spec.ts`;
  screenshots 15–17 in `e2e/00-screenshots.spec.ts`.
