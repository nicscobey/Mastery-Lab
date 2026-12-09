# Titration lab: ready for students (MVP plan)

Status: **approved 2026-12-09** (with changes to decisions 4 and 8, below),
building on branch `lab-mvp` (from `main` at `a9904e6`, phase 7 live).

This plan covers the seven items under "Titration lab: fix before it's
ready" in `docs/roadmap.md`: four bugs found in a full guided run on
2026-12-09 (1–4) and three grading changes decided the same day (5–7). The
roadmap already says what each should do; this plan says how, what needs a
migration, and lists only the questions that are still open, each with a
recommendation.

Wording rules as always: no form of "master" on screen; teacher screens
don't say "assignment"; US spelling.

## What needs a migration

**One migration, for item 5 only** (completion-only credit). Everything
else is in the lab, the scoring module and the screens:

- New lab events (`trial_restarted`, `answer_checked`, `stopcock_refused`,
  `burette_ran_out`, `reading_refused`) need nothing: the database accepts
  any event type matching `^[a-z_]{1,40}$`.
- Clearing a restarted trial's readings needs nothing: the lab saves the
  whole `trials` array each time.
- The new rubric needs nothing: scores are stored with their
  `scoring_version` and signed by the app.
- Any lab version is accepted (`^[0-9]+\.[0-9]+\.[0-9]+$`).

The migration (written into `supabase/migrations`, uncommitted, and shown
to you before it's applied anywhere) would:

1. Add `lab_assignments.completion boolean not null default false`, with a
   check that it's only true on a graded lab (`not completion or graded`).
   Today's rows stay **Score**. On screen, the three choices are **Score**
   (graded, not completion), **Completion** (graded, completion) and **Not
   graded**.
2. Give `create_lab_assignment` and `update_lab_assignment` a
   `p_completion boolean default false` parameter. The old five-argument
   calls keep working, so the live app is fine between the migration and
   the app deploy. Like Graded, it's locked once a student has started
   (decision 5 below).
3. Replace `lab_gradebook_cells` and `my_lab_assignments`, adding
   `completion` as a last column. For a completion lab, a **guided attempt
   handed in by the student's deadline** is the grade: **100**, whether or
   not its score is stored yet (so "score pending" never applies). Nothing
   handed in at all is **Missing** (0); a hand-in only after the deadline
   is **Late** (decision 4).
4. Decision 4 also changes score labs and practice: work handed in only
   after the deadline shows **Late** rather than Missing, with its grade 0
   until the teacher changes it, and Needs attention says "Late: review
   grade" for it. Truly missing work (nothing handed in) stays Missing. The
   views and `student_missing_work` change to match (the details go in the
   migration, shown to you first).

DB tests: completion by the deadline → 100 (scored or not), after it →
Late (0), nothing → Missing; late score labs and practice → Late, not
Missing; the
five-argument RPC calls still work; completion can't be set on a lab that
isn't graded, or changed after the first attempt.

## Already-scored attempts when the rubric changes (item 7)

- `SCORING_VERSION` goes from `1.0.0` to `2.0.0`.
- **Stored scores aren't touched.** Each is signed with the version it was
  worked out with, and the report shows its stored areas, so an attempt
  scored with the old rubric keeps its 15 / 30 / 30 / 25 report and total.
  Its report gets a small note: "Scored with the earlier rubric
  (December 2026)."
- **A handed-in attempt with no stored score yet** (score pending) is
  scored with the new rubric when its report is first opened, as now.
- **Attempts in progress at the deploy** are scored with the new rubric
  when handed in. Their records have no `answer_checked` events, so
  their calculations are marked as today (the final answers).
- Production has only test runs so far, so there's nothing to rescore. If
  you ever want old scores redone, that needs its own small migration
  (today a score is stored once per attempt), so it's not in this plan.

## Item by item

### 1. Running out of NaOH

**What happens today.** The "too early" reaction only fires once the
sample is in the flask. Before that, NaOH may run into the waste beaker
freely ("that's how the burette is set"), so a student can empty most of
the burette during setup. Nothing notices an empty burette mid-trial.

**Build:**
- **Guided:** opening the stopcock is allowed only in the drain step
  (bringing the meniscus onto the scale) and the titration steps. Anywhere
  else the stopcock doesn't open and Salty replies ("Not yet: we'll open
  the stopcock when it's time to titrate."), with new wording on repeats.
  The first time is free; each repeat costs a technique check (decision 1).
- **In the drain step**, running more than 2.00 mL past the 0.00 line
  (decision 2) closes the stopcock, gets a reply ("Whoa, that's plenty!")
  and counts as the same mistake (`drained_too_far`). After the endpoint,
  before the final reading, the stopcock is refused with its own reply
  ("any more NaOH would spoil the final reading").
- **Mid-trial, the burette runs out:** the lab detects it (the meniscus
  reaches the bottom of the scale with the stopcock open), closes the
  stopcock, and Salty asks the student to start the trial over (item 3's
  restart, with the "Your turn" highlight on New trial). That trial is
  never scored (its readings are cleared by the restart).
- **Prevention:** when the student records an initial reading, if the
  NaOH left wouldn't reach the expected endpoint plus a 3.00 mL margin
  (decision 3), a note suggests New trial for a full burette. The student
  can carry on anyway. *As built:* free play only, because a guided run
  can't get there (the drain step stops at 2.00 mL, and every accurate
  trial starts from a full burette).
- **Free play:** the empty-burette and prevention situations get a short
  note in the lab (no Salty). The stopcock isn't restricted.

### 2. Stale reminders

**What happens today.** The "no indicator" reminder's fix is done only
when the indicator is in **and the stopcock is closed**. A student who adds
indicator with the stopcock still open keeps the reminder as the task
(its label even still says "add phenolphthalein"), and it has no "fixed"
line.

**Build:**
- A reminder's fix is done as soon as the problem it's about is solved
  (for "no indicator": indicator in the flask, whatever the stopcock).
  Then Salty says a short acknowledgment ("That's better: now we'll be
  able to see the endpoint.") and the step's own task and highlight come
  back.
- Every reminder that becomes the task is checked the same way and gets
  an acknowledgment: no indicator, keep swirling, stop swirling, and the
  urgent ones (no goggles, too early).
- Guide tests for each: the fix completes, the acknowledgment is said
  once, the step's task and highlight return.

### 3. "New trial" during an unfinished trial

**Build:**
- In an unfinished trial, New trial asks first ("Start Trial 1 over? Its
  readings will be cleared."). Yes: that trial's readings are cleared on
  the computer, the flask gets a fresh 25.00 mL sample and the burette is
  refilled to 0.00 mL. The trial number stays the same, and the lab logs
  `trial_restarted`. Salty's script goes back to that trial's setup steps.
- A finished trial never changes; New trial after one moves on as today.
- Restarting costs nothing by itself (decision 6 for mistakes made
  before it). Same in free play, without Salty.

### 4. Negative titres (safety net)

**Build:**
- Clicking the NaOH bottle mid-trial asks "Start Trial N over?" (the
  restart above) instead of refilling, so the initial reading can't go
  stale.
- A final reading lower than or equal to the initial reading is refused
  and never recorded (`reading_refused`): Salty explains in guided mode; a
  short note in free play.
- "Calculate titre" never shows a zero or negative titre. Scoring ignores
  any such trial (in records from before this fix) as if unfinished.

### 5. Completion-only credit

**Build:** the migration above, then:
- The three choices (**Score**, **Completion**, **Not graded**) wherever a
  lab is assigned: Assign now in the picker, the lab's page (assign and
  Edit dates). Score is the default.
- **Grades:** a completion cell shows **Complete** once handed in by the
  deadline, **Late** for a hand-in only after it (0 until the teacher
  changes it), and **Missing** if nothing was handed in. The CSV gives 100
  (0 for Late and Missing). Averages count Complete as 100.
- **The lab's page:** the period row says "Completion"; the results still
  show each student's score (the report is unchanged).
- **Student:** the banner says "Graded on completion: hand it in by the
  due date for full credit." Home and Unit work show **Done** once handed
  in by the deadline (decision 7), and the full score report stays as it
  is.

*As built (2026-12-09):*
- The choice is a "Grade" group of three cards; the lab's page row says
  "Graded on completion", "Graded on the score" or "Not graded", and its
  edit link is now "Edit dates and grading".
- **Late** shows for every kind (decision 4): Grades "Late", "Late: 86%"
  or "Late: 100%"; the lab's results and the student's work list show a
  Late tag; Needs attention says "Late: review grade for [title]", and
  Home's line per class counts late separately ("1 missing, 1 late").
- **Accept late work** (agreed at the migration review instead of a lab
  grade adjustment): on a Late lab cell in Grades, the lab's results row
  and the student's lab row. After "Count [name]'s late hand-in as on
  time?" it sets that student's deadline to just after their latest
  hand-in, so the lab becomes Complete, or its score counts. Grade
  adjustments with a penalty are on the roadmap.
- A dismissed Late flag comes back only when the student hands in more
  late work (for practice: answers more).
- The student banner for late work: "Your teacher will see it was late
  and decide how it counts."

### 6. Check and retry calculations

The correct answers come only from the student's own titres (the true
concentration is used only in Results), so checking needs **no server
call and reveals nothing secret**. It runs in the lab, with the same
marking as the scoring module.

**Build:**
- **"Check my answers"** on the results sheet checks the four
  calculations. Each answer shows ✓ or **Not quite**, with the part
  that's off: the number, the units, or the significant figures (number
  first: units and sig figs are only judged once the number is right). It
  never shows the correct value.
- Marking is today's: each step is judged from the student's own earlier
  answer, so one slip isn't punished twice.
- **Up to 3 checks per answer.** An answer that's right locks as ✓.
  After its 3rd miss it locks as it is. The true concentration and the
  correct values appear only after Hand in, as now.
- Each check is logged (`answer_checked`, with the answer text and what
  was off), and the teacher's report shows how many tries each answer
  took ("Right on try 2").
- **Scoring:** right on any of its 3 tries = full points for that answer
  (5: 4 for the number, 1 for units and sig figs). An answer never checked
  is marked as today. One locked after 3 misses is marked as today, on
  the locked text (edits after the lock are ignored). Only the first 3
  checks of an answer count.
- Salty's multiple-choice questions aren't part of this (they're answered
  one at a time, as today).

### 7. Gentler scoring

**Build** (`SCORING_VERSION` 2.0.0):
- **Technique, 30:** the mistake checks as today, plus the new "opened the
  stopcock too early" check (decision 1). The first time of each is
  free; a repeat costs that check's points.
- **Burette readings, 30:** unchanged.
- **Results, 15:**
  - **Endpoint, 5:** −2 for each accurate trial that went more than
    0.20 mL past the endpoint (minimum 0). Only a trial still unfinished at
    hand-in costs the same; a restarted trial never counts, only the run
    that replaced it (decision 8).
  - **Precision, 5:** best two titres within 0.20 mL = 5, within 0.40 mL
    = 3, otherwise 0.
  - **Accuracy, 5:** within 5% of the true concentration = 5, within 10%
    = 3, otherwise 0.
- **Calculations and questions, 25:** as today, with retries (item 6).
- Update the "Scoring rubric" section of `docs/titration-lab.md` with the
  module, and the report's wording where limits are quoted ("good results
  agree within 0.10 mL" becomes 0.20 mL).
- Scoring tests: each area at its limits, retries, old records without
  checks, and a 1.0.0 stored score still shown as stored.

## Decisions

Approved 2026-12-09 as recommended, except 4 and 8 (marked).

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Technique points with the new check** | a) **6 checks × 5** = 30 (the five today plus "opened the stopcock too early"). b) 5 × 6 as in the roadmap table, with the early stopcock folded into "filled the burette with the stopcock open". | **a.** It's a different mistake, and the report should say which one it was. |
| 2 | **Draining in the drain step** | a) Allowed until 2.00 mL past the 0.00 line, then a reply, and it counts as the early-stopcock mistake. b) No limit (only outside the drain step is refused). | **a.** This is how the burette got emptied in your run. |
| 3 | **Prevention margin** | a) Suggest a refill if the NaOH left is under the expected endpoint + **3.00 mL**. b) + 5.00 mL. | **a.** Enough for a rough overshoot without nagging on a normal start. |
| 4 | **Completion handed in late** | a) Missing (0) with "Late: Complete". b) Late counts as complete (100). | **Decided (changed):** neither. Work handed in only after the deadline shows **Late**, not Missing, for every kind: completion labs "Late" (0 until the teacher changes it), score labs "Late: 86%", practice "Late: 100%". Needs attention says "Late: review grade". Nothing handed in stays Missing. |
| 5 | **Changing Score / Completion later** | a) Locked once a student has started, like Graded. b) Can change any time (grades recompute). | **a.** Same rule as Graded; changing it later would silently change grades already seen. |
| 6 | **Mistakes before a restart** | a) Still count (technique and misreads happened); the restart itself is free. b) Cleared with the trial. | **a.** Otherwise restarting becomes a way to erase mistakes. |
| 7 | **Student row for a completion lab** | a) **Done** (the score is in the report). b) "Done · 86%" as for score labs. | **a.** Showing a score that isn't the grade invites "why 86% if it's complete?". |
| 8 | **Endpoint for an unfinished trial** | a) −2, the same as an overshoot. b) The whole 5. | **Decided: a,** for a trial still unfinished at hand-in only. Restarted trials never count. |
| 9 | **Old 1.0.0 scores** | a) Keep as stored, with a note on the report. b) Rescore (needs a migration to replace a stored score). | **a.** Only test runs exist; scores stay what they were when given. |

## Order of work (commits)

1. This plan, then your OK.
2. Item 4 and item 3 (restart and the reading checks: the others build on
   the restart), with lab and guide tests.
3. Item 1 (stopcock rules, running out, prevention) and item 2 (reminders),
   with guide tests.
4. Item 7 (rubric 2.0.0) and item 6 (check and retry), with scoring tests
   and the docs' rubric section.
5. Item 5: the migration (shown to you first), DB tests, then the
   screens.
6. Browser tests and screenshots: the assign choices, Grades "Complete",
   the student banner; lab checks where the browser can reach them.
   *Done:* `e2e/13-late-labs.spec.ts` (a Zoology class seeded with a
   completion lab, one on-time and one late hand-in) covers Complete, Late,
   Needs attention, the locked choice and Accept late work; the lab checks
   were run by hand in the browser.
7. A full guided run by hand on a laptop before deploy (the browser tests
   can't play the lab through).

Deploy as before: checks, dry run, migration to hosted, then merge to
`main`. The migration goes first; the old app keeps working with it.
