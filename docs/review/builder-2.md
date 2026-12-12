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
  "Late −10" under the grade, with **Waive late deduction** or **Take the
  late points off again**. Missing shows the missing grade.
- **Grades tab** (with a policy): late work shows its reduced grade with
  "Late −10" under it. Missing shows "Missing · 50%", and averages use those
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
  - Results shows "Late −10" and the 50% missing grade;
  - Waive, and taking the points off again;
  - turning the policy off;
  - phone width.

  `e2e/late-policy-reset.mjs` turns the class's policy off after the spec,
  so a failure can't change other specs' grades.
- **Fixture:** `e2e/assessment-fixture.mjs` gained `lockMinutes` (Grade
  locks) and `right` (answer every question right).
