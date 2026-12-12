# One-page builder, steps 1 and 2: review notes

Branch `builder`, from `school-calendar`. Not pushed, not deployed. Design:
`docs/one-page-builder-design.md` §16, steps 1 and 2.

## What to look at locally

1. A class → the new **Settings** tab → Gradebook & defaults.
   - With a class that has no categories, the empty state offers the
     starting set or "+ Add category".
   - Watch the "✓ Saved automatically" pill and the "✓ Saved" next to each
     field as you edit.
2. The one-time tip "There's no Save button…" shows once per teacher.
   "Show the tutorials again" in Profile brings it back.
3. The rich-text editor has no real screen until step 3. To try it, run
   the app with `STEMWISE_DEV_PAGES=1` and open `/dev/rich-text` as a
   teacher.

## Migrations and their path

- **Step 1: no migration.** The one-time tip reuses `user_tutorials` (key
  `autosave_tip`).
- **Step 2:** `supabase/migrations/20261221120000_mastery_lab_gradebook.sql`.
  - **Additive.** It adds two tables (`gradebook_categories`,
    `course_defaults`) and two columns, `courses.weighted_categories`
    (default true) and `activities.category_id` (null = Not graded).
  - **Two triggers on `activities` inserts** copy the course defaults into
    new items.
  - **No existing function, policy or view changes.**
  - Applied locally with the scratchpad `apply-sql.mjs` (no reset).
- **Order on hosted, after `school-calendar`'s 20261220120000:**
  1. dry run;
  2. `db push --remote`, before the code;
  3. spot-check: 2 new tables, and both new columns present;
  4. ff `main`, then push.

  The old code never reads the new tables. The triggers only fill the new
  column and a draft test's time limit, shuffles and "which attempt counts"
  from the defaults. With no defaults saved, those are today's values
  (30 minutes, shuffled, highest), so nothing changes for existing classes.
- **Rollback:** revert the code. The tables and triggers can stay: a class
  with no saved defaults behaves exactly as before.

## Decisions

Wherever the design gave an answer, I followed it. Everything I had to
decide is listed here.

### Step 1: shared pieces

1. **Our own sanitizer, no new dependency.**
   - `lib/rich-text.ts` is an allowlist: p, br, strong, em, u, sub, sup,
     ul, ol, li, a, img.
     - Links: http, https or mailto, opened in a new tab with
       `rel="noopener noreferrer"`.
     - Images: https only, with alt text.
   - It runs without a DOM, so the server (saving) and the browser (the
     editor) use the same code.
   - Rich text is sanitized when saved and again whenever it's shown.
   - Text pasted from Google Docs keeps bold, italic, underline, sub and
     sup even when they come as styles.
   - Saved text is capped at 20,000 characters.
2. **The editor uses the browser's own editing commands**
   (`contentEditable` and `execCommand`), with no editor library.
   - `execCommand` is deprecated but works in every current browser.
   - If that ever changes, only the editor needs replacing: the stored
     format (sanitized HTML) stays the same.
   - Chromium wouldn't turn subscript or superscript off at the caret, so
     the editor moves the caret past the `<sub>` itself.
3. **Images are added by address** (https) for now. Uploading needs
   storage, which comes with Resources.
4. **Autosave.**
   - Typing saves after a 0.8-second pause. Switches, menus and leaving a
     box save at once.
   - A failed save retries with the latest value after 2, 5 and 10
     seconds, then every 20.
   - A save the server refuses with a check (for example, two categories
     with the same name) doesn't retry. The pill says "Not saved: see the
     message below", and the field says what to fix. This "failed" state
     isn't in the design, which only has "retrying".
   - The header pill is the only live region screen readers hear.
5. **Toasts:** one at a time. Each stays 5 seconds, or 10 with Undo, and
   hovering or focusing one keeps it open.
6. **A test-only page.** Nothing real uses the editor until step 3, so the
   browser tests use `/dev/rich-text`.
   - The page exists only when `STEMWISE_DEV_PAGES=1`; the test server sets
     it.
   - It's never available in production. Its save action stores nothing.
   - It can be removed once step 3 uses the editor.

### Step 2: Class settings

7. **A new Settings tab on the class.** There was no class settings page
   yet, so I added one.
   - It holds Gradebook & defaults, plus links to Manage periods and the
     School calendar.
   - Renaming a class stays in the My Classes menu for now (the design's
     "General" section).
8. **Categories.**
   - **A new class starts with none** (§17.5). The empty state asks the
     teacher to set them up and offers the old starting set (Tests 40,
     Quizzes 25, Labs 20, Practice 15) as one button.
   - **"Weight the categories" is on by default.**
   - **The total doesn't have to be 100 to save.** The list saves as the
     teacher types, and the page shows "Total 95%: 5% to go" or "… too
     much".
   - **Limits:**
     - at most 20 categories;
     - names up to 60 characters, unique regardless of case;
     - "Not graded" is reserved;
     - weights 0 to 100, with two decimal places.
9. **Reordering uses ↑ / ↓ buttons, not drag handles.** §9.1 says drag
   with arrow keys. Buttons are the keyboard way the UX principles ask for;
   drag can be added later.
10. **Removing a category.**
    - If it's empty, it goes at once with Undo. Undo adds it back with a
      new id.
    - If it has items, the page asks where they go: another category or
      Not graded. That removal has no Undo.
    - Course defaults that pointed at it follow the same move.
11. **An item's category is stored on `activities`.** One column covers
    assessments, practice and labs, instead of the two columns sketched in
    §15.
12. **Categories don't change grades yet.**
    - The per-period "Graded / Not graded" choice still decides what
      counts.
    - The builder pages (steps 3, 4 and 9) replace that choice. Then
      "graded" will mean "has a category".
    - There's no category picker on today's item pages, because those pages
      are being replaced. A new item gets its category from the course
      defaults. Changing it by hand comes with step 3's Settings tab
      (`set_item_category` is ready).
13. **Course defaults only include settings that exist today.**
    - The calculator, access code, attempts allowed and "after the grade
      locks" join when their steps are built.
    - The built-in values follow the design: scores "Right after they
      submit" (§0 decision 9), the Periodic table for assessments, a
      30-minute time limit, shuffled, Highest, and Score for labs.
14. **Where the defaults apply today.**
    - New items get their category, plus a new assessment's time limit,
      shuffles and which attempt counts, from a database trigger.
    - Today's assign forms start from the per-period defaults: show
      scores, show answers, reference sheets and lab grading.
15. **"Apply these defaults to them too…"** is offered when a kind has
    drafts (items no period has yet). It asks first, then updates their
    category and, for assessments, the time limit, shuffles and which
    attempt counts.
16. **The class header's tabs scroll sideways on a phone.** Five tabs no
    longer fit at 390 px.

## Tests

- **Unit:** `lib/test/rich-text.test.ts`, 6 tests:
  - allowed tags;
  - loose text;
  - 15 attack strings;
  - links and images;
  - Google Docs paste;
  - plain text both ways.
- **DB:** `supabase/tests/gradebook.test.mjs`, 8 tests:
  - a new class's starting state;
  - saving the whole list;
  - the checks;
  - other teachers are refused;
  - defaults are checked, merged and copied to new items;
  - removing a category with moves;
  - an item's category;
  - Apply to drafts.

  `catalog.test.mjs` was updated: 68 tables, 146 RPCs.
- **Browser:**
  - `e2e/24-class-settings.spec.ts`, 6 tests: the starting set and the
    tip; weights, names and order; remove and Undo; course defaults with
    keyboard tabs; a new item copying the defaults and removing a category
    with items; phone width (screenshot 38).
  - `e2e/25-rich-text.spec.ts`, 3 tests: typing, bold, lists, subscript
    and links; pasting HTML with scripts and handlers; a failed save
    retrying, and a toast's Undo.

## Results (all checks, at dcad3d5)

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 264/264 |
| DB | 255/255 |
| Browser (Chromium + WebKit) | 189 passed |

---

# Steps 3 and 4: the assessment page and Periods & dates

Same branch, `builder`. Before this work I merged `main` into it (73d52e3):
main's school calendar files win (weekday times, calendar links). The only
conflict was `supabase/tests/catalog.test.mjs`. Design:
`docs/one-page-builder-design.md` §3–§5, §16 steps 3 and 4.

## What to look at locally

1. A class → Units → **+ Add to unit → New assessment here**. It makes a
   draft named "Untitled quiz" and opens it with the name selected: type to
   rename. There's no New page and no Publish button.
2. The tabs: **Questions · Settings · Periods & dates**, each with its
   status line. `?tab=` keeps the open tab; arrow keys, Home and End move
   between tabs.
3. **Settings:** instructions (the rich-text editor), Require an access
   code, Show one question at a time (with "Students can go back"), the
   calculator, reference sheets, the gradebook category, Show scores
   (default "Right after they submit"), Also show answers, and which
   attempt counts.
4. **Periods & dates:**
   - with your school calendar linked: In class next meeting, In class on…
     (a month calendar), and Take-home, due next class;
   - without one: type the dates, with a link to set the calendar up.

   Then per-period rows, +1 day, per-period Settings, the blockers, and
   **Assign to N periods**.
5. **As a student:** the access code before Start, the instructions as
   written, and one question at a time with Previous/Next and a question map.

## Migration and its path

`supabase/migrations/20261222120000_mastery_lab_assessment_page.sql`.
Applied locally with the scratchpad `apply-sql.mjs`; the database was not
reset.

- **New columns.**
  - `assessments`: `instructions_html`, `one_at_a_time`, `allow_back`,
    `calculator`, `reference_sheet_ids`, `results_release`, `show_answers`.
    The last three are the item's settings that each period copies.
  - `assessment_assignments`: `due_at`, `grade_locks_at`, `after_lock`,
    `calculator`.
  - `assessment_attempts`: `furthest_position`.
- **Backfill.**
  - `instructions_html` comes from the old plain `instructions`, one
    escaped `<p>` per line.
  - The item's sheets, results and answers come from its first period.
  - `due_at` comes from `closes_at`.
  - `calculator` is 'off'.
- **New table:** `assessment_access_codes`, readable by the teacher only.
- **New RPCs:**
  - `new_assessment`, `save_assessment_settings`;
  - `set_assessment_access_code`, `copy_settings_to_periods`;
  - `assign_assessment`, `save_assessment_period`;
  - `assessment_reached`, `assessment_needs_code`.
- **Replaced functions:**
  - `start_assessment_attempt` gains an optional access code. The old
    one-argument call still works.
  - `private.attempt_state` returns the new fields.
  - `private.calendar_moves`, `private.move_item` and `set_item_due_day`
    move Due, keeping the grade lock's gap.
  - Course defaults gain `calculator`, `one_at_a_time` and `allow_back`.
  - The answers-frozen trigger refuses earlier questions when going back
    is off.
- **New triggers.**
  - `assessment_assignments_due` keeps `due_at` in step when older code
    writes only `closes_at`.
  - `activities_test_graded` updates `graded` on periods nobody has
    started when the category changes.
- **Additive for the old code.** The old RPCs (`publish_test`,
  `assign_test`, `update_test`, `update_test_period`) stay and still work.
  The trigger fills Due from them.
- **Order on hosted:** after `20261220…` (school calendar, already live)
  and step 2's `20261221120000`:
  1. dry run;
  2. `db push --remote` for both, before the code;
  3. spot-check that `assessment_access_codes` exists and
     `assessment_assignments.due_at` is filled for every row;
  4. ff `main`, push.
- **Rollback:** revert the code. The columns and RPCs can stay; the old
  page never reads them.

## Decisions

Each follows the design's recommendation where it gave one.

### Step 3: the page and Settings

- **No Publish step.** Assigning publishes (`status` becomes 'published').
  The old publish/unpublish actions and the New test page are gone from
  the app. `/classes/[id]/tests/new` now redirects to the class's units.
- **The `kind` column stays.** New drafts are 'quiz', named "Untitled
  quiz". Teacher screens say **Assessment** everywhere I touched:
  - the kind tag on Units, Grades and the class overview;
  - the Units filter ("Assessments");
  - "+ New → Assessment" and "New assessment here";
  - the confirms on the page.

  Students still see their teacher's title and Quiz/Test, as in §17.
- **Untouched drafts are cleaned up.** "New assessment here" removes this
  teacher's untouched "Untitled quiz" drafts in that class: unchanged since
  they were made, over a day old, no questions, instructions, code or
  periods. So stray clicks don't pile up.
- **The access code** lives in its own teacher-only table, because students
  can read `assessments`.
  - It's checked when an attempt starts, not on resume.
  - It's case-insensitive and 4–12 letters and digits.
  - A generated code has 6 characters, without 0/O/1/I/L.
  - The live view shows it big, for the board.
  - **Known limit:** there's no rate limit on wrong guesses.
- **One question at a time.**
  - Students get Previous / Next and a question map. Without "go back",
    the map only shows earlier questions, and the database refuses answers
    to them (`assessment_reached` records the furthest one).
  - Moving on waits for earlier answers to save.
  - A reload resumes at the furthest question.
  - The start page says "you can't go back" when that's set.
- **Locked once a student starts:** the time limit, the shuffles, one at a
  time and go back, because they change how the paper is built.
- **The calculator is stored only.** The Settings tab says "Saved now;
  students get the calculator in an upcoming update" (the tool is step 8).
- **Instructions** are stored as sanitized HTML in `instructions_html`. The
  old `instructions` column stays, unused by the app.
- **Grading.** "Counts in Grades" means it has a category, or the class has
  no categories yet (the §15 fallback). Changing the category updates
  periods nobody has started.
- **"Which attempt counts"** moved into the Grading card as Highest /
  Latest. The full Attempts card waits for step 7.
- **Copying item settings to periods (§4.3).** Changing sheets, the
  calculator, scores or answers asks "Also change Periods 3 and 5? They
  haven't opened." Only unopened, unarchived periods are offered.
- **Preview as student** uses the assessment's own settings, not the first
  period's.
- **Saving.** Field saves don't reload the page. The Settings tab passes
  its live values to the tab status lines and to Periods & dates (the time
  limit for the short-class warning, and the settings new periods copy).
  Assigning, period saves and Reset to defaults do reload.
- **Leaving while a change is still saving** now makes the browser ask
  first. This is in the shared save-status provider, so it applies to the
  Class settings page too.
- **Where the page opens:** a draft opens on Questions; an assigned one on
  Periods & dates, where the periods' next steps are (before step 5's
  fuller after-assigning view).

### Step 4: Periods & dates

- **Due is required**, with Opens and Grade locks optional.
  - Opens blank means "when you assign".
  - `closes_at` is the grade lock, or Due without one. Students can start
    late until the lock.
  - The late deduction and practice retakes after the lock come in steps
    6 and 7. "After the grade locks" is stored only for now.
  - 8c's "open until you close it" rows still show and work. New ones
    can't be made.
- **Quick fill** uses each period's own school period and bell times, by
  weekday:
  - **In class next meeting:** today's class if it hasn't started yet,
    otherwise the next one.
  - **Take-home, due next class:** due at the start of the next class after
    today. It opens when assigned. This is a new rule for tests,
    `start_of_class`.
  - **In class on…:** that day, or the period's next class after it, with
    a note ("Doesn't meet Wed, Jan 13: its next class is Thu, Jan 14").

  When the periods land on different days, "Same dates for every period"
  turns off.
- **Typing times.** A typed Opens or Due makes the rule "set by hand"
  (exact). Typing a grade lock keeps the rule. Times are typed in the
  browser's time zone; school times are shown in the calendar's.
- **Calendar changes** move Due, and the grade lock keeps its gap. A
  take-home keeps its Opens.
- **+1 day.** On a calendar-linked row it moves to the next class.
  Otherwise it adds 24 hours. After a period opens, Due and the lock can
  only move later, and each change goes in the audit log.
- **Planned rows** live only on the page until Assign; there's nothing to
  save before that.
- **Per-period Settings** follow the Settings tab until changed in that
  row; a row that differs shows "Custom settings".
- **Each period row shows** "Closed" once closed, and "Results: … ·
  answers … · sheets: …".

## Tests

- **Unit:** `lib/test/assessment-page.test.ts`, 10 tests (tabs, settings
  summaries, period differences, access codes, date checks, class
  minutes, quick-fill labels, the assign summary, blockers).
- **DB:** `supabase/tests/assessment-page.test.mjs`, 9 tests:
  - a new draft's defaults and the cleanup;
  - the settings checks and locks;
  - the access code;
  - assigning rules and the category trigger;
  - copying settings to periods;
  - saving a period;
  - older functions keeping Due in step;
  - one at a time without going back;
  - quick-fill rules, calendar moves and the lock's gap.

  `catalog`, `gradebook` and `school-calendar` tests were updated for the
  new defaults and rules.
- **Browser:**
  - `e2e/15-test-builder.spec.ts` was rewritten for the new page:
    - + Add to unit makes the draft;
    - tabs and keys;
    - the blocker;
    - Settings autosave;
    - assigning without a school calendar;
    - per-period Settings;
    - +1 day after opening;
    - release, archive;
    - + New → Assessment and Remove.
  - Specs 16, 17 and 21 changed only where the old forms or the
    "Quiz" tag were. `sheets-fixture.mjs` puts every sheet on the item too.
  - New `e2e/26-assessment-page.spec.ts` (with `assessment-fixture.mjs`):
    - instructions, access code, one at a time and the calculator, saved
      and kept;
    - assigning, and the code in the live view;
    - the student's code, instructions and one question at a time, with a
      reload;
    - quick fill on the main teacher's A/B calendar (next meeting,
      take-home);
    - phone width;
    - **your school's calendar** (`pacifica-christian.ics`): Day A and
      Day B times, Day B different on Thursdays, Period 4 linked, then In
      class on Thu Jan 14 (1:10–2:25 PM), Tue Jan 12 (9:25–10:40 AM), Wed
      Jan 13 (an A day, so the next class), the short-class warning,
      Assign, and +1 day to Fri Jan 15.

    These Pacifica tests used to skip themselves after Jan 11, 2027. They
    now always run: see "Review changes" below.

## Results (all checks, at 148a802)

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 286/286 |
| DB | 272/272 |
| Browser (Chromium + WebKit) | 201 passed |

Two things failed along the way, both fixed or explained:

- **The build** refused the old New test page's redirect, because it read
  `params` outside `<Suspense>`. Fixed.
- **Spec 18 is flaky under load.** In one full run, Lena's full screen
  dropped ("Away") before the row said "Working", and spec 21, which needs
  her submission, failed after it. The same pair failed once right after
  the merge, before any of this work. Specs 15–21 passed in order three
  times since, and the final full run passed.

# Review changes: steps 3 and 4

The migrations review approved steps 3 and 4 with five changes. All are in
the same migration, `20261222120000_mastery_lab_assessment_page.sql` (not
on hosted yet), and were applied locally as a delta: no reset.

## 1. Wrong access codes: 5 in 10 minutes

- **The limit.** `start_assessment_attempt` allows at most 5 wrong codes
  per student per assessment period in 10 minutes. After that, every try,
  even the right code, gets "Too many tries. Ask your teacher." That lasts
  until the oldest of those 5 is 10 minutes old.
- **What counts.** An empty box isn't a try. Resuming an attempt in
  progress needs no code, so the limit never stops a student who has
  started.
- **The log.** Each wrong code adds an `assessment_events` row, kind
  `code_wrong`. The row has no attempt and no detail, so the code itself is
  never stored.
  - `attempt_id` may now be null, but only for `code_wrong` (a new check).
  - A partial index covers the count.
  - Students can't write this kind: `record_assessment_event` keeps its own
    list of kinds.
- **Returned, not raised.** A wrong or refused code comes back as
  `{"code_error": "..."}` instead of an error, so the log row isn't rolled
  back. The app shows that text in the same alert as before.
- **The live view.** `get_assessment_live` (copied from `20261218…`, plus
  `code_wrong`) lists the tries. "What's happened" says "*Name* entered a
  wrong access code", live as well as on load.

## 2. "Assessment", not "test", in teacher-facing messages

- **Section 8 of the migration** replaces the latest version of 13 older
  functions. Only their message text changes: "this/the/a test" becomes
  "this/the/an assessment".
- **The step 3 and 4 RPCs** say "assessment" too, for example "The
  assessment has opened, so Due and Grade locks can only move later."
- **Messages students see stay as they were** ("this test has closed").
  Students see the teacher's title; the word "test" there is older
  wording, not part of this change.
- **`lib/db-errors.ts`** matches both the old and the new wording, and its
  own sentences say "assessment".
- **Not changed:** UI labels outside the database that still say "test",
  such as "Only on this test" and "None on this test" in the question
  editor and extra time. They aren't database messages. Say if you want
  them changed too.

## 3. Pacifica browser tests always run

A frozen browser clock alone can't work for these tests, for three reasons:

- the server reads the school calendar for the real school year;
- courses belong to the real school year;
- the database decides what has opened with its own clock.

So the fixture moves instead. In `e2e/26-assessment-page.spec.ts`,
`pacificaShift` moves every event in the calendar file by whole weeks, so
its week of Jan 11–15, 2027 starts at least 3 days from today.

- Weekdays, A/B days and bell times stay the same.
- The time zone's own rules don't move.
- Until Jan 9, 2027 the shift is 0, so today's runs use the real dates.
- The expected dates ("Thu, Jan 14") are computed from the shift.
- The tests skip only when no school week is left before June 30, which
  happens in about the last week of June.

## 4. Due is optional for assessments

- **No Due and no grade lock:** the assessment stays open until Close now,
  as in 8c, and nobody is Missing until then. Close now sets Due to the
  close time.
- **A grade lock still needs a Due.**
  - The tab says "Set a due time before the grade can lock."
  - The database refuses it.
- **Planner.**
  - The Due field is no longer required. When empty, it says "Open until
    you close it".
  - The footer says "No due time: open until you close it, for Period 3."
  - With some periods dated and some not, the footer says "Due on Thu,
    Dec 10 for 1 of 2 periods; the other stays open until you close it."
- **Assigned rows.**
  - Due can be cleared (×), or added later.
  - Once open, no Due counts as the latest time, so clearing it is allowed
    and adding one must be in the future.
- **Graded practice:** unchanged; Due is still required.

## 5. Rich-text instructions are cleaned when shown

- **Already true.**
  - `RichText` (`app/ui/rich-text.tsx`) runs `sanitizeRichText` on every
    render: the student's start page and Preview.
  - The Settings editor cleans what it loads before it puts it on the page.
- **Added: a browser test.** The fixture stores instructions straight into
  the table, skipping the app's cleaning. They hold:
  - `<script>`;
  - `<img onerror=…>`;
  - a `javascript:` link;
  - `onclick`.

  The test checks Preview, the Settings editor and the student's start
  page. On each:
  - none of those appear;
  - clicking the link runs nothing;
  - no dialog opens.

## Tests added or changed

- **DB:** `supabase/tests/assessment-page.test.mjs`.
  - Wrong codes: 5 tries, then refused, even with the right code. 5 rows
    logged with no code text; they show in the live view. Another student
    isn't affected. Students can't write the kind. Tries open again after
    10 minutes.
  - Due optional: no Due → no close and Not started; with a lock and no
    Due → refused; Close now → Due set and Missing.
  - Wording: every replaced function's teacher-facing text says
    "assessment".
  - `grades.test.mjs`: the new `dismiss_attention` text.
- **Unit:** `datesProblem` and the footer text.
- **Browser:**
  - spec 15: no Due → can assign; a lock without Due blocks; the new
    wording;
  - spec 26: the live log shows the wrong code (and not the code), the
    unsafe instructions, no due time then Close now, and the Pacifica
    shift.

## Results (all checks, after the review changes)

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 286/286 |
| DB | 275/275 |
| Browser (Chromium + WebKit), full run | 202 passed, 1 failed |
| Browser, specs 15–26 again after the fix | 80/80 |

**The one failure was a real bug, now fixed.** After Close now on a row
with no Due, the row said "Closed", but its Due box stayed empty until a
reload. The database had already set Due to the close time. Rows now start
again from what was saved when they close.


# Hand-test changes (2026-12-11)

From the hand test of steps 3 and 4.

## Rich-text editor shortcuts

The modifier is Ctrl on Windows and Chromebooks and ⌘ on a Mac; either one
works on any computer.

| Shortcut | What it does |
|---|---|
| +B, +I, +U | Bold, italic, underline |
| +K | Add a link |
| +Shift+7 | Numbered list |
| +Shift+8 | Bulleted list |
| +Z | Undo |
| +Shift+Z, or Ctrl+Y | Redo |

- **Tooltips:** each toolbar button's tooltip names its shortcut, as "Bold
  (⌘B)" on a Mac and "Bold (Ctrl+B)" elsewhere.
- **Screen readers:** `aria-keyshortcuts` gives both spellings, for example
  "Control+B Meta+B".
- **The server's first render says Ctrl**, then a Mac switches to ⌘.
- **Tests:** spec 25 checks the tooltips and every shortcut in Chromium. I
  also ran it once in WebKit, as a check that isn't part of the suite.
- **Safari's underline carryover: fixed** (see "Second hand-test round"
  below).

## Naming

- **New drafts** are "Untitled assessment". The cleanup of old empty drafts
  matches both names.
- **The hidden skill** is "Only on this assessment" for new assessments,
  and existing ones are renamed in the same migration (`create_test` is
  replaced for this).
- **Teacher labels changed to "assessment":**
  - "None on this assessment" (extra time);
  - the question editor's "Only on this assessment", "On this assessment"
    and "Held out of practice until this assessment closes";
  - the locked-questions note;
  - the empty units board;
  - the live alerts offer.
- **Not changed:** "Test alerts" and "Send a test alert". There, "test"
  means trying an alert out.

## Roadmap

- **The multiple-attempts item now has a status line.**
  - **Built in 8c:** highest or latest.
  - **Still to build in step 7:** Average, class-wide attempts, the wait,
    and answers after the last attempt.

# Second hand-test round (2026-12-11)

All of this is on `builder`. The changes to `20261222120000` (not on
hosted yet) were made in place and applied locally as deltas: no reset.

## The access code box

- **After a wrong code,** a missing code or a lockout, the student's box is
  emptied and the cursor goes back in it.
- **No more capitals.** The box no longer shows capitals, and phones no
  longer capitalize what's typed.
- **The hint** says "Type it exactly, capitals and all."

## Access codes keep the teacher's case

- **Stored and shown exactly as typed:** letters and digits, 4 to 12. The
  check allows `[A-Za-z0-9]`.
- **An exact match to start,** case included. `upper()` is gone from both
  `set_assessment_access_code` and `start_assessment_attempt`. Spaces
  around the code are still ignored.
- **Generated codes** are still capitals and digits, without look-alikes
  (0/O, 1/I/L).

## Lock after N wrong codes (replaces the 10-minute limit)

- **The setting.** It's off by default; turning it on starts at 5, and it
  takes 3 to 20.
  - In Settings, under the access code. It gets the "not your default" tag
    like the others.
  - In Class settings, under course defaults, for new assessments.
- **Copied to periods** like the other item settings:
  - when assigning;
  - by "copy to periods that haven't opened";
  - kept by older paths through the trigger;
  - saved with a period's own settings.

  There's no control for it in a period's own settings yet: a period
  follows the item unless the copy prompt is declined.
- **On.**
  - The Nth wrong code locks the student out for that assessment period,
    and every try after that gets "Ask your teacher to let you in.", even
    the right code.
  - No time unlocks it. Only the teacher can, with "Let them try again" on
    the student's row in the live view or on Results. That clicks
    `let_student_try_code_again` and is logged as `code_unlocked`, and the
    student's count starts again.
- **Off.** There's no lock, but the database answers each wrong code after
  `pg_sleep(2)`.
  - One student's tries already queue on a per-student lock, so a script
    can't run them in parallel.
  - The wait happens inside the database call. (Corrected in the
    pre-deploy check below: as first built, it also held locks other
    students could need.)
- **Logged either way** as `code_wrong`, never with the code.
  - The try that locks is marked `reason: locked`.
  - The live view's log says "entered a wrong access code" or "… and is
    locked out", and "can try the access code again (you let them)".
  - The row shows "Locked out (wrong codes)" live.
- **The database, in `20261222120000`:**
  - columns `code_lock_after` on `assessments` and `assessment_assignments`;
  - the course-defaults key;
  - `private.code_tries` and `private.code_locked`;
  - `public.let_student_try_code_again` (the teacher's own period; the
    student must be in it);
  - `public.assessment_code_locks` (for Results);
  - `get_assessment_live` gains `code_locked`;
  - `start_assessment_attempt` returns `{code_error, code_locked}`.

## Safari underline carryover: fixed

- **What happened.** Safari turned underline off for typing but brought it
  back after Enter, as an empty `<u>` on the new line.
- **The fix.** The editor remembers bold, italic or underline turned off
  with nothing selected. If the next input is Enter, it removes those empty
  wrappers from the new line.
  - A first attempt moved the caret with an invisible character. That
    broke Safari's redo, so it was dropped.
- **Covered in both browsers.** The shortcuts test now runs in Chromium
  and WebKit (`e2e/25-rich-text-keys.both.spec.ts`), and checks that the
  line after the underline is plain.
- **A sanitizer fix that came out of this.** A space between two inline
  pieces ("`<b>bold</b> <i>italic</i>`") used to be dropped. It's kept now;
  spaces between blocks still aren't. Unit tests cover it.

## Tests

- **DB**
  - Locks after N; even the right code is refused; no time unlocks it.
  - Logged without the code, the last try marked as the lock.
  - Another student isn't affected.
  - The live view and `assessment_code_locks` show the lock, and the
    teacher (only) lets them in; logged.
  - The count starts again after that.
  - Off: every wrong code waits about 2 seconds, the right code doesn't,
    and there's no lock.
  - The setting: 3 to 20, the course default, per period, the copy.
  - The exact-case code.
  - Catalog and defaults lists updated.
- **Browser (spec 26)**
  - Exact case, and the emptied, focused box.
  - The setting in Settings.
  - The lockout as a student.
  - Results and the live view showing it, and "Let them try again".
  - Let in again.
  - The Class settings default reaching a new assessment.
- **Unit:** code rules, the lock rule, the log lines, the sanitizer.

## One note

- **One DB run hung** once with an idle connection, after more than 35
  minutes. I stopped it; I don't know the cause.
  - Each file then passed on its own.
  - The next full run passed in about 3 minutes.

## Results

| Check | Result |
|---|---|
| Full browser suite, first round (b9dd9f4, after the Close now fix) | 206/206 |
| Typecheck, lint, build (this round) | pass |
| Unit | 288/288 |
| DB | 277/277 |
| Browser (Chromium + WebKit), full suite | 211/211 |


# Pre-deploy checks (2026-12-11)

## 1. The 2-second wait no longer holds shared locks

- **What was wrong.** `start_assessment_attempt` first closed the period's
  expired attempts, then took the student's own lock, logged the wrong
  try, then waited.
  - Closing expired attempts locks and grades other students' attempts
    (`for update skip locked`).
  - So for 2 seconds, those students' saves, and Results or Close now on
    them, waited on a wrong code someone else typed.
- **Now** the order is:
  1. The student's own lock (only their own tries queue on it).
  2. A read-only check: lock setting off, a code set, this one wrong, no
     attempt to resume, and an attempt left to start. If so, the 2-second
     wait happens here.
  3. Closing expired attempts, the checks, then logging the wrong try.
- **"Log, commit, then wait" isn't possible** in one database call: it's
  one transaction, and the log row is only committed when the call ends.
  Waiting in the app server instead would be skipped by anyone calling the
  database directly with their own login. So the wait stays in the
  database, before anything is locked or written.
- **New DB test** (`assessment-page.test.mjs`, "the 2-second wait holds no
  shared lock"). While student A's wrong code is in its wait:
  - A's connection has written nothing, and holds no lock but its own;
  - student B in the same period starts with the right code within 1
    second;
  - student D, whose attempt ran out, saves within 1 second;
  - afterwards A still waited about 2 seconds, the try is logged, and no
    transaction is left open.
  - Against the old function this test fails ("nothing written yet").
- **A risk that stays.** Each waiting call holds one database connection
  for 2 seconds. Many wrong codes at once (a class mistyping together, or
  a script with many logins) could use up the connection pool for a
  moment, and then everyone's requests wait for a free connection.
  - **Recommendation for later:** instead of waiting, refuse a wrong try
    at once when the student's last wrong try was under 2 seconds ago
    ("Wait a moment and try again"). Same guessing speed, nothing held.
    Not built; it changes what students see, so it's your call.
- **Not added:** a lock control per period. The setting stays on the
  assessment only (your answer).

## 2. The DB run that hung

- **What I can tell from it: not much.** Its output went through a pipe
  that only prints at the end, so I can't see which file it stopped in.
  - My note said "one idle connection", but the process list I saved was
    cut off before the database connections. I can't confirm that now.
- **A held lock can't explain 35 minutes.** Every test connection sets
  `lock_timeout` 20 s and `statement_timeout` 60 s, so a query that waits
  on a lock fails within a minute. The `pg_sleep(2)` is well inside that.
- **What can hang a run with no end:**
  - A promise in a test that never settles. Node's test runner has no
    time limit by default.
  - A test file whose connection is never closed: its process never exits,
    and the connection sits idle. This fits "an idle connection" best.
    - I checked every `Session.open`: each is closed in `after`, or in
      `finally` in the new test.
- **Transactions a failing test can leave open:**
  - Five places call `begin()` and then assert or query with no rollback
    on failure (`assignment-objectives` line 94, `functional` line 29,
    `concurrency` lines 37, 136 and 412).
  - If one fails mid-way, the transaction stays open, holding its locks,
    until the file ends. Other connections in that file would then fail
    after 20 seconds, not hang, and the next file starts clean.
  - The new test can't do this: the waiting call ends itself after 2
    seconds, and the test closes its connections in `finally`.
- **Guards added, so a stuck run fails within minutes instead of hanging:**
  - `run-tests.mjs`: `--test-timeout=180000`. Any test that runs over 3
    minutes fails, and the run moves on. The longest test takes about 25 s.
  - Each test connection: `idle_in_transaction_session_timeout` 30 s. The
    server ends a transaction left open, and its locks, after 30 idle
    seconds.
  - Each test connection: a 90-second client `query_timeout`. A query
    whose answer never arrives fails the test.
- **Cause still unknown.** If it happens again, the timeout now names the
  test that stuck.

## Results

| Check | Result |
|---|---|
| DB, full suite (with the new test and the guards) | 278/278 in 170 s |
| The new test against the old function | fails, as it should |
| Browser, specs 15, 23 and 26 (Chromium) | 37/37 |

# The wait becomes a refusal (2026-12-11)

You agreed to the recommendation above, so the 2-second wait is gone.

- **Lock setting off:** a try less than 2 seconds after the student's last
  wrong code gets "Wait a moment and try again." The code isn't checked
  and the try isn't logged.
  - Nothing sleeps, and no lock or connection is held for longer than the
    call takes. No function in `public` or `private` calls `pg_sleep`.
  - A student's tries still queue on their own lock, so two at once give
    one checked try and one refusal.
  - The refusal also returns `code_wait: true`. The app then keeps what
    the student typed (the code wasn't checked) and puts the cursor back.
- **Lock setting on:** unchanged; every wrong code counts toward the lock.
- **Wording:** Settings and Class settings now say "Off: after a wrong
  code, a student waits 2 seconds before trying again."
- **Tests:**
  - DB: the off-mode test (refused unchecked, even the right code; not
    logged; answered at once; checked again after 2 seconds; no `pg_sleep`
    anywhere). A second test runs two tries by one student at once and
    another student's start. The exact-case test moves each wrong code 2
    seconds back between tries.
  - Browser (spec 26): wrong code, then a refused try that keeps the text,
    then after 2 seconds a checked try, then the right code.
- **The test timeouts** (lock 20 s, statement 60 s, idle in transaction
  30 s, client query 90 s) are `SET` on each test connection only. They
  don't change the hosted database, the app or the migrations. The
  helper that sets them now refuses any database not on this machine.
  It's used by the DB tests and the browser tests' local fixtures.
- **Deploy steps:** `docs/review/deploy-builder.md`.

## Results

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 288/288 |
| DB | 278/278 |
| Browser, full suite (Chromium + WebKit) | 203 passed, 1 failed; the rest of that file didn't run |
| Spec 12 rerun (both browsers) | 15/15 |

- **The one failure** was spec 12's lab results test in Chromium: clicking
  Lena's report didn't open it in time. It has nothing to do with access
  codes, and it passed on the rerun.
