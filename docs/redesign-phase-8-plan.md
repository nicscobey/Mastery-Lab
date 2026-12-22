# Navigation redesign, phase 8: tests

Status: **approved 2026-12-09**: all 8 open questions as recommended, with
additions to 3, 5 and 6 (marked in the table), and three checks added
before building (A, B, C below). 8a and 8b are live; 8c is built on branch
`phase-8c` (not deployed). Phase 8 is assessments phases 2–4 on the class-and-unit model,
in three parts that each go live on their own: **8a Tests**, **8b Live
view**, **8c Teacher controls**.

Background: `docs/assessments-design.md` (approved 2026-12-05; the new
decisions 11–15 are added there with this plan), `docs/navigation-redesign-tech.md`
§1.3 (activities), §1.4 (extra time per class), §3.1 (routes), §4.2 (tests
in a class and unit), decisions 7 and 8; `docs/navigation-redesign.md`
("Building a test", "Writing a new question in a test", the Grades tab);
the wireframes "Class — Units" and the test builder.

Wording: nobody sees any form of "master"; skills stay **Not started →
Developing → Proficient**. Teachers never see the noun "assignment": a
test is "assigned to Period 3", a period has its own dates and settings,
and results are "Period 3 results". Students keep "assignment" and see
**Quiz** or **Test** (the test's type). US spelling.

Database names stay as designed (`assessments`, `assessment_assignments`,
`start_assessment_attempt` …); on screen it's always **test** (or quiz).

## What exists today

- **Classes, units and activities**: practice and labs sit in units in one
  order (`activities`, kinds `practice` and `lab`). `activities` has no
  `assessment_id` yet and its kind check allows only those two.
- **Extra time is already stored**: `student_accommodations` (per class,
  1.25×–3×, set on the Students tab, shown on the roster) since phase 4.
  Nothing reads it yet.
- **Reference sheets** (assessments phase 1): the registry, the in-page
  zoomable panel, and "Reference sheets allowed" on practice.
- **Practice integrity** code to share: the departure detector, the
  full-screen gate, copy protection, and the `keepalive` event route
  (`app/api/practice-events`).
- **Question statistics** under the school-year rule
  (`skill_question_stats`: share correct, most-picked wrong answer).
- **Grades, Overview, Needs attention, Home and Unit work** know practice
  and labs, not tests.
- **No Realtime** anywhere yet; **one cron**, daily (`/api/keep-alive`):
  the Vercel plan only runs crons once a day (open question 2).

## Checks before building (added 2026-12-09)

### A. Realtime today, and turning off public access

Searched the app, the lab and the migrations (2026-12-09): **nothing uses
Supabase Realtime.** No `channel()`, broadcast, presence or
`postgres_changes` anywhere in `app/` or `lib/`, and no table is in the
`supabase_realtime` publication. The lab's "one tab wins" is plain HTTP:
each save carries a tab id and a revision (`app/ui/labs/shell/attempt-sync.ts`,
`/api/labs/attempts/[id]/save`). The browser client only opens a Realtime
connection when a page subscribes to a channel, so today it never does.
So turning off **"Allow public access"** can't break anything live. It's
step 3 of the 8b deploy checklist: after the 8b migration (whose trigger
only sends to private channels) and before the 8b app (the first code that
joins a channel).

### B. A test's hidden skill never shows up as a skill

Each test has one hidden skill (`learning_objectives.kind = 'test_only'`)
holding its "Only on this test" questions. It must never appear, or be
counted, as a skill:

- **One rule at the source:** the `SELECT` policy on
  `learning_objectives` leaves out `test_only` rows for everyone (teachers
  included; the builder finds its questions through
  `assessments.test_only_objective_id`, and question rows stay readable to
  their teacher). Every view the app reads is `security_invoker`, so the
  rule reaches them all: `student_skill_status`, `skill_question_stats`,
  `skill_proficiency_by_period`, `student_objective_progress`,
  `student_objective_fluency`, `assignment_summary`, `my_assignments`,
  `gradebook_cells`.
- **Functions that bypass the policy** (security definer) skip it
  explicitly (`private.skill_count`, `private.renumber_skills`,
  `private.objective_pool_ok`), or reach it only through tables whose
  triggers refuse it (practice skills, sharing, copying, new questions).
  Merging classes moves it with its test.
- **RPCs refuse it:** adding it to a practice (`set_review_objectives`,
  `add_assignment_objectives`, the review and assignment triggers), sharing,
  copying or moving it, editing, archiving or unarchiving it as a skill,
  importing questions into it, a random block drawing from it. Only
  `create_test_question` and the test's own RPCs touch it.
- **DB tests** (`tests-hidden-skill.test.mjs`): with a test holding
  "Only on this test" questions, as the teacher and as a student in the
  period: the hidden skill isn't in `learning_objectives` reads, the Units
  tab skills, skill pickers (practice and the test builder's skill list),
  My skills and its "N of M proficient" count, `student_skill_status`, the
  roster's unit skill counts, Overview proficiency
  (`skill_proficiency_by_period`), `skill_question_stats`, Grades
  (`gradebook_cells`) or practice dealing; each refusing RPC is called with
  it and refused; the count functions return the same numbers with and
  without it. Reports aren't built; when they are, they read the same
  views.

### C. Questions held out of practice: the exact rule

A question **written in a test and saved to a real skill** ("Add to an
existing skill" or "Add to a new skill") is **held**: practice never deals
it, and it doesn't count toward the skill's 10 active questions.

- **The hold starts** when the question is saved from the test, and
  belongs to that test (its "home" test).
- **It's held while** the question is still on its home test, the test
  isn't archived, and either (a) the test isn't assigned to any period yet
  (a draft holds it), or (b) at least one of its periods hasn't closed for
  everyone: its close time, plus any student's extra close time (and, from
  8c, any retake window), is still ahead.
- **It ends** when every period has closed for everyone, the question is
  removed from the test, the test is archived, or the teacher releases it
  early. Assigning the test to another period after it has ended holds it
  again while that period is open (the hold is worked out from the
  periods, not stored), unless the teacher released it.
- **Releasing early** is per question and permanent: **Release to
  practice**, after "Students may see this question in practice before
  they take Unit 3 quiz. Release it?".
- **Not held:** questions picked from the bank (already in practice), and
  questions drawn by a random block. "Only on this test" questions are
  never in practice at all (B).
- **On screen:** the skill page marks the question "Held for Unit 3 quiz
  until it closes" ("…not assigned yet" for a draft), with **Release to
  practice**; the readiness line says "8 active (2 held for a test)".
- **Stored:** `assessment_question_holds` (`question_id` primary key,
  `assessment_id`, `teacher_id`, `created_at`, `released_at`,
  `released_by`); `private.question_held(question_id)` applies the rule
  and is used by dealing, the readiness count and the skill page.
- **DB tests:** held while a draft; held while any period is open,
  including a student's extra close time; released when all have closed;
  held again for a newly assigned period; released early stays released;
  removed from the test or test archived ends it; held questions never
  dealt and not counted; practice dealing unchanged when nothing is held.

---

## 8a. Tests

Build, assign to periods, the student's full-screen sitting, grading in
SQL, closing expired attempts, results with release rules. Departures are
logged from day one, so the results page shows them after the fact; 8b
makes them live.

### What teachers get

- **+ New → Test** on the Units tab (and **+ Add to unit → Test**): type
  (Quiz or Test), name, optional instructions. It becomes an activity in
  the unit, ordered with practice and labs, with a **Test** tag.
- **The test builder** (`/classes/[classId]/tests/[testId]`), as designed:
  - Top: type, time limit (1–300 minutes), shuffle questions, shuffle
    choices. Dates, sheets and extra time are per period.
  - Left: the test's questions **grouped by skill**, drag to reorder,
    points each (default 1), total points.
  - Right, **Add questions**:
    - **Pick questions**: browse the class's skills (shared ones
      included), tick questions, each with "Correct in practice" (share
      correct this school year) and its most-picked wrong answer.
    - **Random from a skill**: "**N** random from *skill*, **P** points
      each": each student gets N different questions drawn from that
      skill's active questions (not ones already picked on this test).
      The block shows the pool size; it can't ask for more than the pool.
    - **Write a new question**: a panel beside the test with the question,
      choices (mark the correct one), points and **Save to a skill?**:
      "Only on this test" (the default), "Add to an existing skill", or
      "Add to a new skill" (name and unit). A question saved to a skill
      stays out of practice until the test has closed in every period.
  - A strip with the periods it's assigned to this school year and when.
  - **Preview** (the student's view with a working timer and sheets;
    nothing saved), **Publish** (needs at least one question; a random
    block counts as N), **Assign to periods**.
  - Once any student has started, the questions are locked (each paper is
    fixed); settings that don't change a paper stay editable, as below.
- **Assign to periods**: tick periods; opens at, closes at; **Graded**
  (on by default) or **Not graded** (tests have no Completion option);
  reference
  sheets allowed; **when students see results** (after the window closes,
  default; right after submitting; or when you release them) and **show
  answers** (off by default). Each period keeps its own dates and
  settings, editable until it opens; after that only **closes at** (later)
  and the release can change, each change audited.
- **The period rows** on the test's page: dates, settings, counts (Not
  started · In progress · Submitted), **Results**, **Release results**
  (manual release), **Archive**.
- **Results** (`…/tests/[testId]/periods/[periodId]`): each student's
  score (points and percent), time used, departures, **View paper**
  (answers with right and wrong, plus the event timeline). Summary:
  average and median. **Item analysis** (decision 13): per question, the
  share right and the most-picked wrong answer, **hardest first**, with
  "answered by N" (a random block's questions reach only some students);
  and the share right **by skill**.
- **Grades**: a Test column (points, "17 / 20"), counted in averages as a
  percent; **Missing** once the window has closed (with the student's own
  extra time) and nothing was submitted; "In progress" or "Not started"
  before then. CSV: the percent. **Needs attention**: missing tests join
  "missing". **Overview**: tests in Coming up; **Home**: tests due this
  week.

### What students get

- **Home** (Assignments) and **Unit work** list the test during its window:
  name, class, time limit, closes at, **Start** / **Resume** /
  **Submitted**. Before: "Opens Mon 9:00". After: "Closed", with the score
  once released.
- **Start page** (`/tests/[periodTestId]`): the rules before the clock
  starts (time limit with their extra time, questions, sheets, "the page
  opens full screen; leaving it is reported to your teacher", when they'll
  see their score, "the quiz closes at 10:50, so you'll have 10 minutes"
  when that applies).
- **The sitting** (`/tests/[periodTestId]/sitting`, full screen, outside
  the app layout like practice's `/attempts/[attemptId]`): all questions on
  one scrolling page with a navigator (answered, flagged), a timer from
  the server's deadline (corrected for clock drift; warnings at 5 and 1
  minute), every click saved ("Saved" / "Saving…", retried, a banner after
  10 seconds of failures), **Reference** panel with the allowed sheets,
  copy protection, "You left the test. Your teacher has been notified."
  on return (with full screen required again).
- **Resume** after a crash (same or another device): the same paper,
  answers, flags and deadline.
- **Submit** ("3 unanswered, 2 flagged. Submit anyway?"); **auto-submit**
  at 0:00 ("Time's up: your answers were submitted"). The score (and
  answers, if shown) when the release rule allows.

### Database (migration 8a, additive)

New tables (RLS on, `SELECT` policies only, written only by RPCs,
composite foreign keys carrying `teacher_id` / `student_id`):

| Table | Main columns | Notes |
|---|---|---|
| `assessments` | `id`, `teacher_id`, `course_id`, `title`, `kind` (`quiz`/`test`), `instructions`, `status` (`draft`/`published`), defaults (`time_limit_minutes`, `shuffle_questions`, `shuffle_choices`, `reference_sheet_ids`, `results_release`, `show_answers`), `test_only_objective_id`, `archived_at` | One `activities` row each |
| `assessment_items` | `id`, `assessment_id`, `teacher_id`, `position`, `kind` (`question`/`random`), `question_id` or (`objective_id`, `draw_count`), `points` | Replaces the designed `assessment_questions`: a picked question **or** a random block. Check: exactly the columns for its kind; unique (`assessment_id`, `question_id`) |
| `assessment_assignments` | `id`, `assessment_id`, `class_id` (period), `teacher_id`, `opens_at`, `closes_at`, the settings above, `graded` (open question 3), `results_released_at`, `archived_at` | One row per period; same-class check (trigger), as practice and labs |
| `assessment_assignment_changes` | `id`, `assignment_id`, `student_id` (null), `kind`, `before`, `after`, `changed_by`, `changed_at` | Append-only audit (close time, release; 8c adds time, pause, submit) |
| `assessment_attempts` | `id`, `assignment_id`, `student_id`, `attempt_number` (1 until 8c), `status` (`in_progress`/`submitted`/`submitted_by_timer`), `started_at`, `deadline_at`, `time_multiplier` (copied at start), `submitted_at` | One in progress at most; `deadline_at` only moves later |
| `assessment_attempt_items` | `attempt_id`, `student_id`, `position`, `item_id`, `question_id`, `choice_order uuid[]`, `points` | The fixed paper, drawn and shuffled once at start; append-only |
| `assessment_answers` | `attempt_id`, `student_id`, `question_id`, `choice_id` (null = cleared), `flagged`, `saved_at` | Frozen at submit (trigger) |
| `assessment_events` | `id`, `attempt_id`, `assignment_id`, `student_id`, `kind`, `occurred_at`, `client_at`, `detail` (≤ 2 KB; larger refused) | Append-only. Kinds now: `started`, `resumed`, `answered`, `left`, `returned`, `reference_opened`, `copy_blocked`, `page_modified`, `fullscreen_unavailable`, `submitted` (a text check, widened in 8b and 8c) |
| `assessment_attempt_scores` | `attempt_id`, `points_earned`, `points_possible`, `score_percent`, `item_results`, `graded_at` | Append-only |
| `assessment_question_holds` | `question_id` (PK), `assessment_id`, `teacher_id`, `created_at`, `released_at`, `released_by` | Questions held out of practice (check C) |

Changed:
- `activities`: kind `test` allowed, `assessment_id` (unique), the kind
  check covers it.
- `learning_objectives.kind` (`skill` default, `test_only`): the hidden
  skill holding a test's own questions (tech decision 7). Its `SELECT`
  policy leaves `test_only` rows out, and every function and RPC that
  could show or use it skips or refuses it (check B).
- `private.deal_card` and the "10 active questions" count skip held
  questions (`private.question_held`, check C; tech decision 8). This is
  the one change to practice; it behaves exactly as today when nothing is
  held (tested). New RPC `release_held_question`.
- `student_missing_work` gains missing tests (`kind = 'test'`).

New views: `test_gradebook_cells` (per period test and student: status,
points, percent; school-year and enrollment rules as the other cells),
`my_tests` (the student's tests in their active periods: window, status,
score once released), `assessment_item_stats` (per question in a period
test: answered, share right, most-picked wrong answer) and
`assessment_skill_stats` (share right by skill).

RPCs:
- Teacher: `create_test` (assessment + activity + hidden skill),
  `update_test`, `set_test_items` (picked questions and random blocks,
  refused once anyone started), `create_test_question` (into the hidden
  skill, an existing one or a new one), `publish_test` /
  `unpublish_test`, `archive_test` / `unarchive_test`, `remove_test`
  (never assigned), `assign_test` (periods, dates, settings),
  `update_test_period`, `release_test_results`.
- Student: `start_assessment_attempt` (returns the paper without keys,
  and `server_now`; applies the standing extra time, open question 1),
  `save_assessment_answer` (10-second grace), `record_assessment_event`
  (through `/api/test-events`, `keepalive`), `submit_assessment_attempt`
  (grades in the same transaction), `get_assessment_result` (only when
  released).
- System: `close_expired_assessment_attempts()` (closes and grades only;
  also run lazily, under an advisory lock, by every RPC that touches a
  period test), run every minute (open question 2).

### Deploy

Migration first (it only adds; the `deal_card` change is a no-op until a
test holds a question), then the app: checks, dry run, your approval,
migration to hosted, then merge to `main`. If pg_cron is chosen (open
question 2), enabling the extension is part of the migration.

### Tests

- **DB** (`tests-core.test.mjs`): building and publishing; random blocks
  (pool size checked; N different questions; not ones already picked);
  "Only on this test" questions never dealt in practice and held-out
  skill questions back in practice once the test has closed in every
  period, with practice dealing unchanged otherwise; same-class assign;
  start only when active, open, published; the paper fixed once (reload,
  second device); deadline math (late start, extra time, close time);
  saves after the deadline refused except within the grace; answers
  frozen at submit; grading against keys students can't read; expired
  attempts closed and graded, once; release rules; Missing; students
  can't read other students or any key; the catalog.
- **Unit tests**: the timer with clock drift, grade-cell text and
  averages, release wording, item analysis order (hardest first, ties by
  position), random-block validation.
- **Browser** (`15-tests-build.spec.ts`, `16-tests-sitting.spec.ts`, with
  screenshots): + New → Test; picking, a random block, writing an "Only on
  this test" question; preview; assigning to a period; the student's start
  page, full screen, answering, a reference sheet, leaving and returning,
  reload and resume, submit and auto-submit (a short time limit), results
  hidden until release; the teacher's results, item analysis, View paper,
  Grades and Needs attention. Wording: no "master"; no "assignment" on
  teacher pages.
- **By hand** before deploy: a full sitting at 1280×800 in Chrome, Safari
  and Edge, keyboard only included.

### As built (8a, 2026-12-09)

Where the build differs from the plan above:

- **One student address.** `/tests/[periodTestId]` is the start page, the
  sitting and the result (no separate `/sitting`). Only the test area goes
  full screen, as in practice. A reload resumes the attempt; the database
  logs that as "resumed".
- **The start page has no question count.** Students can't read a test's
  items, so showing the count would need a small view change (a later
  migration if wanted).
- **Reordering uses ↑/↓ buttons**, not drag. Questions written in the
  builder can't be edited there yet.
- **Submit asks on the page** ("3 unanswered, 2 flagged. Submit anyway?"),
  not in a browser dialog, because a dialog can blur the window, which
  would count as leaving.
- **Preview as student** (`…/tests/[testId]/preview`) draws a paper on the
  server and scores itself. It uses the first period's sheets and release
  rule. Nothing is saved or reported.
- **Results** are at `…/tests/[testId]/periods/[periodId]`, and **View
  paper** is at `…/tests/[testId]/attempts/[attemptId]`. "Left the test"
  counts on the results page leave out excused exits with the reference
  panel open. `test_gradebook_cells.departures` still counts them.
- **Browser tests:** `15-test-builder`, `16-test-sitting` (auto-submit is
  tested in the preview, using Playwright's clock) and `17-test-results`.
  Missing tests in Needs attention are covered by the DB tests only: no
  test window can close during a browser run.

---

## 8b. Live view

Departures reach the teacher in about a second, even when the live view
isn't the window they're in.

### What teachers get

- **Open live view** on a period row while its window is open (and on
  Home's "Live now"): `/classes/[classId]/tests/[testId]/live`, one page
  for every period of that test that's open now. Each row shows the
  student's period, and a **period filter** narrows the page (and its
  count) to one period.
- **"Needs a look" first** (decision 11): a count at the top ("2 need a
  look"), then those students (Away, Lost connection, Paused), then
  everyone else by name. Each row: status, time left ("+15 min" for extra
  time), answered (12 / 20), departures (red when > 0), **View timeline**.
  A departure log on the side, newest first.
- **Alerts** (decision 12), when a student leaves or loses connection:
  - on the page: the row turns red and a toast says who and why;
  - when the live view isn't the window the teacher is in (the tab is
    hidden or the window isn't focused) **and no pop-out is open** (an
    open pop-out counts as looking): a **desktop notification**
    ("Maya Chen left the quiz: switched tab"); clicking it brings the live
    view to the front;
  - **Pop out**: a small always-on-top live view (Document
    Picture-in-Picture, Chrome and Edge; the button is hidden elsewhere)
    with the count, the students who need a look and the last alerts;
  - the **tab title and icon turn red with a count** ("(2) Live: Unit 3
    quiz") until the tab is visible again;
  - **sound** is off by default; the choice is remembered on the device.
- **Turning on alerts** (decision 15): the browser's permission prompt
  only opens from a click on **Turn on test alerts**, never on page load.
  It's offered the first time a teacher assigns a test, at the top of the
  live view while alerts are off, and in Profile under **Test alerts**
  (with **Send a test alert**). After allowing, a test notification and
  "Did you see it?": **No** shows how to allow Chrome notifications in the
  computer's settings (Mac and Windows) and to turn off Focus or Do Not
  Disturb. If the site is blocked, it shows how to unblock it from the
  address bar. Blocked notifications also show a warning on the live view.
- No projector view (decision 14).

### How alerts stay prompt in a background tab

Browsers throttle timers in hidden tabs (Chrome to once a minute after five
minutes hidden), but they still deliver WebSocket messages and run their
handlers. So:
- the Realtime client runs its heartbeat in a **Web Worker**
  (`realtime-js`'s `worker: true`), so the connection doesn't depend on a
  throttled page timer and isn't dropped for missed heartbeats;
- the notification, title and icon are updated **in the message handler**,
  never by a timer;
- countdowns and "lost connection" (45 seconds without a heartbeat) are
  worked out from timestamps whenever the page draws, so a throttled timer
  only delays the redraw, not the facts; the 20-second full refresh also
  runs on reconnect and when the tab becomes visible, and every 2.5
  seconds while a student on screen is away (so a return shows even if its
  live message is lost); live messages that arrive while a refresh loads
  are applied on top of it, and a message older than what a row already
  shows never changes away or lost (`docs/review/live-return.md`);
- checked by hand with the tab hidden for 10+ minutes on Mac and Windows
  (a browser test can't reproduce real throttling).

### Database (migration 8b, additive)

- `assessment_attempts.last_seen_at`; event kind `connection_lost`.
- `save_assessment_answer` updates `last_seen_at`; new
  `assessment_heartbeat(attempt)` every 20 seconds while nothing is saved.
- Trigger `assessment_events_broadcast` (after insert): `realtime.send()`
  on the private topic `assessment:<period test id>`, payload ids, kind,
  reason and server time only.
- `realtime.messages`: one `SELECT` policy using
  `private.can_watch_assessment(topic)` (the class's teacher only); **no
  `INSERT` policy**, so nobody can send from a browser.
- RPCs: `get_assessment_live(test, periods)` (the full state, for the first
  load and the 20-second refresh), `record_connection_lost(attempt)`
  (idempotent; written by the live view when it sees 45 seconds of
  silence).
- Nothing new is stored for alert settings: permission is the browser's;
  sound is per device.
- **Added on review (2026-12-09):**
  - The heartbeat also broadcasts a small "seen" message, so "Lost
    connection" shows and clears within seconds.
  - The database decides which exits are excused, never the page. A "left"
    is excused when it was a full-screen exit while a reference sheet was
    open (a `reference_opened` with no `reference_closed` or `returned`
    after it) and the student came back within 5 seconds.
  - The decision is stored on the "returned" event (`excuses_event_id`),
    and the page's own flag is dropped.
  - Excused exits aren't counted (Grades, results, live view) or alerted.
    The live view holds a "left" that may yet be excused for 5 seconds.
    They still show greyed in every timeline: "excused: reference sheet".
  - `my_tests.question_count` feeds the start page ("12 questions · 45
    minutes").

### Deploy checklist

1. Checks (typecheck, lint, build, unit, DB and browser tests), dry run,
   your approval.
2. Migration 8b to hosted (the trigger only sends to private channels,
   which nobody can join yet: the live app doesn't subscribe to any).
3. **Supabase dashboard → Realtime → Settings: turn off "Allow public
   access"**. Safe at any time, since nothing uses Realtime today (check
   A); it must be off before step 4, the first code that joins a channel.
4. Merge the 8b app to `main` and push; check the live view joins its
   channel and a test alert arrives.

The test database gets a stand-in for `realtime.messages`,
`realtime.topic()` and `realtime.send()`.

### Tests

- **DB** (`tests-live.test.mjs`): `can_watch_assessment` true for the
  class's teacher; false for another teacher, the student, an admin and
  malformed topics; the trigger sends one message per event with no names;
  heartbeats; `connection_lost` once; the catalog (one `SELECT` policy, no
  `INSERT` policy on `realtime.messages`).
- **Unit tests**: "Needs a look" order and count; the title and icon
  count; when to notify (hidden or unfocused only); the alerts set-up
  states (never asked, allowed, blocked, "Did you see it?").
- **Browser** (`17-tests-live.spec.ts`, against the local Realtime): a
  student leaves in one browser context and the teacher's live view shows
  the row, toast and log within a few seconds; the count and red title
  while the teacher's tab is in the background; a stubbed `Notification`
  receives one notification and clicking it focuses the page; the
  permission prompt never opens on page load; Pop out hidden where
  unsupported.
- **By hand**: real notifications and Pop out in Chrome and Edge on Mac and
  Windows; background tab for 10+ minutes; Safari's behavior noted.

---

## 8c. Teacher controls

### What teachers get

- **Add time** for one student (minutes; until they submit; also extends
  their close time if needed).
- **Pause** / **Resume** one student: their page says "Your teacher paused
  your test" and takes no answers; Resume adds exactly the paused time. A
  paused attempt is never closed by the timer. Shown as "Paused 3:12".
- **Submit for student** (the bell rang): ends it now, graded as usual.
- **Allow another attempt** after a student submitted: a fresh paper (new
  draw and shuffle) and its own time limit within the window, or a window
  the teacher sets. **Which attempt counts** (highest, default; or latest)
  is a setting on the test, copied to each period; results and the
  student's view say which counts ("Your highest score counts").
- **Extra time on this test** for one student: a different multiplier
  than their standing one, or none. The standing extra time (Students tab)
  applies from 8a (open question 1).
- Every action is audited and shows in the student's timeline.

### Database (migration 8c, additive)

- `assessment_attempts`: `paused_at`, `paused_seconds`; status
  `submitted_by_teacher`.
- `assessments.attempt_counts`, `assessment_assignments.attempt_counts`
  (`highest`/`latest`).
- `assessment_student_settings` (`assignment_id`, `student_id`,
  `time_multiplier` null = standing, `attempts_allowed`, own window).
- Event kinds `time_added`, `paused`, `unpaused`.
- RPCs: `add_student_time`, `pause_student` / `unpause_student`,
  `submit_for_student`, `allow_another_attempt`, `set_test_student_time`.
- Replaced, same signatures: `start_assessment_attempt` (attempt numbers,
  the per-test multiplier), `save_assessment_answer` (refused while
  paused), `close_expired_assessment_attempts` (skips paused);
  `test_gradebook_cells` and `my_tests` pick the attempt that counts.

### As built (2026-12-09, branch `phase-8c`)

Migration `20261218120000_mastery_lab_tests_controls.sql`, reviewed with
these changes:

1. **The student's own channel.** Pause, added time and Submit for student
   reach the student's page at once on a private Realtime topic per
   attempt (`attempt:<id>`, only that student may listen); the 20-second
   heartbeat is the backup.
2. **Score overrides** (`assessment_score_overrides`): a percent and a
   note, append-only; the newest wins, and null puts the graded score
   back. Grades, results and the student's result use it ("set by you";
   the student sees "set by your teacher", never the note).
3. **A paused attempt holds the period open**: results "after the window
   closes" wait while anyone without their own window is paused.
4. **A student's own later window** (a retake or make-up) holds back only
   that student's result. Everyone else's releases on the normal schedule.
   **Show answers** waits until the test has closed for every student
   (every window, retakes and extra time included), whatever the results
   setting. The student's result says "You'll see each answer once the
   quiz has closed for everyone."
5. `test_student_close_at` and `test_student_multiplier` are granted to
   signed-in users, because the views call them.

Also:

- **A. A paused attempt never stays open forever.**
  - Once the student's close time has passed, Needs attention shows
    "Paused: resume or submit", linked to the live view. It has no Mark as
    helped: it goes once the teacher resumes or submits.
  - If it is still paused 24 hours after that student's close time, the
    timer job submits it as `submitted_by_timer`. The event is logged with
    `reason: still_paused`, and the timeline reads "Submitted
    automatically: still paused a day after the close".
- **B. Which attempt counts stays hidden until results are released.**
  `my_tests.counted_attempt_id` is null until then, so with "highest" a
  student can't tell early whether a retake scored higher.
- **C. A reload isn't leaving** (from the 8c hand test).
  - A page unloading sends a "left" (reason `page_left`). If the same
    attempt opens again within 5 seconds, in either order, the database
    writes a `reloaded` event that excuses that "left", just as a
    reference-sheet blip is excused.
  - It is never counted, and the live view holds a `page_left` "left" for
    its usual 5.5 seconds, so it never alerts. Timelines show only
    "Reloaded the page (not counted)", greyed.
  - Nothing else is excused. A tab, window or full-screen space switch
    counts at once, however short. Pauses, the paused cover, the teacher's
    controls and submits never write a "left".
- **D. A close time is optional** (from the 8c hand test).
  - With none, the test stays open until the teacher clicks **Close now**,
    on the period row or in the live view. A confirm says who is taking it.
  - Until then nobody is Missing, and everything "after it closes" waits:
    results, answers, held questions, and a graded test's place in Grades.
  - Close now ends attempts in progress as the timer would (reason
    `closed`: "Submitted when you closed the test"). Students with extra
    time keep only their extra minutes after the close, a paused attempt
    stays paused, and students' own windows aren't touched.
  - The forms offer "At a set time" or "When I close it".
  - SQL for review: `docs/review/8c-migration-changes.md`.
- **E. Desktop alert summary counts students.** Only 4 or more different
  students within 10 seconds become one summary. One student's several
  departures (a "left" and its page-hidden pair) count once.

Where things are:

- **Live view:** Add time (1–120 minutes), Pause/Resume ("Paused 3:12",
  the time left frozen) and Submit for student (confirmed first).
- **Results:** each student's **Manage** has extra time on this test and
  Allow another attempt. Its own window is required once the test has
  closed for that student.
- **Paper:** the student's attempts and which one counts; **Set the
  score**.
- **The test's Settings:** "With another attempt, which counts".

Signatures that changed:

- `private.grade_assessment_attempt` gains a `p_detail` argument. It is
  dropped and recreated.
- `student_missing_work` gains a `paused` column at the end.
- `get_assessment_result` keeps its signature, but answers now wait for
  everyone (above).

The 8b app keeps working against this migration. The only change it would
see is answers appearing later.

### Deploy

Migration first (the 8a and 8b app keeps working; see above), then the
app.

### Tests

- **DB** (`tests-controls.test.mjs`, 20 tests): add time only moves the deadline
  later; pause stops saves and the timer close, resume adds the paused
  seconds exactly; submit for student grades; another attempt gets a new
  draw; highest vs latest; the per-test multiplier beats the standing
  one; everything audited; only the class's teacher can do any of it.
- **Unit tests**: time-left text with pauses and added time; which attempt
  counts.
- **DB, as built, also:** the release rules in 4, both parts of A, B, the
  student channel policy, and overrides.
- **Browser** (`21-tests-controls.spec.ts`; 18 was taken): pause and resume
  seen on the student's page; add time; submit for student; another attempt
  and its paper; a score override; extra time on one test.

---

## Order of work

Each part: plan approved → migration shown to you → local DB, DB tests →
screens → unit and browser tests, screenshots → a hand run → deploy step by
step (checks, dry run, your approval, migration, merge and push).

8a commits: migration and DB tests; builder (pick, random, new question);
assign and period rows; the sitting; results and item analysis; Grades,
Needs attention, Overview, Home, Unit work; browser tests and docs.

## Not in phase 8

Numeric-answer questions (assessments phase 5, first after this); regrade
after a key fix; Canvas passback; teacher-uploaded sheets; "lock until
readmitted"; a projector view (decision 14).

## Decisions (approved 2026-12-09)

| # | Question | Options | Decision |
|---|---|---|---|
| 1 | **Standing extra time in 8a** | a) 8a already gives each student their Students-tab extra time at start; 8c adds the per-test override. b) none until 8c | **a.** It's already set for students who need it (often a legal plan); a test that ignores it would be unfair. It's one read at start. |
| 2 | **Closing expired attempts every minute** | a) **pg_cron** in the database, every minute (Supabase includes it; no key or route). b) a Vercel cron route (the current plan only allows daily). c) only lazily, when someone opens the test | **a**, plus the lazy close. b needs a paid Vercel plan; c leaves a closed browser's attempt open (and Grades showing "In progress") until someone looks. |
| 3 | **Graded or not, per period** | a) **Graded** (default) or **Not graded**, like practice and labs. b) tests always count | **a.** A quiz can be a warm-up; "Only what counts for a grade" in Grades already understands it. **Approved, with:** Graded is the default; tests have **no Completion option**. |
| 4 | **Writing a new question in a test, in 8a** | a) yes, with "Only on this test" and the practice hold-out (tech decisions 7, 8). b) 8a picks from the bank and random blocks only; writing comes later | **a.** It's in the builder design and teachers expect it; the practice change is small and tested. b makes 8a smaller if you want it sooner. |
| 5 | **The live view's scope** | a) one page per test, every period open now (chips). b) one page per period | **a.** A teacher running the same quiz in back-to-back periods keeps one tab. **Approved, with:** each row shows the student's period, and a period filter. |
| 6 | **When to send desktop notifications** | a) only when the live view's tab is hidden or its window isn't focused; toasts otherwise. b) always | **a.** Avoids double alerts while they're looking at it. **Approved, with:** an open pop-out window counts as looking, so no desktop notification then. |
| 7 | **Score overrides** (a wrong key, partial credit) | a) in 8c, as designed (append-only, newest wins). b) later | **a.** Without it a bad key can't be fixed in Grades. It's small. |
| 8 | **A student with no attempt after the window closes** | a) **Missing** (0) in Grades and Needs attention, once their own extended time has passed. b) blank | **a.** Same as practice and labs. |
