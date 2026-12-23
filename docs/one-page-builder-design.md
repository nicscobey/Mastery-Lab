# One-page builder: assessments and practice

Status: **approved 2026-12-10** (open questions answered in §17). Build
order §16; steps 1 and 2 are being built on branch `builder`.

This designs how a teacher makes, sets up and assigns a quiz/test or a
practice on **one page**, plus the class settings and student tools that
page needs. It brings together the decisions made on 2026-12-09 and
2026-12-10.

**Design:** the "STEMwise one-page test builder" design canvas
(https://claude.ai/artifact/EoUKhEXhqKrndp2F8kafL3). It has two pages:

- **Assessments:** 1 Questions tab (clickable, every tab works), 2 Settings
  tab, 3 Periods & dates tab, 4 Same page after assigning, 5 Student view
  (calculator and reference-sheet windows), 6 Class settings (gradebook,
  late work, course defaults), 7 Print.
- **Practice:** 1 Skills tab (clickable), 2 Settings tab, 3 Periods & dates
  tab, 4 Same page after assigning.

The design is a wireframe: copy, layout and behavior are the spec; sample
numbers are made up.

Related docs:

- `docs/ux-principles.md`: the rules every screen follows (written for this
  work, in force now).
- `docs/due-days-design.md`: due days, the school calendar and "Next class".
  **Note:** that file is on `main` (commit `d6a9e0b`); it isn't on the
  `student-home` branch yet.
- `docs/redesign-phase-8-plan.md` §8c: per-student attempts and "which
  attempt counts" (built on branch `phase-8c`).
- `docs/roadmap.md`, New ideas 2026-12-09, items 3–9 (attempts, calculator,
  click-to-insert, messaging, resources, syllabus, grade lock).

Wording rules still apply: never "master"/"mastery" on screen; teachers see
practice, lab and **assessment** (§17.1), never the noun
"assignment"; students see "homework"; skill levels are Not started →
Developing → Proficient.

---

## 0. Decisions this doc builds on

From the 2026-12-09 design session:

1. **One page per item, split into three tabs.** Questions (or Skills) ·
   Settings · Periods & dates. No separate "New" page, no separate Edit page.
2. **No Publish step.** An item is a **Draft** until it's assigned. Assigning
   is the one primary action.
3. **No Quiz/Test switch.** It only changed a label. One kind, one name
   (**Assessment** on teacher screens, §17.1). The teacher's title says
   what it is ("Moles quiz"), and students see that title.
4. **Drafts save as you go**, made obvious; work students can open has Save
   changes (§3.3).
5. **Course defaults** for each kind of work, copied when an item is made.
6. **Gradebook categories** with weights; "Not graded" is a category choice.
7. **Late and missing work policy** for the class, with Canvas's options.
8. **Grade lock** replaces "Closes"; after it, students can keep practicing.
9. Defaults: scores shown **right after they submit**; one attempt;
   "Counts toward the grade" is gone (graded is assumed; pick a category).

From the teacher's other chat (2026-12-10):

1. **Assigning lives in the "Periods & dates" tab** and uses the due-day
   rules in `docs/due-days-design.md`: "Next class", "In 2 classes", start
   of period from the school calendar.
2. **8c already built per-student "Allow another attempt" and "which
   attempt counts: highest or latest".** Class-wide attempts and "average"
   build on that (§7).
3. **The Assign side panel** (`docs/due-days-design.md` §4) **is replaced by
   the tab.** Its content (day picker, per-period rows, warnings,
   overrides, the no-calendar fallback) moves into the Periods & dates tab
   (§5). Its data rules (§2.4–2.5 there: `period_meeting`, `due_day`,
   `due_rule`) stay as written.

---

## 1. What changes, in one paragraph

Today, making a test takes a "New test" page, then a builder page whose
sections run Periods → Settings → Questions, a Publish button, and a hidden
"Assign to periods" form, with dates set one period at a time. Practice is
similar, with its own Edit page and assign forms. After this change, **"+
Add to unit" makes a draft and opens one page** with three tabs in the
order teachers work: what's in it, how it behaves, who gets it and when.
Every change saves as it's made. **Assign to N periods** is the one main
button. After assigning, the same page becomes the place to watch and grade
it, periods first.

---

## 2. Making an item

- **"+ Add to unit"** (quiz/test or practice) creates a draft right away,
  named "Untitled quiz" (or "Untitled practice"), copies the class's course
  defaults (§9.3) and opens its page with the name selected for typing.
- `/classes/[id]/tests/new` and `/classes/[id]/practice/new` go away (they
  redirect to the unit board). The practice Edit page
  (`/practice/[reviewId]/edit`) goes away; its fields move onto the page.
- Removing a draft that was never assigned is "Remove from class" (as
  today). An empty untitled draft the teacher leaves without changing
  anything is removed automatically after a day.

---

## 3. The page

### 3.1 Header (sticky)

Left to right:

- Breadcrumb: class / unit / item.
- **Name**, editable in place (large text field, no "Edit" button).
- **Save status pill** (§3.3).
- **Status tag**: "Draft"; after assigning, "Assigned · 4 periods".
- **Preview as student** (practice: **Try it as a student**).
- **Print…** (assessments only, §11).
- **Assign…** (primary): switches to the Periods & dates tab. After
  assigning, the primary slot shows the most urgent thing instead: "Live now
  in Period 3" (red, opens the live view) or "Needs attention · 3".
- **More ▾** after assigning: Duplicate, Archive.

### 3.2 Tabs

- Assessment: **Questions · Settings · Periods & dates**.
  Practice: **Skills · Settings · Periods & dates**.
- Each tab label has a status line under it, so nothing important hides on
  another tab:
  - done: green check, a summary ("8 questions · 16 pts", "25 min ·
    Quizzes · 1 attempt");
  - needs work: amber "!", what's wrong ("4 skills · 1 needs questions");
  - not done: number, orange text ("Not assigned yet").
- Each tab ends with **Next →** (and **← Back**), so a new teacher just goes
  left to right.
- Tabs are real ARIA tabs (arrow keys move between them). The open tab is
  in the URL (`?tab=settings`) so a reload or link keeps it.
- After assigning, the order changes to **Periods & results** (or
  **Periods & progress**) first, then Questions/Skills, then Settings (§6).

### 3.3 Saving

Follows `docs/ux-principles.md` §5:

- Until students can open it, every edit saves on its own (text fields after a
  short pause in typing).
- **Once students can open it** (Dec 23, 2026), edits wait in a bar along the
  bottom: "3 unsaved changes. Students see the old version until you save.",
  with **See changes**, **Cancel 3 changes** and **Save changes**. They go out
  together, all or none. Leaving asks; if the browser closed, they're offered
  back. A question written meanwhile is made at once but isn't on the
  assessment, or in practice, until Save changes.
  **Dates on an assigned period are different** (Dec 23, 2026): a change
  waits in a yellow box under the period, which says what is still true and
  has **Cancel** and a button that says what it does ("Move Period 2 to
  Mon, Jan 11"). "+1 day" fills the dates in and waits too. The header pill
  says "New changes not saved yet", and leaving the page asks first. One
  period's other settings still save at once, with its saved dates.
- **Header pill**: green "✓ Saved automatically · Only you can see this
  draft"; assigned but not open, "· Students can't open it yet"; open, no pill
  (the bar says it). While
  saving: "Saving…". If a save fails: red "Not saved, retrying…", and the
  field keeps what was typed.
- **Next to the changed setting**: a small green "✓ Saved" for about 1.5
  seconds, then it fades. A failed save shows a red message there until it
  works.
- **One-time tip** the first time a teacher opens a builder: "STEMwise
  saves a draft as you work on it. Once students can open it, your changes
  wait until you press Save changes, and new dates wait for their own
  button." (Got it; stored per teacher.)
- **Toasts only for bigger actions**, with Undo when possible: "Assigned to
  4 periods", "Skill removed · Undo".
- Screen readers hear the header status (polite live region), not every
  field's checkmark.
- Settings that differ from the course default get a neutral "not the
  default" tag. Orange is reserved for unsaved or not-yet-applied changes.

### 3.4 Editing after students start

- **Planned (Nic, Dec 23, 2026; pictures first):** once students can open
  something, edits to it wait for **Save changes**, in a bar along the
  bottom with a list of what changed and **Cancel 3 changes**. See the table in
  `docs/ux-principles.md` §5. Until that's built, the rules below stand.
- Before anyone starts: everything can change.
- After a student has started an assessment: questions, points, time limit
  and shuffles are locked (as in 8a). The Questions tab shows them read-only
  with "Locked: students have started", and offers **Duplicate to edit**.
  Dates, score release, grade lock and per-student controls still change.
- Practice: skills can still be added or reordered after assigning; students
  keep their progress; a new skill starts at Not started for everyone.

---

## 4. Assessment tabs

### 4.1 Questions tab

Two columns: the questions on this assessment (left), the question bank
(right, sticky).

**Questions on this assessment:**

- Grouped by skill, in order, with drag handles (keyboard: move up/down).
- Each question: number, text, points (editable), remove.
- **Random block**: "Random [− 3 +] of this skill's 12 questions · each
  student gets a different set", points each, remove. The count is editable
  in place (1 up to the pool size; the pool counts questions not already
  picked and not held).
- Totals at the top ("8 questions · 16 points").

**Add questions panel** (tabs: Pick · Random · Write new):

- **Pick**: search, unit filter (starts on this item's unit), skill filter,
  a checklist. Questions already on the assessment are greyed out ("already
  added"); each shows how often it's been used. "Add N selected".
- **Random**: skill, how many, points each. "Add random block".
- **Write new**: the question editor in the panel, saving to a chosen skill
  (or a new one). The assessment stays in view.

This is today's `TestQuestions` and `AddQuestions` with the layout above;
the data model is unchanged except the random block count becoming
editable after adding.

### 4.2 Settings tab

A bar at the top: "Started from your course defaults. 2 settings here are
different from your defaults." **Reset to defaults** · **Edit course
defaults**.

Four cards:

**Before they start**

- **Instructions** (optional): rich text (bold, italic, underline,
  subscript, superscript, bulleted and numbered lists, links, images). The
  same editor is used everywhere (practice instructions, later resources and
  the syllabus). Stored as sanitized HTML (or a structured format the tech
  plan picks), rendered the same in the student sitting and in print.
- **Require an access code** (off by default): a code field (letters and
  digits, 4–12, case-insensitive) and **New code**. Students type it to
  start (and to start each later attempt, §7). It shows in the live view
  so the teacher can put it on the board. Changing it doesn't affect
  attempts already started.

**During the assessment**

- **Time limit** (minutes).
- **Shuffle questions**, **Shuffle answer choices**.
- **Show one question at a time** (off by default), with **Students can go
  back to earlier questions** (on by default; off locks each question once
  they move on).
- **Calculator**: Off / Basic / Scientific (§10.1).
- **Reference sheets**: chips for each sheet in the registry.

**Grading and results**

- **Gradebook category**: a dropdown of the class's categories with their
  weights, and **Not graded** last (replaces "Counts toward the grade").
- **Show scores**: **Right after they submit** (default) / After it closes
  / When you release them.
- **Also show which answers were right** (off by default). With attempts,
  answers show only after the student's last attempt (§7).

**Attempts** (switch, off by default = one attempt)

- On: attempts allowed (2, 3, Unlimited), score that counts (Highest,
  Latest, **Average**), wait between attempts (none, 1 hour, until the next
  day), "New random questions and numbers each attempt" (on), "Show right
  answers only after their last attempt" (on, and can't be turned off while
  attempts > 1). Details in §7.

Settings that are per period today (reference sheets, results, show
answers, graded) are set **once here for every period**. One period can
differ through its row's **Settings** button on the Periods & dates tab
(§5.4).

### 4.3 Moving "per period" settings to the item

Today `assessment_assignments` holds graded, results rule, show answers and
reference sheets per period. After this change those are **item settings**
(on `assessments`), copied to each period row when it's assigned, exactly
as `attempt_counts` is in 8c. A per-period difference is stored on that
period's row as today and shown as "Custom settings" on the row. Changing
the item setting offers to update periods that haven't opened yet ("Also
change Periods 3 and 5? They haven't opened.").

---

## 5. Periods & dates tab (assigning)

This replaces the Assign side panel in `docs/due-days-design.md` §4 and
today's `TestAssignForm` / `TestPeriodEditForm`. It uses the due-day rules
from that doc unchanged (§2.4 `period_meeting`, §2.5 `due_day` / `due_rule`,
§3.5 moving items when the calendar changes).

### 5.1 Layout, top to bottom

1. **Blockers bar** (only when something stops assigning), with a button to
   fix it: "Limiting reactant needs 3 more questions before you can assign
   this practice. [Go to Skills]"; "Add at least one question."
2. **Assign to:** a chip per active period, all ticked by default.
   **Same dates for every period** switch (on by default).
3. **Quick fill** (uses each period's school calendar and bell times):
   - assessments: **In class next meeting**, **In class on… ▾** (the month
     calendar from due-days §4.2), **Take-home, due next class**;
   - practice: **Due next class**, **Due in 2 classes**, **Due on… ▾**.
   - "Next class" and "In 2 classes" are counted per period, so A-day and
     B-day periods get their own dates.
4. **The dates table**, one row when "Same dates" is on ("All 4 periods"),
   one row per period when it's off (pre-filled from the shared row):

   | Column | Required? | Meaning |
   |---|---|---|
   | **Opens** | optional | Blank = as soon as you assign. |
   | **Due** | required (practice: required when graded) | On time before this. Shows on calendars. Missing after this if nothing was submitted. |
   | **Grade locks** | optional | After this nothing changes the grade. Blank = never. Replaces "Closes". |

   Each row shows its school time under the period name ("8:05–9:00 AM",
   "Doesn't meet Thu"), and inline warnings from due-days §4.2 ("Minimum
   day: 35 minutes, shorter than the 45-minute time limit").
5. **After the grade locks** (§8.3): practice "Students can keep practicing
   (grade stays the same)" by default / "It closes"; assessments "It
   closes" by default / "Students can retake it for practice".
6. **Footer**: a one-line summary ("In class on Thu, Dec 10 for all 4
   periods. Shows on their Canvas calendar.") · **← Settings** · **Assign
   to 4 periods** (disabled with the reason while a blocker shows).

Quick fill fills the cells with the worked-out times and stores the rule
(`due_day`, `due_rule`) so calendar changes can move them later. Typing a
time by hand in a cell makes that cell `exact` ("Set by hand"), as in
due-days §4.3.

**Without a school calendar** (due-days §4.4): the same tab, date-and-time
fields only, no quick fill, and a small "Set up your school calendar" link.

### 5.2 How the dates map to today's columns

- `opens_at`: Opens (null = assigned time, as today's "Opens now").
- `due_at` (practice) / the assessment's due: **Due**. Assessments today
  have `closes_at` only; this adds a due time (equal to the close time by
  default, so existing tests behave the same).
- **Grade locks**: new (`grade_locks_at`, null = never), plus
  `after_lock` (`practice` | `closed`).
- 8c's "A close time is optional · Close now" stays: an assessment with no
  Due and no lock stays open until **Close now**.

### 5.3 Editing an assigned period

The same tab after assigning: each period row is editable in place (dates
that have passed are read-only), with the rules from 8a/8c (a later close
only, extensions, own windows). There's no separate "Edit dates and
settings" form.

### 5.4 One period different

- **+1 day** moves that row's dates to the period's next class meeting
  (keeps the rule).
- **Settings** opens that period's differences in a small popover (dates
  aside): reference sheets, calculator, results release. The row then says
  "Custom settings".

---

## 6. After assigning

The same page, periods first.

**Assessments** (design board 4):

- Header primary slot: "Live now in Period 3" (red, opens the live view)
  when a period is live; otherwise "Needs attention · N" when there is
  something.
- **Periods & results** table: period and status ("Closed", "Live now",
  "Opens tomorrow", "Scores released"), when, a bar of submitted / in
  progress / not started with counts, and **the next step for that period**
  as its main button: Edit settings → Open live view → Release scores →
  Results. Plus Edit dates.
- Under it: **+ Assign to another period**, **Shift all dates…**.
- A collapsed **Questions** card: "Locked: students have started… Dates and
  score release still can [change]." **View questions** · **Duplicate to
  edit**.

**Practice** (design board P4):

- **Periods & progress** table: due status, a Proficient / Developing / Not
  started bar with counts, **Progress** and **Edit dates**.
- Under it: assign to another period, shift all dates, **Message students
  who haven't started** (roadmap item 6; until that's built, this button is
  left out).
- **Skills · 4** card: can still be edited (§3.4).

---

## 7. Attempts (assessments)

Builds on 8c, which already has per-student **Allow another attempt** and
**which attempt counts** (highest, default; or latest) on the test, copied
to each period.

New:

- **Class-wide attempts**: `attempts_allowed` on the assessment (1, 2, 3,
  null = unlimited), copied to each period like `attempt_counts`. A
  student starts attempt N+1 themselves from their result page when allowed
  ("Start attempt 2 of 3"). 8c's per-student "Allow another attempt" still
  adds one more for one student, on top.
- **Average** as a third `attempt_counts` value: the mean of all submitted
  attempts' scores (after late deductions and overrides).
- **Wait between attempts**: none / 1 hour / until the next day (the next
  school day if a calendar is set, else the next calendar day).
- **New paper each attempt**: a new draw for random blocks and a new
  shuffle (8c already does this for teacher-allowed attempts).
- **Right answers after the last attempt only**: "Show which answers were
  right" waits until a student has used their last attempt (or the
  assessment has closed for them). This combines with 8c's rule that
  answers wait until the test has closed for everyone.
- **Every attempt must start before the grade lock** (or the close, with
  "It closes"). Time limits apply to each attempt; extra time applies to
  each attempt.
- **Access code**: required again for each attempt (keeps retakes in the
  room).
- **Late attempts**: each attempt gets its own late deduction from when it
  was submitted, then the counted score is picked (§8.2).
- Which attempt counts stays hidden until results are released (8c rule B).
- Students see "Attempt 2 of 3 · Your highest score counts".

---

## 8. Late work, missing work and the grade lock

### 8.1 Class late and missing policy (Class settings, §9.2)

Canvas's options:

- **Automatically give a grade for missing work** (on/off, a percent,
  default 0%). Applied once Due passes with nothing submitted; replaced by
  the real score (with any late deduction) if the student submits later.
- **Automatically take points off late work** (on/off): a percent off per
  **day** or **hour** late, and a **lowest possible grade** (percent). The
  deduction is points off the total possible (a 90% two days late at 10% a
  day becomes 70%), never below the lowest grade. A score already below the
  lowest grade isn't raised.
- One policy for the whole class (not per category) to start.
- **The one explicit "Apply" in the app**: editing the policy shows "Not
  applied yet… changes 14 grades students already have" with **Undo
  changes** and **Apply to 14 grades**. Applying recalculates every
  affected grade and logs it.
- Teachers can **waive the late deduction** for one student on one item
  from Results (logged like a score override).

### 8.2 How it applies

- Late = submitted after Due. Missing = nothing submitted by Due.
- Practice: the grade is the best skill level reached by Due (as now).
  Work between Due and the grade lock can still raise it. The late
  deduction applies **only to what was gained after Due** (§17.4): a
  student at 80% on time who reaches 100% two days late at 10% a day gets
  80% + 20% × 0.8 = 96%.
- Assessments: each attempt's score gets its own deduction; then highest,
  latest or average is taken.
- Excused students (and their own windows from 8c) aren't late or missing.

### 8.3 Grade lock

- After **Grade locks**, nothing changes the grade: no new attempts count,
  practice doesn't move it, Missing becomes final (the missing grade, if
  the policy gives one).
- **After the grade locks**: "Students can keep practicing (grade stays the
  same)" or "It closes" (§5.1). Practice after the lock still counts toward
  skill levels (My skills), not the grade.
- Students see "Your grade is locked at 85% (Dec 18). You can keep
  practicing; it won't change your grade."
- Teachers see a lock icon on those grade cells and can still set a grade by
  hand (8c score overrides).
- Canvas grade sync (when built) stops sending changes for the item after
  its lock.
- Assessments with "Students can retake it for practice": a practice retake
  is a new attempt marked practice (never counted), allowed only once the
  assessment has closed for every period, because practice retakes show
  answers.

---

## 9. Class settings › Gradebook & defaults

A new section in class settings (design board 6), next to General,
Periods and the School calendar.

### 9.1 Gradebook categories

- A table: drag handle (keyboard: arrow keys), name, weight %, how many
  items are in it, remove.
- **Weight the categories** switch; with it on, the total must be 100%
  ("Total 100% ✓", or what's missing). With it off, weights are hidden and
  the grade is total points (docs/class-grade-design.md; practice and labs
  have a Points setting for it).
- **New weights wait** (Dec 23, 2026), and so does the switch: "Grades still
  use the old weights. The new ones would change 12 students' grades", with
  **Cancel** and **Use these weights**. Names, order, adding and removing
  save as they're made. A new category counts 0% until its weight is used;
  the starting set is used at once.
- **+ Add category**. Removing a category that has items asks which
  category they move to.
- The order is used in Grades and reports. Names should match the
  teacher's Canvas assignment groups (for the future Canvas sync).
- A new class starts with **no categories**. Class settings and the class
  page ask the teacher to set them ("Set up your gradebook categories"),
  and until then items go in "Not graded" (§17.5).

### 9.2 Late and missing work

As §8.1.

### 9.3 Course defaults

Tabs: **Assessments · Practice · Labs**. Each shows only what applies:

| Setting | Assessments | Practice | Labs |
|---|---|---|---|
| Gradebook category (incl. Not graded) | ✓ (default Quizzes) | ✓ (Practice) | ✓ (Labs) |
| How it's graded | score | best skill level reached by Due | Score or Completion |
| Calculator | ✓ (Scientific) | ✓ (Scientific) | ✓ (Scientific) |
| Reference sheets | ✓ (Periodic table) | ✓ | ✓ |
| Show scores / show right answers | ✓ | n/a (instant feedback) | n/a (lab report) |
| Time limit, shuffle, one at a time, access code | ✓ | n/a | n/a |
| Attempts | ✓ (1) | n/a (unlimited) | ✓ attempts that count (roadmap 2026-12-08 #1) |
| After the grade locks | It closes | Keep practicing | Keep doing the lab for practice |
| Questions per round | n/a | fixed for now | n/a |

- New items **copy** the defaults when they're made. Changing a default
  never changes existing items. **Apply to those drafts too…** offers to
  update drafts that haven't been assigned.
- Course defaults save automatically ("✓ Saved automatically · Used for new
  items only").
- Each item's Settings tab shows which settings differ ("not the default")
  and **Reset to defaults**.

---

## 10. Student tools

### 10.1 Calculator

- Setting per item: **Off / Basic / Scientific** (course default per kind).
  Available in practice, assessments and labs.
- Scientific keys: 2nd, sin, cos, tan, π, log, ln, 10ˣ, eˣ, **EE** (× 10ⁿ),
  x², √, xʸ, ( ), AC, ⌫, Ans, (−), the digits and operators. Basic: the
  digits, the four operators, %, √, AC, ⌫.
- **Type or click**: a text line takes typed input (`45.0/(22.99+35.45)`,
  `6.022E23`); Enter evaluates, Esc clears; the keys insert into the same
  line. A short history (last 10). **Copy to answer** puts the result in
  the current answer box.
- Evaluated by a small parser of our own (no `eval`). Degree mode by
  default (DEG shown). Results shown to 10 significant figures, never
  rounded to sig figs for the student.
- Accessible: real buttons with labels ("times 10 to the power"), the line
  is a labeled input, results announced politely.

### 10.2 Movable windows (calculator and reference sheets)

- The calculator and each reference sheet open in **their own window**
  inside the page: drag by the title bar; minimize; close. Reference-sheet
  windows also **resize** from the corner and **zoom** (− / +).
- More than one reference sheet can be open at once.
- Positions and sizes are remembered for the rest of that sitting
  (including reloads), per student per item.
- **Reset layout** in the header puts everything back.
- Windows stay inside the page, so focus tracking (secure test mode) isn't
  triggered.
- Keyboard: windows are dialogs reachable from the header's tool buttons;
  arrow keys with a modifier move a focused window.
- **Side by side or floating** (§17.6): under 1280 px wide the windows
  open **side by side**, docked to the right of the question; at 1280 px
  and wider they **float**. Students can switch either way from the
  header, and the choice is remembered like the window positions.
- Later (roadmap item 5): click a value on a sheet to insert it.

### 10.3 Other student-facing parts

- Access code screen before starting (and before each attempt).
- One question at a time: Previous / Next, a question map, and "can't go
  back" stated before starting when that's set.
- After submitting: a receipt ("Submitted 10:42 AM · 8 of 8 answered").
- Attempts and grade lock messages (§7, §8.3).

---

## 11. Printing (assessments)

**Print…** in the header opens a dialog (design board 7):

- **Student copies:**
  - **Same version for everyone**: how many copies;
  - **A different version on every copy**: how many versions. Each version
    shuffles questions and choices and makes its own random-block draw.
    "Version 7" is printed on every page.
- **Answer key**: one key (same version) or **one key per version**, plus an
  optional **one-page summary grid** of every version's answers.
- **On each copy**: name/period/date lines, instructions, points per
  question, space to show work, the chosen reference sheets at the end.
- **Preview** of a page, updating with the options.
- **Make PDFs**: two files, student copies and keys, so keys never end up in
  the student stack.
- The **print set is saved** (each version's seed and order), so any
  version's key can be reprinted later.
- Rules: shuffling is always on for printed versions; if there are no random
  blocks, warn "These copies only differ in order". Printing is allowed any
  time, drafts included, and after assigning (paper make-ups).
- Paper scores: the teacher types each student's total in Results (a score
  override with the note "Paper, version 7"). Scanning is out of scope.
- PDFs are made in the browser or on the server (tech plan picks); math
  formatting (subscripts, superscripts) must print correctly.

---

## 12. Practice tabs

### 12.1 Skills tab

- **Skills in this practice**: ordered list with drag handles, each with
  its question count. A skill with fewer than 10 active questions is
  flagged in amber ("7 of 10 questions needed") with **+ Add 3 questions**
  (opens that skill's question editor). **Questions** opens the skill.
  Remove.
- **Add skills** panel (sticky): search, unit filter (this unit first),
  each skill's question count and where it's used, "Add N skills",
  **+ New skill**.
- Assigning is blocked until every skill has 10 active questions (the rule
  that exists today), shown on the tab and in the Periods & dates blockers
  bar.

### 12.2 Settings tab

- The course-defaults bar (as §4.2).
- **Before they start**: instructions (rich text; replaces today's
  description field).
- **Grading**: gradebook category (incl. Not graded) and the plain rule:
  "The grade is the best skill level each student reaches by Due. Late and
  missing work follows your class's late policy."
- **Tools for students**: calculator, reference sheets.
- **How practice works** (nothing to set): unlimited rounds, instant
  feedback, new questions each round; questions per round fixed for now.

### 12.3 Periods & dates tab

As §5, with practice quick fills and "Due" required only when graded.
Every period gets the same skills; per-period skills are dropped (§17.2).

---

## 13. Labs

Out of scope for the page redesign here; labs get the same one-page shape in
a later plan. What this doc adds for labs now: their course defaults (§9.3),
gradebook category, calculator and reference sheets settings, and the grade
lock, used when the lab assign form is replaced (due-days D3).

---

## 14. What's replaced or removed

- `/classes/[id]/tests/new`, `/classes/[id]/practice/new`,
  `/classes/[id]/practice/[reviewId]/edit` pages.
- The Publish / Back to draft buttons (status is Draft until assigned).
- `TestAssignForm`, `TestPeriodEditForm` (`app/ui/test-period-forms.tsx`).
- The practice assign forms (`app/ui/assignment-forms.tsx`,
  `app/ui/assign-now.tsx`) for practice.
- The Quiz/Test choice (`KindChoice` in `app/ui/test-builder.tsx`); the
  `kind` column stays in the database for now, defaulting to one value.
- "Counts toward the grade" / graded checkboxes, replaced by the gradebook
  category ("Not graded" = ungraded).
- The Assign side panel design (`docs/due-days-design.md` §4.1–4.2):
  replaced by the Periods & dates tab. due-days §4.3 (per-period overrides)
  and §4.4 (without a school calendar) apply inside the tab. **due-days Part
  D** becomes "the Periods & dates tab" in the build order below.

---

## 15. Data model (additive sketch; names settled in the tech plan)

- `courses`: none (categories and policy get their own tables).
- `gradebook_categories` (`id`, `course_id`, `name`, `weight`, `position`).
  `courses.weighted_categories` boolean.
- `course_late_policy` (`course_id`, `missing_on`, `missing_percent`,
  `late_on`, `late_percent`, `late_interval` `day|hour`, `lowest_percent`,
  `updated_at`) and a log of applies.
- `course_defaults` (`course_id`, `kind` `assessment|practice|lab`,
  `settings` jsonb, validated per kind).
- `assessments`: `category_id` (null = Not graded), `instructions_html`,
  `access_code`, `one_at_a_time`, `allow_back`, `calculator`
  `off|basic|scientific`, `reference_sheets`, `results_rule`,
  `show_answers`, `attempts_allowed`, `attempt_wait`, `attempt_counts`
  gains `average`, `after_lock`.
- `assessment_assignments`: `due_at`, `grade_locks_at`, `after_lock`,
  `due_day`, `due_rule` (from due-days), and the existing per-period
  settings as overrides.
- `reviews` (practice): `category_id`, `instructions_html`, `calculator`,
  `reference_sheets`. `assignments`: `grade_locks_at`, `after_lock`,
  `due_day`, `due_rule`.
- `assessment_attempts`: `practice` boolean (post-lock practice retakes),
  `late_deduction`.
- `late_waivers` (or a kind of score override): item, student, by, at.
- `print_sets` (`id`, `assessment_id`, `created_at`, `mode`, `count`,
  `options`), `print_versions` (`set_id`, `number`, `seed`, `order` jsonb).
- `teacher_tips_seen` (or a profile jsonb) for the one-time save tip.

Every existing row keeps working: new columns default to today's behavior
(no category = falls back to "Practice"/"Quizzes" by kind for display until
the teacher sets categories; no lock; one attempt; no code).

---

## 16. Build order

Each step ships alone, on its own branch, with its migration shown before
it's applied.

1. **Shared foundations.**
   - The save-status pill, "✓ Saved" checkmarks, toasts and the one-time
     tip as shared components (§3.3).
   - The rich-text editor (and its sanitizer and renderer).
   - (Done 2026-12-09: brand-colored checkboxes and radio buttons in
     `app/globals.css`.)
2. **Class settings: gradebook categories and course defaults.**
   Categories with weights and order; course defaults per kind (copy on
   create). Items get a gradebook category ("Not graded" replaces the
   graded switch).
3. **Assessment page, Questions and Settings tabs.** One page with tabs; "+
   Add to unit" makes a draft; no New page or Publish step; Quiz/Test
   choice removed. New settings: instructions (rich text), access code, one
   at a time (+ go back), calculator setting (stored; the tool comes in step
   8), show scores default "right after they submit". Item-level settings
   copied to periods (§4.3).
4. **Periods & dates tab (assessments).** Due, Opens, Grade locks, after
   the lock, per-period rows, +1 day, per-period Settings, blockers, Assign.
   - **With** due-days Parts C (school calendar) built: quick fill uses
     "Next class" and bell times.
   - **Without** it yet: the date-and-time version (due-days §4.4) first,
     quick fill added when C ships.
   - Replaces `TestAssignForm` / `TestPeriodEditForm` (this is due-days
     D1).
5. **After assigning (assessments).** Periods & results first, next-step
   buttons, header primary slot, locked Questions card.
6. **Late and missing policy, and the grade lock in grading.** The class
   policy with Apply to N grades, waivers, missing grades, lock behavior,
   Canvas-ready grade states.
7. **Attempts, class-wide.** On top of 8c: attempts allowed, average, wait,
   answers after the last attempt, access code per attempt, late deduction
   per attempt.
8. **Student tools.** The typed calculator, movable/resizable windows for
   the calculator and reference sheets, Reset layout, Side by side.
9. **Practice page.** Skills · Settings · Periods & dates, practice quick
   fills (due-days D2), after-assigning view, blockers.
10. **Printing.** The dialog, versions, keys and the summary grid, saved
    print sets, typed paper scores.
11. **Labs** on the same shape (later plan; due-days D3).

Later, from the roadmap (not in this plan): click a value on a reference
sheet to insert it (item 5), Message via Gmail (item 6), Resources (item 7),
Syllabus tab (item 8).

---

## 17. Open questions: answered 2026-12-10

1. **"Assessment" or "Test"?** **"Assessment" on teacher screens** ("New
   assessment", the Assessments tab of course defaults); **the teacher's
   own title on student screens** ("Start Moles quiz"). Recorded in
   `docs/navigation-redesign.md`.
2. **Different skills per period for one practice?** **Dropped.** Every
   period gets the same skills.
3. **Recommended, to confirm:** **all confirmed** as written:
   - attempts: Highest is the default score that counts; the access code is
     required on every attempt; a late retake counts with its own late
     deduction;
   - late policy: one policy per class (not per category); teachers can
     waive the deduction for one student;
   - printing: always shuffle printed versions; paper scores are typed in
     Results; printing allowed any time;
   - windows: more than one reference sheet open at once; positions
     remembered for the sitting.
4. **Practice after Due, before the lock:** the late deduction applies
   **only to the part gained after Due** (80% on time, 100% two days late
   at 10% a day → 80% + 20% × 0.8 = 96%), so late practice is always worth
   doing.
5. **Starting gradebook categories:** a new class **starts with none** and
   asks the teacher to set them (§9.1).
6. **Student devices:** a real mix. Calculator and reference-sheet windows
   open **side by side under 1280 px wide** and **floating at 1280 px and
   above**; students can switch (§10.2).
