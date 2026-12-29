# builder-2: one-page builder steps 5, 6 and 7

Branch `builder-2`, from `main` at e628eae (steps 1–4, live). Not pushed,
not deployed. Design: `docs/one-page-builder-design.md` §6, §7, §8, §16.
Every migration here is applied to the local database only (as a file, with
the scratchpad `apply-sql.mjs`; no reset).

Decisions follow the design's recommendations. Where the design is silent,
the choice made is written under "Decisions" in each step, so you can
change it.

# Step 5: after assigning (assessments)

Status: built. Migration `supabase/migrations/20261223120000_mastery_lab_after_assigning.sql`.

## Migration

- **Additive.** One new function, `public.duplicate_assessment`; nothing
  existing changes. Applied locally (no reset).
- **What it copies:** every item setting, the gradebook category, and the
  questions and random blocks with their points, in order.
  - Questions written "Only on this assessment" are copied into the copy's
    own hidden skill (choices, answer key, explanation).
  - Questions from the class's skills are shared, not copied.
- **What it doesn't copy:** the access code, periods and attempts.
- **Order on hosted:** after `20261222120000`. The live app doesn't call
  it, so the database can go first.

## What's on the page

- **Tabs once assigned:** Periods & results · Questions · Settings, without
  the step numbers a draft has.
- **Periods & results table,** one row per period:
  - where it is: Opens (date), Live now, Open, Closed, Scores released,
    Archived;
  - when it's due;
  - a bar of submitted and in progress, with the counts;
  - its next step as the main button: Edit settings → Open live view →
    Release scores → Results, plus Edit dates.
  - Below: **+ Assign to another period** and **Shift all dates…**.
- **The header's primary slot:** "Live now in Period 3" (red, opens the
  live view), else "Needs attention · N", else Assign… while a period is
  left to assign.
- **More ▾** (assigned only): Duplicate, Archive.
- **Locked Questions card** once students have started: View questions and
  Duplicate to edit. The page-wide "Locked" note gives way to it on this
  tab and stays on the others.
- **The period rows below** ("Dates and settings by period") are the same
  editable rows as before. Edit dates and Edit settings jump to them.

## Decisions

1. **Results while it's open.** The design's next step is Results only at
   the end. Teachers also look at results mid-way, so a small "Results"
   link sits in the Students cell whenever there's work and Results isn't
   already the main button.
2. **Stages.**
   - "Live now" means someone is working; an open period with nobody
     working is "Open", with Open live view as a plain button.
   - "Scores released" means released by hand, or "after it closes" once
     nobody can still take it. "Right after they submit" periods say
     "Closed".
   - Release scores is the main button only for "When you release them".
     The row's own "Release results" stays for releasing early.
3. **Several live periods:** "Live now in 2 periods" opens the live view
   for all periods.
4. **Needs attention · N** counts students with a Needs attention flag on
   this assessment (missing, or paused past their close) and links to the
   class page's Needs attention card.
5. **Shift all dates…**
   - Moves every period that hasn't closed by N class meetings when its
     dates follow the school calendar, else N days (1–10).
   - Opens moves only if it hasn't passed; Due and the grade lock move when
     set.
   - Each period is saved with the same checks as editing it; the message
     names any period that couldn't move.
6. **Duplicate.**
   - The copy is "Copy of <title>", at the end of the same unit, with no
     access code: retakes in the room get a new code.
   - A question the original holds out of practice stays held by the
     original only, because a question has one hold.
   - The copy opens with its name selected, like a new draft.
7. **Drafts** keep "Remove from class" as a plain button; More ▾ is for
   assigned assessments.

## Tests

- **DB** (`after-assigning.test.mjs`): settings, category and items copied;
  own questions copied with the right answer and explanation; shared ones
  shared; no code or periods; the copy's questions can change; owner only.
  The catalog test lists the new RPC (158).
- **Unit** (`lib/test/assessment-page.test.ts`): tab order and labels,
  every stage and next step, the students bar, the header slot.
- **Browser** (`e2e/27-after-assigning.spec.ts`):
  - tab order and stages;
  - Live now in the header;
  - Release scores, then Results;
  - Edit dates;
  - the locked card's View questions and Duplicate to edit;
  - More › Duplicate;
  - Shift all dates;
  - phone width.

  Specs 15, 17, 18, 21 and 26 now use the results table for Open live view
  and Results, and the "Periods & results" tab name.

# Step 6: late and missing work, and the grade lock in grading

Status: built. Migration `supabase/migrations/20261224120000_mastery_lab_late_policy.sql`.

## Migration

- **Additive.** It adds three tables, new functions and one new view,
  `grade_sync_states`. It also replaces seven views with the same columns
  in the same order, with new columns only at the end:
  - `gradebook_cells`, `my_assignments` and `student_assignment_grades`
    (practice);
  - `lab_gradebook_cells` and `my_lab_assignments` (labs);
  - `test_gradebook_cells` and `my_tests` (assessments).

  It also replaces one function, `private.test_counted_attempt`. Applied
  locally (no reset).
- **New tables:**
  - `course_late_policy`: the applied values, plus `pending`, the draft
    that isn't applied yet;
  - `course_late_policy_applies`: the log, append-only;
  - `late_waivers`: append-only; the newest row for a student and item
    decides.
- **Nothing changes until Apply.** With no applied policy, or one with both
  switches off, every view gives exactly today's result. The full DB suite
  (288 tests) passes unchanged.
- **Order on hosted:** after `20261223120000`. The app reads the new view
  columns, so the database goes first. The old app ignores the new columns.

## What's on the page

- **Class settings › Late and missing work**, between the categories and
  the course defaults, with the two switches from §8.1:
  - "Give a grade for missing work", with a percent;
  - "Take points off late work": a percent per day or hour, and the lowest
    possible grade.

  Under the switches are examples in plain words, worked out with the same
  rules as the database: "An assessment at 90% handed in two days late:
  70%" and "Practice at 80% by Due, 100% two days late: 96%".
- **Saving.** The form saves as the teacher types, as a draft that changes
  no grade. "Not applied yet. Applying changes N grades students already
  have." with **Undo changes** and **Apply to N grades**. Once applied:
  "✓ Applied Dec 11 · changed N grades".
- **Results** (assessments, labs and the practice grading table) show
  "Late −10%" under the grade, with **Waive late deduction** or **Take the
  late points off again**. Missing shows the missing grade.
- **Grades tab** (with a policy): late work shows its reduced grade with
  "Late −10%" under it. Missing shows "Missing · 50%", and averages use those
  grades.
- **Students** see the same grade:
  - practice and labs use `policy_grade_pct`;
  - assessment scores are after the deduction, with "Handed in late: 10
    points off" on the result page.

## Decisions

1. **The draft is kept on the server** (`pending`), so a reload doesn't lose
   it. "Undo changes" throws the draft away. A draft equal to what's
   applied isn't a draft.
2. **"N grades"** counts each student's grade on each graded item in the
   class (`grade_sync_states`) that would be different under the draft.
   That includes a grade appearing where there was none: with a policy,
   Missing starts at Due.
3. **A part of a day or hour counts as a whole one**, as Canvas does.
   Deductions stop at 100 points.
4. **When the policy applies.** It applies only after the teacher turns a
   switch on and clicks Apply:
   - **No policy, or both off:** exactly today's rules. Practice "Late" is 0
     until adjusted, a lab hand-in after the deadline is 0, and assessment
     Missing waits for the close.
   - **Missing only:** late work counts in full (Canvas does the same).
   - **Late only:** missing work stays 0.
5. **Practice.**
   - Each rise after Due is reduced by its own lateness, from the answer's
     time. 80 by Due plus +10 one day late and +10 three days late is
     80 + 9 + 7.
   - When late work raised the grade, it's never below the lowest grade,
     nor above what was reached.
   - The teacher's adjusted grade still wins.
   - Nothing on time and nothing answered gets the missing grade.
6. **Assessments: what's late.**
   - An attempt is late when it started after the student's Due. It is
     also late when the student submitted it after Due and after its own
     time ran out.
   - An attempt started by Due and ended by the timer, the close or the
     teacher (time limit, extra time, a pause, Submit for student) is on
     time. Without this rule, "Due end of class" would make every timed
     test that runs past the bell late.
   - The student's Due includes their extra minutes, as their close does.
   - The deduction counts from the submit time.
7. **Assessments: overrides and Missing.**
   - An overridden attempt score is the teacher's number: no deduction.
   - With a policy, Missing (and the grade) starts at the student's Due,
     not the close.
   - Students with their own window (8c) are never late, and Missing waits
     for their own close.
8. **Labs.**
   - Each late hand-in gets its own deduction, then the best score counts,
     including a late hand-in that beats the on-time score.
   - A completion lab handed in late is 100 minus the first late
     hand-in's deduction.
   - "Accept late work" (a later deadline for the student) still makes it
     on time.
9. **Waivers.**
   - A waiver removes the late deduction only. It doesn't excuse the
     work.
   - Logged as rows; a student can't set one.
10. **The lock.**
    - Assessments already close at the grade lock (step 4), so no new
      attempt counts after it, and Missing is final.
    - `locked` is true once the student's lock has passed. The teacher can
      still override.
    - Practice and labs have no lock date yet. Theirs comes with their
      dates pages (steps 9 and 11), and `locked` is false for them until
      then.
    - **Practice retakes after the lock** ("Students can retake it for
      practice") need the attempt changes, so they're built in step 7.
11. **Canvas-ready states.** Each teacher grade view ends with these
    columns, and `grade_sync_states` lists them for every graded item:
    - `late_deduction` and `late_waived`;
    - `late_policy_status` ('late', 'missing' or 'none');
    - `excused`;
    - `locked`;
    - `policy_on`.

    `excused` is always false: there's no Excuse feature yet.
12. **Not changed:**
    - `student_missing_work` (Needs attention) still uses each view's
      status, so with a policy an assessment shows as missing from Due.
    - `my_grade_history` (finalized practice history) is unchanged.

## Tests

- **DB** (`late-policy.test.mjs`, 9 tests):
  - the rules (per day or hour, the lowest grade, no raise);
  - a draft changes nothing, the count, Undo, Apply and its log, and back
    to off;
  - bad values and other users refused;
  - per-attempt deductions with the highest counted, and what students
    see;
  - overrides and own windows;
  - a timed attempt ended after Due counts as on time, and the lock;
  - the practice formula, through the function and through the views;
  - labs (late, missing, accepted late, waiver).

  The catalog test now counts 163 RPCs and 26 views.
- **Unit:**
  - `lib/test/late-policy.test.ts`: the same rules, the examples and the
    labels;
  - `lib/test/grades.test.ts`: Grades cells with a policy.
- **Browser** (`e2e/28-late-policy.spec.ts`):
  - a draft survives a reload, and Undo changes puts the form back;
  - Apply to N grades;
  - Results shows "Late −10%" and the 50% missing grade;
  - Waive, and taking the points off again;
  - turning the policy off;
  - phone width.

  `e2e/late-policy-reset.mjs` turns the class's policy off after the spec,
  so a failure can't change other specs' grades.
- **Fixture:** `e2e/assessment-fixture.mjs` gained `lockMinutes` (Grade
  locks) and `right` (answer every question right).

# Step 7: attempts, class-wide

Design: `docs/one-page-builder-design.md` §7 and §8.3, on top of 8c.

## Migration

`supabase/migrations/20261225120000_mastery_lab_attempts.sql`. It is
additive and applied to the local database only.

- **New columns.** Their defaults keep today's behavior: one attempt, no
  wait, nothing practice.
  - `assessments` and `assessment_assignments`:
    - `attempts_allowed` (1 to 10, null = unlimited, default 1);
    - `attempt_wait` (`none`, `hour` or `next_day`, default `none`).
  - `assessment_attempts.practice` (default false).
  - `attempt_counts` also accepts `average`. Its check constraints are
    dropped and added again.
  - The trigger that copies `attempt_counts` to a new period now copies
    `attempts_allowed` and `attempt_wait` too.
- **New helpers:**
  - `test_attempts_allowed`;
  - `test_attempts_used` (practice retakes aren't counted);
  - `test_next_attempt_at` (the wait);
  - `test_practice_open`;
  - `test_counted_score` (highest, latest or average, each attempt after
    its own late deduction).
- **Replaced, with the same arguments and columns:**
  - `start_assessment_attempt`;
  - `attempt_state`;
  - `results_released`;
  - `get_assessment_result`;
  - `test_counted_attempt`;
  - the four close and results helpers, which now skip practice retakes;
  - `set_test_attempt_counts`;
  - the course defaults functions;
  - `duplicate_assessment`;
  - the views `test_gradebook_cells` and `my_tests`.
- **New columns at the end of views:**
  - `test_gradebook_cells`: `attempts_allowed`;
  - `my_tests`: `next_attempt_at`, `practice_retake`, `practice`,
    `attempt_wait`.
- **New RPC:** `set_test_attempts(assessment, allowed, wait)`. It sets the
  assessment and every period, and is audited for periods that have
  opened.

## What's on the page

- **Settings tab, new Attempts card:**
  - Attempts allowed: 1, 2, 3 or Unlimited;
  - Wait between attempts (shown when attempts aren't 1): None, 1 hour,
    or Until the next school day;
  - The score that counts: Highest, Latest or Average. This field moved
    here from "Grading and results".

  The status line says "· 3 attempts". Reset to defaults puts attempts
  and the wait back too.
- **Class settings › Assessments defaults:** the same three settings.
- **Student result page:**
  - "Attempt 1 of 2 · Your highest score counts.";
  - a **Start attempt 2 of 2** button, or "You can start attempt 2 of 3
    <time>" during the wait;
  - after the lock, **Retake for practice**, with "Your grade is final. A
    practice retake won't change it."
  - a practice retake's own result shows under the result that counts.
- **Start page:**
  - "Attempt 2 of 2. New questions or a new order." plus which score
    counts;
  - or "Practice retake. It won't change your grade.", with no access
    code box.
- **Home:** "You can take it again", and a "Start attempt 2" link that goes
  straight to the start page.
- **Results:** "still taking" counts students with unlimited attempts.

## Decisions

1. **Attempts allowed** for a student is the period's number. If 8c's
   "Allow another attempt" gave that student more, the larger number
   wins. Unlimited stays unlimited.
2. **Answers after the last attempt.** Answers wait until the student has
   used the **period's** attempts, or until the assessment has closed for
   them. This combines with 8c's rules (closed for everyone, or released
   by hand).
   - An extra attempt the teacher gives one student (8c) doesn't hide
     answers the student has already seen.
   - This keeps the 8c test "Release results shows the answers at once"
     passing.
   - The design says "their last attempt". This is the one place that
     differs.
3. **Attempts are set as a radio group** (1, 2, 3, Unlimited), not the
   switch the design sketches. There are fewer clicks, and the choices are
   the same.
4. **New paper each attempt and answers only after the last attempt** are
   always on, with no setting. The paper is drawn fresh every time already
   (8c), and the design says answers can't be shown earlier while attempts
   are greater than 1.
5. **The wait** counts from when the last attempt was submitted.
   - "Until the next school day" is midnight at the start of the next day
     the class's school calendar marks, in the calendar's time zone,
     looking up to 60 days ahead.
   - With no calendar, or no marked day, it is the next day in the time
     zone of the teacher's calendar, else America/Los_Angeles.
   - During the wait, starting is refused and the reply says until when.
     The result page shows the time instead of the button.
6. **Practice retakes** need:
   - the period's "after the lock" set to practice;
   - the assessment closed for every period;
   - at least one attempt of the student's own.

   They need no access code and aren't capped by the close. They never
   count toward the score or attempts used, and never hold anyone's close,
   results or answers. Their result and answers show at once if the
   assessment shows answers.
7. **Average** is the mean of every submitted attempt that counts, each
   after its own late deduction and override.
   - The points are that mean percent of the latest paper's points.
   - "Late" means any attempt was late.
   - The deduction shown is the mean deduction.
   - "View paper" opens the latest attempt.
8. **The access code** is asked again for every attempt. This was already
   true. The start page now says each attempt asks again.
9. **After submitting, students see their result first.** The design says
   attempt N+1 starts "from their result page", and that now applies to
   8c's teacher-given attempt too. Spec 21 was updated: it clicks "Start
   attempt 2" and sees "Attempt 2 of 2".
10. **Settings that are the same for every period:** attempts and the wait
    are item settings copied to every period, like `attempt_counts`. A
    period can't differ yet.

## Tests

- **DB** (`attempts.test.mjs`, 9 tests):
  - settings, checks and audit;
  - 2 attempts, then none;
  - 8c's extra attempt on top;
  - unlimited;
  - a new paper and the code on every attempt;
  - Average with a late attempt (95 = mean of 100 and 90);
  - course defaults and Duplicate;
  - the one-hour wait;
  - the next school day across a weekend, and the fallback without a
    calendar;
  - answers after the last attempt;
  - a practice retake (no code, not counted, answers shown, doesn't hold
    the close);
  - closed means closed without practice.

  Also updated:
  - the catalog test: 164 RPCs, 32 RLS helpers, 12 view helpers;
  - the gradebook test: the new built-in defaults.
- **Unit** (`lib/test/attempts.test.ts`): choices and labels, the status
  line, old course defaults, "Attempt 2 of 3", what the result offers
  next, and still taking with unlimited attempts.
- **Browser** (`e2e/29-attempts.spec.ts`):
  - the Attempts card saves and is kept after a reload;
  - "Start attempt 2 of 2" asks for the code;
  - the wait message;
  - a practice retake after the lock without a code.
- **Fixture:** `e2e/assessment-fixture.mjs` gained `attempts`.

# Fixes found by the final checks

1. **Autosave said "Saved" too early.** For 800 ms after a typed change,
   the page still said everything was saved, so a quick reload lost the
   change. This predates builder-2. Spec 26 caught it: a lock count of 8
   was never sent. A change waiting to save now shows "Saving…".
   (`app/ui/save-status.tsx`)
2. **Shift all dates (step 5) left the period rows showing the old dates.**
   An edit to that row afterward would have saved the old dates back. A
   row now takes the saved dates when they change, unless it has its own
   change still saving. (`app/ui/assessment-periods.tsx`)
3. **Test fixes.**
   - Spec 21: the student now starts the allowed attempt from her result
     (step 7).
   - Spec 27: its closed period counts students who joined when the seed
     ran (the fixture's `backdateJoins`).
   - Spec 27: its checks after Duplicate look at the visible page only,
     since Next keeps the previous page in the page, hidden.

# After review: "Allow another attempt" warns about seen answers

Asked for in the review (2026-12-12). When a student has already seen the
right answers, "Allow another attempt" asks first: "<name> has already seen
the right answers for this assessment." Clicking OK still allows the
attempt. Cancel leaves everything as it was.

## Migration

`supabase/migrations/20261226120000_mastery_lab_answers_seen.sql`. It is
additive: one new teacher RPC, `test_answers_seen(assignment)`, which
returns the students who have seen the answers. It refuses anyone but the
period's teacher. It is applied locally only. Deploy it after the other
three.

## Decisions

1. **"Seen" means the answers were shown**, not that the page was opened.
   Nothing records page views. A student counts once an attempt of theirs
   has a released result and step 7's answers rule shows the answers. The
   check uses the same rule as the student's result page, and a DB test
   compares the two. A practice retake whose answers showed counts too.
2. **The message is a browser confirm**, like the other confirms in the
   app. The message says "assessment" whatever the kind (quiz or test),
   as the review asked.

## Tests

- **DB:** one test in `attempts.test.mjs` (answers held: nobody; closed:
  the student who sat it; other teachers and students refused). The
  catalog test now counts 165 RPCs.
- **Browser:** one test in `e2e/29-attempts.spec.ts`. Cancel leaves it as
  it was, and OK saves it. The fixture gained `showAnswers`.
- **Spec 21** now accepts the warning for Avery. Period 2's results were
  released by hand with the answers in spec 16, so she has seen them.
