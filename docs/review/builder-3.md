# builder-3: one-page builder steps 9, 8 and 10

Branch `builder-3`, from `fixes-1` (main at 1d4b45d + the dropper fix + the
roadmap update). Not pushed, not deployed. Design:
`docs/one-page-builder-design.md` §10, §11, §12, §16. Every migration here is
applied to the local database only (as a file, with the scratchpad
`apply-sql.mjs`; no reset).

Decisions follow the design's recommendations. Where the design is silent,
the choice made is written under "Decisions" in each step, so you can
change it.

## Migrations

| Step | File | Applied locally |
|---|---|---|
| 9 | `supabase/migrations/20261227120000_mastery_lab_practice_page.sql` | yes |
| 8 | none (the calculator setting was already stored) | n/a |
| 10 | `supabase/migrations/20261228120000_mastery_lab_print_sets.sql` | yes |

# Step 9: the practice page

Status: built. Migration `supabase/migrations/20261227120000_mastery_lab_practice_page.sql`.

## Migration

- **Additive.** New columns default to today's behavior, and replaced
  functions and views keep their arguments and columns. New columns go only
  at the end.
- **On the practice** (`reviews`): `instructions_html`, `calculator`
  (off / basic / scientific) and `reference_sheet_ids`. The sheets are
  copied to every period, where students' practice already reads them.
- **On each period** (`assignments`): `grade_locks_at` (null: never) and
  `after_lock` ('practice', the default, or 'closed'). Checks: the lock is
  on or after Due, and after it opens.
- **Course defaults for practice:** `calculator` and `after_lock` join the
  category and sheets. A new draft practice takes the calculator and sheets
  (trigger `activities_practice_defaults`). "Apply to those drafts too"
  now updates them as well (`apply_course_defaults_to_drafts`).
- **The lock in grading:**
  - `private.practice_lock_at(assignment, student)` is the later of the
    period's Grade locks and the student's own Due. A student given more
    time keeps it.
  - `private.practice_policy_grade` cuts the work at the lock.
  - `gradebook_cells` and `my_assignments` use the score at the lock.
  - `gradebook_cells` gains `locked`. `my_assignments` gains
    `grade_locks_at` (the student's own), `after_lock` and `grade_locked`.
  - Skill levels still move after the lock; only the grade stops.
- **"It closes":** after a student's lock, a trigger on `practice_attempts`
  and `question_responses` refuses new sessions and answers ("this practice
  has closed").
- **RPCs:**
  - `save_practice_settings(review, jsonb)`: name, instructions, calculator
    and sheets; the sheets are copied to every period.
  - `save_practice_lock(assignment, locks_at, after_lock)`.
  - `duplicate_review` copies the new settings.
- **Order on hosted:** after `20261226120000`. The live app doesn't call
  anything new, so the database can go first.
- **DB tests:** `supabase/tests/practice-page.test.mjs` (4 tests). The
  catalog test now expects 167 RPCs and 14 view helpers.

## What's on the page

- **One page, three tabs:** Skills · Settings · Periods & dates. Once it's
  assigned, Periods & progress comes first. The frame (sticky header, the
  name typed in place, the save pill, tab status lines, Next / Back) is
  now shared with the assessment page (`app/ui/builder-shell.tsx`).
- **Skills:**
  - The list saves on its own: add, remove (with Undo) and move up or down.
  - A skill with fewer than 10 active questions is flagged in amber ("6 of
    10 questions needed") with "+ Add 4 questions".
  - The Add skills panel has a search box and a unit filter; this unit's
    skills are listed first.
- **Settings:**
  - The course-defaults bar, with Reset to defaults.
  - Instructions (rich text, replacing the old description).
  - Grading: the category and the plain rule.
  - Tools for students: calculator and reference sheets.
  - How practice works (nothing to set).
- **Periods & dates:**
  - The blockers bar, with Go to Skills.
  - Assign to: chips, and Same dates for every period.
  - Quick fill: Due next class, Due in 2 classes, Due on… (the month
    calendar).
  - The dates table: Opens, Due (required only when graded) and Grade
    locks.
  - After the grade locks: "Students can keep practicing (grade stays the
    same)" (the default) or "It closes".
  - Assign to N periods.
- **After assigning:**
  - **Periods & progress:** due status (with the lock), a Proficient /
    Developing / Not started bar, and Progress.
  - Grade locks is edited in place on graded periods.
  - **Below it:** the existing per-period editor (Opens, Due, extend the
    deadline, sheets, close or remove, apply to all).
- **Students:**
  - The practice's instructions on their assignment page.
  - Once their grade locks: "Your grade is locked at 85% (Dec 18). You can
    keep practicing; it won't change your grade."
  - With "It closes": "This practice has closed." in place of the Practice
    button.
- **Old pages:**
  - "New practice" makes a draft named "Untitled practice" and opens it,
    with the name selected.
  - `/practice/[id]/edit` opens the Settings tab.

## Decisions

1. **When the lock applies:** at the later of the period's Grade locks and
   the student's own Due, so a student given more time is never locked out
   early.
2. **The lock only changes grades when the class has a late policy.**
   Without one, work after Due already doesn't count (today's rule), so
   there is nothing to lock. "It closes" applies either way.
3. **Not audited:** saving practice settings and the lock.
   `assignment_deadline_changes` needs old and new Due and a reason, and
   assessment settings aren't audited either.
4. **The new helpers run as the caller** (security invoker), like the other
   view helpers. The lock helper works out the student's own Due itself
   instead of calling `effective_due_at`, which the app can't execute.
5. **Instructions replace the description.** Saving instructions clears the
   old plain description, so clearing the instructions doesn't bring it
   back. Until then the description is shown as the instructions.
6. **Built-in calculator default: Off**, the same as assessments. The
   design's defaults table says Scientific; change the built-in if you
   prefer that.
7. **Graded or not comes from the category.** A practice counts in Grades
   unless it's in "Not graded" (with categories set up). Without categories
   it counts.
   - Due is required only when graded.
   - Changing the category later doesn't change periods already assigned;
     the Settings tab says so.
8. **Quick fill means "due at the start of class".** "Due next class" is
   the first class after today, not today's class. It stores the rule
   (`start_of_class`, `due_day`) through `set_item_due_day`, so calendar
   changes can move it.
9. **Every period gets the same skills** (§17.2):
   - a skill added is added to every period that has the practice;
   - a skill removed is removed where nobody has practiced it yet, and the
     message names the periods that keep it;
   - a new order changes the practice's order; periods keep theirs.
10. **Once assigned, only ready skills can be added** (the existing publish
    rule). The Add button says why.
11. **No Publish step.** Assign publishes a draft first, and the page no
    longer offers Unpublish.
12. **No per-period settings popover when assigning practice.** Every
    period gets the practice's tools. One period can still differ through
    the per-period editor after assigning.
13. **Dates of assigned periods:**
    - Grade locks is edited in place on the progress row.
    - Opens, Due and extensions stay in the existing per-period editor
      below it, with its rules (a graded deadline only moves later, with a
      reason).
    - This keeps §5.3's checks without rebuilding them.
14. **The header's primary slot after assigning:** Progress when exactly
    one period is live; otherwise nothing. The table comes first anyway.
15. **More ▾:** Duplicate and Archive, for drafts too. Practice has no
    delete.
16. **"New practice" makes the draft from the browser** (on the
    `/practice/new` page, once). A link prefetch or a server render never
    makes one, and Back doesn't make another (the redirect replaces the
    page in history).
17. **Left out, as the design says:** "Message students who haven't
    started" (roadmap item 6).

# Step 8: the student calculator and tool windows

No migration: the calculator setting was already stored (reviews from step 9,
tests and assessment periods from the assessment page), and window layouts
live in the student's browser.

## What's built

- `lib/calculator.ts`: the calculator's parser and evaluator (no `eval`),
  the result format (10 significant figures, E notation below 1E-6 and from
  1E10), the keys, and the history (last 10). Tests:
  `lib/test/calculator.test.ts`.
- `lib/student-tools.ts`: the window layout rules (side by side under
  1280 px, floating from 1280 px, first positions, keeping the title bar on
  screen, Alt+arrow moves, reading a stored layout safely). Tests:
  `lib/test/student-tools.test.ts`.
- `app/ui/student-tools/`: `StudentTools` (the Calculator and Reference
  buttons, the windows, Side by side / Floating, Reset layout),
  `Calculator`, and `SheetViewer` (the sheet zoom and pan, moved out of the
  old reference panel, which is gone).
- Used in practice (`attempt-runner`), the test sitting and its preview
  (`test-sitting`), and Preview as student for practice
  (`review-preview-runner`).

## Decisions

1. **No "Copy to answer".** Every question is multiple choice for now
   (question bank roadmap), so there's no answer box to copy into. It comes
   with typed-answer questions.
2. **Basic keys:** the digits, + − × ÷, %, √, AC, ⌫ and = (the design's
   list). **Scientific keys** are laid out five to a row; 2nd swaps sin, cos,
   tan for their inverses and log, ln for 10ˣ, eˣ, and turns itself off
   after one key, as on a handheld calculator.
3. **(−) types a minus sign** at the cursor (the parser reads a leading or
   inner minus as negative), rather than flipping the sign of the whole line.
4. **Esc in the calculator line clears it;** with the line already empty,
   Esc closes the window (outside full screen; in full screen, Esc leaves
   full screen and the window stays, so the practice grace applies).
5. **Several sheets:** with more than one sheet allowed, Reference opens a
   menu of sheets (with a tick on the open ones); each opens its own window.
   With one sheet, Reference opens it directly.
6. **Side by side and floating:** "Floating windows" / "Side by side" and
   "Reset layout" show in the header only while a window is open, so the
   header stays as it was for students who never use the tools. On phones
   (under 640 px) the windows always dock and cover the full width, and the
   switch is hidden.
7. **Side by side moves the question over** by however much of it the dock
   would cover (a right padding on the practice or test area), so the
   question and the tool are both readable.
8. **What's remembered** (sessionStorage, per student per item, for the
   rest of the sitting, reloads included): each window's position and size,
   and the side-by-side choice. Not remembered: which windows were open,
   the zoom, the calculator's line and history. Reopening is one click,
   and showing the windows only after the student asks keeps the page the
   same on the server and in the browser.
9. **Zoom:** a resized window fits its sheet again. Ctrl/⌘ + and − zoom the
   sheet used last, wherever the focus is (so the page itself never zooms,
   as before).
10. **Test events:** "reference_opened" and "reference_closed" now mean "the
    first tool window opened" and "the last one closed", calculator
    included, so a full-screen exit with the calculator open is excused the
    same way. The teacher's log reads "Opened a reference sheet or the
    calculator". No migration: the event names are unchanged.
11. **The calculator in practice comes from the practice's setting**
    (`reviews.calculator`, set on the practice page), the same for every
    period. Assessments use the period's setting, which can differ per
    period (§9).
12. **Course defaults:** Class settings › Defaults gains **Calculator** on
    the Assessments and Practice tabs, and **After the grade locks** on the
    Practice tab (the database already took them; only the form was
    missing).
13. **Practice settings no longer reload under the teacher** after each
    save (step 9 fix found in testing): the Settings tab used to be
    remounted whenever a save changed the page, which dropped the save
    status and could interrupt typing. Reset to defaults now resets the
    fields itself.
14. **Windows open below the tool buttons**, wherever the header ends
    (it wraps to two rows in the teacher's preview), so they never cover
    Calculator, Reference or Submit. They can still be dragged anywhere.
    Each further sheet opens 32 px further in, but only as far as its
    whole window (with the zoom buttons) still fits on screen.
15. **The sheet menu opens above the windows**, and a window's place in
    the page never changes while it's open (only its stacking does), so
    Close works on the first click even on a window underneath (both
    found by the browser tests).

# Step 10: printing assessments

## Migration

`supabase/migrations/20261228120000_mastery_lab_print_sets.sql`:

- **`print_sets`** (assessment, teacher, mode `same`/`versions`, count,
  options) and **`print_versions`** (set, number, seed, paper: each
  question, its choices in print order and its points). Teachers read their
  own; nobody writes them except through the RPC; both are append-only.
- **`create_print_set(assessment, mode, count, options)`**: checks the
  teacher owns the assessment, it has questions and the count is 1 to 200,
  cleans the options, then draws each version (`private.print_paper`) and
  marks the printed questions as issued.
- **`assessment_attempts.paper`, `paper_version`** and
  **`record_paper_score(period, student, percent, version)`**: a typed
  paper score.
- Tests: `supabase/tests/print-sets.test.mjs` (4). Catalog: 2 more RPCs,
  2 more tables.

## What's built

- **Print…** in the assessment's header opens the dialog
  (`app/ui/print-dialog.tsx`): student copies (same version for everyone, one
  copy, or a different version on every copy × versions), the answer key choice, the
  summary grid, what goes on each copy, a preview of page 1, and the sets
  printed before (each can be printed again).
- **Make PDFs** saves the set, then offers two pages: **Student copies** and
  **Answer keys** (`/print/tests/<assessment>/<set>?part=copies|keys`). Each
  is a print-ready page; "Print or save as PDF" opens the browser's print
  dialog.
- **Paper score** in a student's Manage menu on the period's results.
- Pure rules in `lib/print.ts` (tests: `lib/test/print.test.ts`); reads in
  `lib/print-data.ts`; actions in `lib/print-actions.ts`.

## Decisions

1. **PDFs are made by the browser** (print → Save as PDF), from two
   print-ready pages, not a PDF library on the server. The design leaves
   the choice to the tech plan; the browser prints the same fonts,
   subscripts and superscripts the student sees, with nothing new to
   install. Two separate pages keep keys out of the student stack.
2. **"Same version for everyone" keeps your order** (questions and
   choices as on the Questions tab); random blocks are drawn once for the
   whole stack. **"A different version on every copy" always shuffles**
   questions and choices (choices only where the question allows it, as
   online) and draws random blocks again for each version.
3. **One version per copy:** "how many versions" is also how many copies
   print (copy 7 is version 7). For 30 students, ask for 30 versions.
4. **What's saved:** each version's seed and its full paper (question
   order, choice order, points), so reprinting gives the same copies and
   keys even after the question bank changes order. Prompts and choices
   are read fresh when printing; a question can't be edited once printed
   (next point), so they match.
5. **Printed questions count as issued**, like questions on an online
   paper: they can't be edited any more (the bank's revision rule), only
   replaced with a new version.
6. **Printing is allowed any time**, drafts included. Sets can't be
   deleted; the dialog lists the latest 20.
7. **"Version 7" on every page:** at the top of every page of a copy (a
   repeating table header) and on each reference sheet page.
8. **Keys:** "Same version" always has one key. With versions, "One key
   per version" (default) or "One key (version 1)". The summary grid (off
   by default) is a version × question table of answer letters, on its own
   page after the keys.
9. **On each copy, all on by default:** name/period/date lines,
   instructions (offered only if there are any), points per question (and
   the total), space to show work, and the reference sheets at the end
   (offered only if the assessment has any), each on its own page.
10. **Paper scores** are a submitted attempt with no online paper, scored
    at the typed percent of the assessment's points, plus a score override
    noted "Paper, version 7" (or "Paper"), so Results shows where it came
    from. It counts as one of the student's attempts (attempts allowed,
    Highest/Latest/Average as usual) and isn't accepted while they're
    sitting it online. It doesn't record answers per question, so it
    doesn't change skill levels.
11. **Not built:** scanning (out of scope in the design) and per-question
    paper marking.

# Checks (at b5ac790)

- **Typecheck, lint, build:** pass.
- **Unit:** 333/333.
- **DB:** 306/306, all migrations from empty. The two gradebook tests
  that expected practice defaults without `calculator` and `after_lock`
  now expect them (step 9 added both).
- **Browser:**
  - Full Chromium run: 232 passed, 1 failed, 1 didn't run (spec 31's
    Assign test and the one after it). Cause: another spec had added a
    period with no class meetings to the class, so quick fill couldn't
    date it, plus a test bug (`.all()` doesn't wait). Fixed in b5ac790;
    specs 23 and 31 together then passed 20/20.
  - Full WebKit run: 9 passed, 1 failed (spec 20, "Could not load your
    classes": the local DB statement timeout under load, see the builder-2
    report), 4 didn't run. Rerun: 14/14.
  - Spec 20 (tool windows, both browsers) after the last window fix: 17
    and 11 passed.

# After review questions (Dec 12)

Both migrations were changed in place (local only, never on hosted) and the
changed parts re-applied to the local database. Typecheck and lint pass,
unit 337/337, DB 311/311, spec 32 passes (Chromium).

1. **Printing with a draft question** used to fail: printing marked every
   printed question issued, and `questions_draft_never_issued` refuses that
   for a draft. Now a draft question prints as it is and **stays a draft**
   (not issued, so still editable); every other printed question is issued
   as before. The Print dialog says so when there are drafts ("printing
   this set again shows the edit"). DB test: "a draft question still
   prints…".
2. **Paper scores past "attempts allowed"** are kept (as before) and count
   like any attempt under Highest, Latest or Average. A paper score uses
   one of the attempts: with all used, opening the assessment online shows
   the last attempt and starts nothing new. Results now says which score
   counts:
   - each student row with more than one attempt: "Attempt 1 (on paper,
     version 2) counts (the highest)", or "The average of 3 attempts counts
     (1 on paper)";
   - the attempt page: "Scored on paper, version 2: 80%", a note that the
     answers aren't online, and in Attempts each one labeled "(on paper)",
     with **Counts** on the one that counts, or **In the average** on every
     one that's averaged.

   Code: `lib/attempt-counting.ts` (unit tests). DB test: "paper scores
   past attempts allowed…". Spec 32 adds a second paper score.
3. **Due later than Grade locks** was refused by `assignments_lock_after_due`,
   and the teacher saw "Something went wrong. Please try again." Now: "Due
   can't be after Grade locks. On the practice's Periods & progress, move
   Grade locks later (or clear it), then change Due." The opening-time check
   has its own message. Unit test in `period-errors.test.ts`. DB test: the
   refusal names the check, and Due can follow once the lock moves.
4. **"It closes", as the student:** the earlier test checked only that no
   new round starts. A new test runs as three students: an answer to a
   question already on screen at the lock is refused, and a student with
   their own later Due keeps practicing. It found a gap: a round left open
   at the lock resumed and could still deal a new question (the answer was
   then refused). A trigger on `attempt_items` now refuses new questions
   too. The student sees "This practice has closed: its grade lock has
   passed."
5. **Reference sheet ids:** one check, `private.valid_sheet_ids` (an array
   of at most 20 strings, each a lowercase letter then up to 39 lowercase
   letters, digits or hyphens), used by course defaults and
   `save_practice_settings`. That's the rule the assessment settings
   already used. Practice used to allow 10 sheets and ids starting with a
   digit or hyphen; it now allows 20 (`reviews_reference_sheets_count`
   too), like assessments. DB test: both places accept and refuse the same
   lists.

# Calculator: TI-84 style after = (Dec 12)

- Right after = shows a result, an operator (+ − × ÷ ^ %, x², xʸ, or typed
  `+ - * / ^`) starts a new line "Ans" plus that operator, e.g. "Ans×".
- A digit, ".", a function (sin, log, √, 10ˣ…), a parenthesis, π, Ans or
  EE starts a fresh line. EE starts fresh rather than "AnsE", because the
  calculator reads "AnsE2" as Ans × e × 2.
- (−) is a number's sign, so after = it starts a fresh line "−", never
  "Ans−".
- Clicking into the line, an arrow key, Home/End, Backspace or Delete keeps
  the old line for editing. Clicking a history entry does too.
- The old line and its result go into the history when = is pressed, as
  before. When the new line starts, the result under it clears.
- Also fixed: clicking =, AC or 2nd left focus on that button, so typing
  afterwards went nowhere. Now, like every other key, they leave the
  cursor in the line.
- Code: `lineAfterResult`/`continuesFromAnswer` in `lib/calculator.ts`
  (unit test); spec 20 checks it in both browsers.

# Printing: "Same version" prints one copy (Dec 12)

- "Same version for everyone" no longer asks how many copies. It prints
  one copy and one key, and the hint under it says "Choose how many copies
  in your printer's dialog." It's saved as count 1: the dialog sends 1,
  the server action sends 1, and `create_print_set` stores 1 for "same"
  whatever it's given (migration changed in place, re-applied locally).
- "A different version on every copy" keeps its box, now labeled
  **Versions**. Typing in it picks that option, as before.
- Sets saved earlier with a bigger count still print one copy
  (`copyVersions` ignores the count for "same").
- Tests: unit (`print.test.ts`), DB (count stored as 1), spec 32 (no
  count box, the hint, a "same" set printing one copy and one key).

# Deploy readiness (Dec 12)

## Migrations on builder-3 that aren't on main

Exactly two, both new files (no earlier migration changed), to push in
this order after `20261226120000`:

1. `supabase/migrations/20261227120000_mastery_lab_practice_page.sql`
2. `supabase/migrations/20261228120000_mastery_lab_print_sets.sql`

## The database can go first

Checked against the code on `main`, which is what's live:

- **No existing rows are rewritten.** Every `update` in both migrations
  is inside a function that only the new code calls.
- **New columns default to today's behavior:**
  - Grade locks is empty and After the lock is "practice", so the grade
    lock never applies;
  - the practice calculator is "off", with no instructions or sheets;
  - attempts aren't paper attempts.
- **Replaced views keep their columns.** `gradebook_cells` and
  `my_assignments` only gain columns at the end, and with no lock they
  give the same numbers. The builder-2 gradebook and late-policy DB tests
  pass unchanged.
- **The practice course defaults gain two keys** (`calculator`,
  `after_lock`). Main reads them loosely and saves only the keys it
  changes, so the live Class settings work as before.
- **New triggers do nothing in the live app:**
  - the "It closes" triggers act only when After the lock is "closed",
    which only the new code can set;
  - the practice-defaults trigger sets columns the live app doesn't read.
- **Printing only adds:** new tables (RLS on, read-only to teachers) and
  two new RPCs.

## Spot check after the database push (read-only)

```sql
select
  (select count(*) from supabase_migrations.schema_migrations where version in ('20261227120000', '20261228120000')) as migrations_recorded,
  (select count(*) from public.assignments where grade_locks_at is not null or after_lock <> 'practice') as periods_with_a_lock,
  (select count(*) from public.reviews where calculator <> 'off' or instructions_html is not null or cardinality(reference_sheet_ids) > 0) as practice_with_new_settings,
  (select count(*) from public.assessment_attempts where paper) as paper_attempts,
  (select count(*) from public.print_sets) as print_sets,
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.print_sets'::regclass, 'public.print_versions'::regclass)) as print_rls_on,
  (select count(*) from pg_trigger where tgname in ('practice_attempts_closed_after_lock', 'question_responses_closed_after_lock', 'attempt_items_closed_after_lock', 'activities_practice_defaults')) as new_triggers,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('save_practice_settings', 'save_practice_lock', 'create_print_set', 'record_paper_score')) as new_rpcs,
  has_function_privilege('anon', 'public.create_print_set(uuid,text,integer,jsonb)', 'execute') as anon_can_print,
  has_function_privilege('anon', 'public.record_paper_score(uuid,uuid,numeric,integer)', 'execute') as anon_can_score,
  (select p.prosrc like '%''after_lock'', ''practice''%' and p.prosrc like '%''calculator'', ''off''%' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname = 'builtin_course_defaults') as practice_defaults_updated;
```

Expected on hosted, right after the push and before the code deploys:

- `migrations_recorded` 2;
- `periods_with_a_lock`, `practice_with_new_settings`, `paper_attempts`
  and `print_sets` all 0;
- `print_rls_on` true;
- `new_triggers` 4 and `new_rpcs` 4;
- `anon_can_print` and `anon_can_score` both false;
- `practice_defaults_updated` true. This reads the function's source,
  because the hosted query role can't call `private` functions.

The query ran on the local database (the counts there reflect test data,
and local migrations aren't recorded because they were applied as files).

## Checks (at the merge of main, 3c7255a, plus the test fixes below)

- **Typecheck, lint, build:** pass.
- **Unit:** 338/338. **DB (full suite):** 311/311.
- **Browser, full run:** Chromium 225 passed, 4 failed, 6 didn't run
  (that run also covers the WebKit `.both` specs); WebKit 10 passed,
  1 failed, 3 didn't run. The failures:
  - spec 20, both WebKit runs: a race in the new calculator check. Keys
    hand focus back to the line on the next frame, and the test typed
    before that. The test now waits for focus (no person types that
    fast);
  - spec 25 (rich text): the first typed letter was lost, the same kind
    of race. The test now waits for focus;
  - spec 13 (lab results) and spec 31 test 5: the pages didn't load in
    time. Rerun as they were.
- **Reruns:** specs 13, 20, 23, 25 and 31 in Chromium: 39 passed. Spec 31
  test 4 failed this time: the server logged "Could not load this review's
  classes", the local database's statement timeout under load (see the
  builder-2 report). Rerun once: specs 23 and 31, 20/20. Full WebKit
  rerun: 14/14.

## Deployed (Dec 12)

- **Dry run:** `npx supabase db push --remote --dry-run` listed exactly
  the two migrations.
- **Database pushed first** (`db push --remote --yes`, confirmed by you):
  both migrations applied.
- **Spot check on hosted** (`supabase db query --remote --read-only`), as
  expected:
  - `migrations_recorded` 2;
  - `periods_with_a_lock`, `practice_with_new_settings`, `paper_attempts`
    and `print_sets` all 0;
  - `print_rls_on` true;
  - `new_triggers` 4 and `new_rpcs` 4;
  - `anon_can_print` and `anon_can_score` both false;
  - `practice_defaults_updated` true.
- **Then the code:** `main` fast-forwarded to `builder-3` and pushed.

## Hand test (after the code is live)

1. **Practice page:** open a practice. The tabs read Skills · Settings ·
   Periods & dates, the header shows "Saved" after each change, and
   nothing on the page says "assignment".
2. **Quick fill:** in Periods & dates, "Due next class" picks a day that
   matches your calendar, with the time of that class.
3. **Grade lock:** set Grade locks, then try to move Due past it. You
   should see the plain message saying to move Grade locks first.
4. **Calculator (as a student, or Preview as student):** open the
   calculator. It opens below the tool buttons. Type `2+3`, press Enter,
   then press ×: the line reads "Ans×". Press 7 after = and it starts
   afresh.
5. **Windows:** open two reference sheets and the calculator; drag and
   resize them. Below 1280 px wide they sit side by side; "Reset layout"
   puts them back.
6. **Print:** on an assessment, choose Print…. "Same version for everyone"
   has no count, only the hint. Make PDFs, and check that the student copy
   and key look right on paper (or in Save as PDF).
7. **Versions:** print 3 versions. Each page shows "Version N", and each
   key matches its version.
8. **Paper score:** type a paper score for one student. On Results, their
   row says which attempt counts, and their attempt page says "Scored on
   paper".
