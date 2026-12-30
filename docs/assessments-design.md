# Assessments (quizzes and tests) and reference sheets: design (for approval)

Status: **approved 2026-12-05** (§11 lists the decisions). **Phase 1
(reference sheets in reviews) is done and live, 2026-12-06** (migration 20);
phases 2–5 aren't built yet. Phases 2–4 are planned as navigation-redesign
phase 8 (8a tests, 8b live view, 8c teacher controls) in
`docs/redesign-phase-8-plan.md`, with decisions 11–15 (2026-12-09). Covers roadmap items 2 (formal assessments with a live
teacher dashboard) and 3 (teacher-approved reference sheets) from
`docs/roadmap.md`, "New ideas (added 2026-12-03)".

## 1. What this adds

1. **Assessments.** A teacher builds a quiz or test from their question
   bank, sets a time limit, an open/close window and a few rules, and
   assigns it to classes. Unlike reviews, a student gets **one timed sitting
   with a fixed set of questions**, can change answers until they submit,
   and sees no feedback until the teacher's release rule allows it.
2. **A locked sitting.** Full screen, the departure detection and copy
   protection that practice already has (practice integrity §4.5–4.7), a
   server-owned timer, answers saved on every click, and resume after a
   crash. Time running out submits automatically.
3. **Reference sheets.** The teacher picks which sheets are allowed (periodic
   table, activity series, electronegativity chart to start). The student
   opens them **inside** the locked page, so opening one isn't a departure.
4. **A live teacher dashboard.** For each student: not started / in progress
   / submitted, time remaining, answered count, and an **alert within about
   a second** when a student leaves the page, with a log of every departure.
5. **Grading in the database.** Multiple-choice answers are scored by SQL at
   submit, against answer keys students can never read. Scores are stored
   in rows students can't write, and shown when the release rule says so.
6. **Extra time** for individual students (accommodations).

## 2. Limits (read this first)

Everything in practice integrity §2 applies here too:

- **A web page can't lock the device.** The page detects leaving and alerts
  the teacher; it can't prevent it. A phone pointed at the screen, or a
  second device, defeats all of it. Real lockdown needs managed devices
  (Chromebook kiosk mode) or Safe Exam Browser: out of scope.
- **Detection runs in the student's browser**, so a skilled student can
  disable it. What can't be bypassed is on the server: the timer, which
  questions and choices a student gets, the answer keys, grading, and when
  results are shown.
- **A departure is reported when the browser can report it.** If the
  student's network drops, or they kill the browser, the departure arrives
  when they come back (or shows as "connection lost", §5.4). The dashboard
  says "lost connection", not "cheating".
- **"Immediate" means about a second**, not instant: the departure goes
  browser → server → database → teacher's browser (§5.3).

## 3. How it differs from reviews, and what's shared

| | Reviews (mastery practice) | Assessments |
|---|---|---|
| Purpose | Practice until mastered | Measure once |
| Questions | Drawn from objectives' pools, dealt one at a time, adaptive rotation | A fixed list chosen by the teacher, all known at the start |
| Sittings | Unlimited sessions, 30-minute idle close | One timed attempt (retakes only if the teacher allows one, §6.6) |
| Answers | Final when given; immediate feedback | Changeable until submit; no feedback until release |
| Departure | Voids the card on screen | Logged and alerted; voids nothing (§5.2) |
| Grade | Mastery rule, best score before the deadline | Points earned ÷ points possible, at submit |
| Timing | Due date, no timer | Open/close window **and** a time limit per student |

**Shared, unchanged:** the question bank (`questions`, `question_choices`,
`question_answer_keys`, the revision rule that issued questions can't be
edited), classes and enrollments (`class_enrollments`, eligibility through
`class_enrollment_events`), roles and the RPC conventions (`require_role`,
`deny`, `SECURITY DEFINER` with `search_path = ''`, `SELECT`-only RLS,
composite foreign keys, append-only triggers, the server clock).

**Shared, extracted from practice code** (no behavior change for practice):

- the departure detector (`visibilitychange`, `blur`, full-screen exit,
  `pagehide`) becomes a hook both pages use, with a "sheet open" exception
  (§4.4);
- the full-screen gate and the "needs full screen" device message;
- copy protection and the extension observer;
- the Route Handler pattern for events sent with `keepalive`
  (`app/api/practice-events`).

**Not shared, on purpose:**

- **`assignments` and `practice_attempts`.** They're built around reviews:
  `review_id` is required, `unique (review_id, class_id)`, mastery settings
  fixed by checks, `assignment_objectives` as the grade denominator, and
  results that replay mastery. Bending them to fit assessments would touch
  the most heavily tested part of the database. Assessments get their own
  tables (decision 1).
- **`practice_events`.** Its kinds and foreign keys tie it to practice
  attempts. `assessment_events` mirrors it.

## 4. Student experience

### 4.1 Finding it

The assessment appears on the student's Dashboard and class page (a new
"Quizzes and tests" section) during its window: name, class, time limit,
closes at, and **Start** (or **Resume**, or **Submitted**). Before the window:
"Opens Mon 9:00". After: "Closed", with the score once released.

### 4.2 Starting

A start page states the rules before the clock starts: time limit (with the
student's extra time if any), number of questions, allowed reference sheets,
"the page opens full screen; leaving it is reported to your teacher", and
when they'll see their score. **Start** enters full screen, then calls
`start_assessment_attempt`. The clock starts on the server at that call, and
the first question shows at once (December 23, 2026; there used to be a second
"Enter full screen" step with the clock already running). If the browser
refuses full screen, nothing starts and the page says so. Coming back to a
started attempt still asks for full screen first, and says the clock is
running.

At start the server fixes, per student:

- **the question order** (shuffled if the setting is on);
- **each question's choice order** (shuffled if on);
- **the points** each question is worth (copied, so editing the assessment
  later can't change a sitting);
- **the deadline** (§4.3).

All of this is stored in `assessment_attempt_items`, so a reload or another
device shows exactly the same paper.

### 4.3 The timer

- **Deadline** = `least(started_at + time_limit + extra_time,
  close_at + extra_close_time)`, computed once at start and stored
  (`assessment_attempts.deadline_at`). Extra time is §8.
- A student who starts 10 minutes before the window closes gets 10 minutes,
  not the full limit. The start page says so ("The quiz closes at 10:50, so
  you'll have 10 minutes").
- The page shows time remaining from `deadline_at` and the server's clock
  (each RPC returns `server_now`), counted on from there with a clock that
  setting the computer's time doesn't move. The quickest reply sets it, so
  slow ones don't put it out. It may stand still while the computer sleeps, so
  the page asks the server again as soon as it wakes, or is shown again, or is
  back online, until it answers. Warnings at 5 minutes and 1 minute. News of a
  pause or the lock counts only if it's newer, by the server's time, than the last.
- **The timer keeps running** if the student leaves, crashes or loses their
  connection (decision 4). For a crash or any other interruption, the
  teacher can **Add time** for one student or **Pause** one student (§6.5).

### 4.4 Answering, saving, reference sheets

- **All questions on one scrolling page** with a question navigator (numbers,
  answered ones filled, "flag for review" toggles), like a paper test. Every
  choice click calls `save_assessment_answer` at once; the navigator shows
  "Saved" or "Saving…". A failed save is retried; after 10 seconds of
  failures a banner says "Not saved: check your connection" and keeps
  retrying. Answers can be changed or cleared until submit.
- **Reference sheets** open from a **Reference** button in the header, as a
  panel **inside the full-screen element**, so the page never loses focus or
  full screen and nothing counts as leaving. Each sheet has zoom (buttons,
  trackpad pinch, two-finger pinch, Ctrl/⌘ +/−) and pan (drag, scroll,
  arrow keys). Opening one is logged (`reference_opened`) for the teacher's
  timeline, never alerted (assessments; not logged in reviews yet).
  - **As built (phase 1, live 2026-12-06):** the sheets are **drawn in code** (SVG) from data
    transcribed from the teacher's classroom sheets
    (`docs/reference-sheets/sources/`), matching their values and layout,
    with the teacher's listed corrections. Data and registry:
    `lib/reference-sheets/` (`registry.ts` lists the ids, titles and order);
    drawings and the panel: `app/ui/reference-sheets/`. Starting set:
    periodic table, electronegativity, polyatomic ions, activity series,
    solubility chart. Teacher uploads are later (decision 8).
  - The panel is rendered in the page itself, never in a portal (Safari
    hides anything outside the full-screen element). Pinch and Ctrl/⌘ +/−
    are caught in the panel so they zoom the sheet, not the page. Esc still
    leaves full screen (a browser rule), so the panel says to use Close.
  - Only sheets the assignment or assessment allows are listed. The sheets
    ship with the app, so "allowed" controls what the page offers, not what
    a determined student could find elsewhere.
  - Reviews: `assignments.reference_sheet_ids` (migration 20), set with
    `set_assignment_reference_sheets` from the "Reference sheets allowed"
    checkboxes when assigning and on the assignment page (any time while
    live; default none). The teacher's "Preview as a student" link on an
    assignment opens the review preview with that assignment's sheets.
- Copy protection as in practice integrity §4.7 (logged as `copy_blocked`).

### 4.5 Leaving

**Since Dec 28, 2026 (decision 3 changed): leaving locks the student out until
a teacher lets them back in.** A switch per quiz or test, "Lock students out if
they leave", on by default, also in a class's defaults.

- **Locks at once:** another tab, the page closed or left, the attempt opened
  again on any device. Back within 5 seconds (a reload) isn't leaving, 3 times an
  attempt. A page kept in front while it loads may take up to 15 seconds more;
  one hidden as it loads opens nothing until they look at it. The full screen step
  after opening it again waits 30 seconds (60 in the Mac app), then locks;
  in the Mac app also another app, the Mac asleep, another user, its lock ended.
- **One 5-second return per attempt:** something else takes the keyboard while
  the test is still on screen, or full screen closes. The questions are covered
  meanwhile, with a count. The second time locks at once.
- **Never leaving:** reference sheets, the calculator, a lost connection by itself, and anything during a teacher's pause except
  closing the page.
- **Choosing a file** covers the questions until the file's window closes, and is
  logged. That window never hides the page on a computer, so a hidden page then is
  another tab, and locks at once.
- **Esc on our own panel** (calculator, sheet, Help, Submit) closes full screen as
  well: they go back to full screen, any number of times. Logged, not counted.
- **Locked out** is its own state on the attempt (`locked_at`), not a pause. The
  database gives no questions and takes no answers, except ones given before the
  lock. One the connection held up may still fill a question with no saved answer,
  never replace one; the teacher sees "Came in late" beside it. The page removes the questions
  as it locks, shows the number of answers the server has, and names any it doesn't.
- **The clock never stops.** At the deadline the saved answers are handed in.
  Add time (§6.5) gives time back.
- **Let back in:** anyone who may grade in the class, one student or everyone
  waiting, from the live view, its pop-out or Home; only once the student is
  back on the page. It covers that one departure.
- **One departure, one alert, one count**, however many ways it's reported.
- The Mac app: the page asks it to lock before the clock starts and again after
  being let in, and to unlock however the attempt ends, and on any page with no
  attempt open (`lib/mac-app-lock.ts`). Its menu and links are put away from Start
  until it's over.
  What the app says is never proof for the server.
- Not in practice, homework, lessons or "Retake for practice".

With the switch off, and before that date, leaving is only logged and alerts:

The practice detector reports `left` (with its reason: `tab_hidden`,
`window_blur`, `fullscreen_exit`, `page_left`) and, on return, `returned`
with the seconds away. Unlike practice, **nothing is voided**. On return the
page needs full screen again ("Return to full screen to continue") and says:
"You left the quiz. Your teacher has been notified." The clock didn't stop.

### 4.6 Crashes and resuming

Answers are saved per click, so a crash loses at most the click in flight.
Coming back (same or another device, any time before the deadline), where leaving locks:
the page says to speak with the teacher, who lets them back in (§4.5).
Otherwise:
**Resume** → full screen → `start_assessment_attempt` returns the same
attempt with its paper, saved answers, flags and `deadline_at`. The page logs
`resumed`, and the teacher sees the gap as a departure ("connection lost
10:14–10:17, resumed").

Two tabs: the second one's saves still work (every save names the item, so
there's nothing to merge), and the teacher sees two `resumed` events. That's
enough; a "one tab wins" scheme like the lab's isn't needed.

### 4.7 Submitting

- **Submit** shows a check ("3 questions unanswered, 2 flagged. Submit
  anyway?"), then calls `submit_assessment_attempt`, which grades in the same
  transaction (§7.1). The page leaves full screen and shows "Submitted",
  plus the score if released immediately.
- **Time runs out:** at 0:00 the page asks the server, and submits once the
  server says the time is up too. Until it answers, the paper takes no more
  answers and nothing is handed in; if there's time left after all, the
  student goes on. If the last answers take a while to save, it asks again before
  handing in, in case the teacher has added time meanwhile. On a very slow connection a late reply still counts, so the
  student always gets to their result. Then it shows
  "Time's up: your answers were submitted." If the browser is closed or
  offline, the server closes it anyway (§7.2), so an attempt never stays open
  past its deadline.
- **Late saves:** a save that arrives after `deadline_at` is rejected, except
  within a **10-second grace** for a click made before the deadline whose
  request was still in flight (the save carries the click's `client_at`; the
  grace window, not that timestamp, is what's trusted).

## 5. Live teacher dashboard

### 5.1 Layout

`/assessments/assignments/[id]/live`: meant to stay open on the teacher's
screen during the sitting.

- **Header:** assessment, class, window, "Ends in 23:41" for the class's
  standard deadline, and counts: Not started · In progress · Submitted.
- **Students table**, one row each:
  - name;
  - status: Not started / In progress / Away (left and not back) /
    Connection lost (§5.4) / Paused (§6.5) / Submitted / Submitted by timer;
  - time remaining (live countdown from `deadline_at`; extra time shown as
    "+15 min");
  - answered (`12 / 20`);
  - departures (count, red when > 0);
  - actions: **Add time**, **View timeline**.
  - Above everything, in red: who is **waiting to get back in** (§4.5), how
    they left, how long they've waited and their time left, with **Let back in**
    for one and for all. The same box is in the pop-out and on Home.
  - Default sort: **"Needs a look" first** (Away, Connection lost,
    Paused), with a count at the top ("2 need a look"), then everyone else
    by name (decision 11).
- **Departure log** (side panel): newest first, one line each: "10:14:03
  Maya Chen left (switched tab), back after 0:12". Clicking a student
  filters it.
- **Alerts:** a departure turns the row red, puts a toast at the top
  ("Maya Chen left the quiz: switched tab"), and plays an optional chime
  (off by default, teacher's choice remembered on the device). Toasts stack
  and fade; the log keeps everything.
- **When the live view isn't the window the teacher is in** (decision 12;
  a page can't bring itself to the front): a desktop notification (clicking
  it focuses the live view), a **Pop out** mini live view that stays on top
  (Document Picture-in-Picture; Chrome and Edge, hidden elsewhere), and the
  tab title and icon turning red with a count until the tab is visible
  again. An open pop-out counts as looking: no desktop notification then.
  Turning alerts on: decision 15. No projector view (decision 14).

### 5.2 What counts as an alert

`left` (any reason) and "connection lost" alert. `returned`, `resumed`,
`reference_opened`, `copy_blocked` and `page_modified` go in the timeline
without a toast. (Copy attempts could alert too; noise risk is high, so not
by default.)

### 5.3 How "immediate" works: Realtime Broadcast, with polling as a backstop

- **Recommended: Supabase Realtime Broadcast from the database.** An
  `AFTER INSERT` trigger on `assessment_events` calls
  `realtime.send(payload, kind, 'assessment:' || assignment_id, true)`
  (a private channel). The teacher's page subscribes to that channel with
  their session. Authorization is a `SELECT` policy on `realtime.messages`
  allowing a topic only to the class's teacher (an RLS helper,
  `private.can_watch_assessment(topic)`). Typical latency: well under a
  second. The payload carries only ids, the kind, the reason and the server
  time; the page already has the names.
- **Why not Postgres Changes** (subscribing to table inserts): it runs an
  RLS check per subscriber per row and is the slower, less scalable Realtime
  mode; Supabase recommends Broadcast for this.
- **Why not polling alone:** every 5 seconds is up to 5 seconds late and
  ~12 requests a minute per open dashboard; every second is wasteful.
  Polling stays as the **backstop**: the page reloads the full state
  (`get_assessment_live`) every 20 seconds, and at once when the Realtime
  connection reconnects, so a missed message is never missing for long.
- **Cost:** this is the first use of Realtime in the project (§5.3.1 says
  who can receive what). It needs
  Realtime enabled with private channels only, the `realtime.messages`
  policy (a new kind of object for the catalog test), and the client
  subscription. Supabase's free tier limits (200 concurrent connections,
  2 million messages a month) are far above a class's use: about one
  message per event.

### 5.3.1 Who can receive the alerts

A departure alert names a student, so it must reach **only the teacher of
that student's class** (decision 2). Realtime enforces this in four layers:

1. **Private channels only.** In the project's Realtime settings, "Allow
   public access" is turned **off**, so a client can't join any channel
   without passing an authorization check. The teacher's page joins
   `supabase.channel('assessment:<assignment id>', { config: { private: true } })`
   with their own session (no other key).
2. **Joining is checked by RLS on `realtime.messages`.** When a client joins
   a private channel, Realtime runs a `SELECT` against `realtime.messages`
   as that user (their JWT, role `authenticated`), with the channel's topic
   available as `realtime.topic()`. The migration adds one policy:

   ```sql
   create policy assessment_alerts_class_teacher on realtime.messages
     for select to authenticated
     using (
       realtime.messages.extension = 'broadcast'
       and private.can_watch_assessment((select realtime.topic()))
     );
   ```

   `private.can_watch_assessment(p_topic text)` is an RLS helper (`STABLE
   SECURITY DEFINER`, `search_path = ''`, executable by `authenticated`
   only). It returns true only when the topic is exactly
   `assessment:<uuid>` (checked with a regular expression before the cast,
   so a malformed topic is simply false) **and** that assessment assignment
   belongs to a class whose `teacher_id` is the caller (`auth.uid()`).
   Everyone else is refused the join: students (including the student
   being watched), teachers of other classes, and admins, who never watch a
   sitting.
3. **Nobody can send on the channel from a browser.** There is **no
   `INSERT` policy** on `realtime.messages`, and sending a broadcast on a
   private channel needs one. So a student (or anyone) can't fake an
   alert, or spam the teacher's dashboard. Only the database sends: the
   `AFTER INSERT` trigger on `assessment_events` runs `realtime.send(…)`
   inside a `SECURITY DEFINER` function, after the event has passed every
   RPC check (ownership, attempt in progress, kind).
4. **The payload carries the minimum:** attempt id, student id, kind,
   reason, server time. No names, answers or scores. The dashboard looks up
   names it already loaded, and the 20-second refresh re-reads everything
   through the normal RLS on the assessment tables.

**Limits of the check:** authorization happens when the channel is joined
(and again when the session's token is refreshed), not for every message.
A teacher whose class changes hands mid-sitting keeps receiving until their
page reconnects or their token refreshes (an hour at most). Removing a
**student** from the class doesn't matter here: the alerts are about the
sitting, and the student stops generating them once removed.

**Tests:** the embedded test database gets a stand-in for the parts of the
`realtime` schema the migration uses (`realtime.messages`,
`realtime.topic()`, `realtime.send()`), as it already has for `auth`. DB
tests check the helper for the class teacher (true), another teacher, the
student, an admin and malformed topics (false), and the catalog test
checks that `realtime.messages` has the one `SELECT` policy and no
`INSERT` policy.

### 5.4 Heartbeats and "connection lost"

The student's page sends a heartbeat every 20 seconds (folded into the
answer saves when there are any), which updates
`assessment_attempts.last_seen_at`. The dashboard shows **Connection lost**
for an in-progress attempt not seen for 45 seconds, and alerts once. It
clears on the next heartbeat. No event row per heartbeat: one column update.

## 6. Teacher experience

### 6.1 Building an assessment

`/assessments` (a new nav item, "Quizzes & tests", teacher-facing), then
**New assessment**:

- **Name**, **kind** (Quiz or Test: a label for students and reports, no
  rule differences), optional **instructions**.
- **Questions:** pick from the question bank, browsing by objective (the
  existing objective picker and question list), with checkboxes; reorder by
  drag or arrows; set **points** per question (default 1). Only active
  questions can be added. A question used in a started attempt can't be
  removed from that assessment (the paper is already fixed for those
  students), and the bank's existing rule already stops editing an issued
  question.
- **Default settings** (copied to each assignment, §6.2):
  - time limit (minutes, 1–300);
  - shuffle questions (on/off) and shuffle choices (on/off);
  - allowed reference sheets (checkboxes from the registry);
  - **when students see results** (§7.3);
  - attempts: 1 (retakes are per student, §6.6);
  - **which attempt counts after a retake:** highest (default) or latest
    (§6.6).
- **Preview** shows the student's view, with a working timer and sheets,
  nothing saved (like the review preview).
- Status: draft → published (needs at least one question); archive like
  reviews.

### 6.2 Assigning

**Assign** on a published assessment: one or more classes, each with
**opens at** and **closes at** (date and time), and the settings above
(prefilled from the assessment, editable per class). Assigning to several
classes creates one `assessment_assignments` row per class. Settings can be
changed until the window opens; after that, only **closes at** (later) and
per-student time (§6.5), each change audited like deadline changes.

### 6.3 The live dashboard

§5. Linked from the assignment page as **Open live view** during the window.

### 6.4 Results

After the window, the assignment page shows each student's score (points and
percent), time used, departures, and **View paper**: the student's answers
with correct/incorrect, plus the event timeline. Class summary: average,
median, and item analysis (decision 13): per question, the share right and
the most-picked wrong answer, hardest first, plus the share right by
skill.

### 6.5 During the sitting (teacher controls, phase 4)

- **Add time** for one student (for a crash, a fire drill, a nosebleed):
  adds minutes to their `deadline_at` (and to their close-time extension if
  needed), audited. Allowed until their attempt is submitted.
- **Pause student:** stops one student's clock. Their page shows "Your
  teacher paused your quiz" and accepts no answers (saves are rejected
  while paused). **Resume** extends their `deadline_at` by exactly the
  paused time (server clock) and lets them continue. Paused time is
  recorded (`paused_at`, `paused_seconds`), audited, and shown on the
  dashboard ("Paused 3:12"). A paused attempt is never closed by the timer.
- **Submit for student:** ends one student's attempt now (for example, the
  bell rang), audited. Graded like any submit.

### 6.6 Retakes

**Allow another attempt** for one student after they've submitted: creates
a fresh attempt with a new shuffle and a new start-time limit within the
window (or a teacher-set window). **Which attempt counts** is a setting on
the assessment (decision 9), copied to each assignment like the others:

- **Highest** (default): the attempt with the highest score, after
  overrides.
- **Latest:** the most recently submitted attempt, even if lower.
- Whichever counts, the big score on the student's page means the same thing:
  the score that counts, after anything taken off for being late, as in
  Grades. What it was before, and the percent off, are in a line under it. An
  average lists each attempt the same way.

The results page and the student's view show which attempt counts and why
("Your highest score counts").

## 7. Grading and results

### 7.1 Auto-grading, in the database

`submit_assessment_attempt` (and the timer close, §7.2) grades in SQL, in
the same transaction:

- each item: correct when the saved choice equals the question's
  `question_answer_keys.correct_choice_id`; points = the item's copied
  points or 0;
- the attempt: `points_earned`, `points_possible`, `score_percent`
  (numeric(5,2)), written to `assessment_attempt_scores` (one row per
  attempt).

No signed scores are needed (unlike the titration lab): grading is plain SQL
against keys only the definer functions read, so the student has no way to
supply a score. Students can't write any table; the score row is append-only
(a trigger), and the answers freeze at submit (a trigger rejects any change
to an answer once its attempt isn't in progress).

**Teacher overrides** (a question key was wrong, or partial credit): an
append-only `assessment_score_overrides` row (newest wins), like
`grade_overrides`. A **regrade** after fixing a key: phase 4.

### 7.2 Closing expired attempts

An attempt in progress (and not paused) past `deadline_at + 10 s` is closed as
`submitted_by_timer` and graded with its saved answers. This runs:

- lazily, at the start of every assessment RPC that touches that
  assignment (start, save, live view, results), with an advisory lock so it
  runs once;
- and from a Vercel cron route every minute during open windows
  (`/api/assessments/close-expired`, calling an RPC that only closes expired
  attempts), so the dashboard and grades don't wait for someone to look.

### 7.3 Releasing results

A setting per assignment, `results_release`:

| Value | Student sees the score | Student sees answers (right/wrong, correct choice) |
|---|---|---|
| `on_submit` | right after submitting | only if "show answers" is on |
| `after_close` (**default**) | once the window closes (and every extended deadline has passed) | only if "show answers" is on |
| `manual` | when the teacher clicks **Release results** | only if "show answers" is on |

"Show answers" is a separate on/off (default **off**, so questions can be
reused). Release is enforced in SQL: `get_assessment_result` returns the
score and answers only when `private.results_released(attempt)` is true, and
the students' `SELECT` policy on the score table has the same condition.
Answer keys stay teacher-only; correct choices reach students only through
that RPC, after release, with "show answers" on.

### 7.4 The score so far, while the teacher is grading

A paper with answers its teacher grades (written, on paper, files) isn't released until every one has its
points. Until then the student sees a **score so far**, whenever §7.3 already allows a score
(Dec 29, 2026; `lib/score-so-far.ts`, `app/ui/score-so-far.tsx`):

- Points only, out of the questions that score themselves: "36 of 40 points". Never a percent or a letter.
  With only hand-graded questions there is none.
- Which questions wait and what they're worth. Points already given on them, right answers and "Practice
  what you missed" stay hidden until the paper is finished.
- It never counts in the class grade, the trend or "What if".
- Each attempt has its own. An earlier finished score that counts stays on top, and Home calls it "your score
  now", not final. When the average counts, finished attempts stay in view and the average waits for the grading.
- Once every attempt is graded, the page's score is the one that counts, the same in Grades. It's "Your score" while
  another attempt is still offered, and "Your final score" once none is left or the test has closed. An average has the
  attempts it's made of listed under it. The average is only ever the teacher's own choice: the highest counts unless
  they change it.
- Home and News say part of a score, or the final score, is ready, and never the number.
- Observers see the same in Grades, with nothing to open.

`private.results_out(attempt)` is §7.3's setting alone; `private.results_released(attempt)` is that and
nothing left to grade. Everything that needs a final score keeps asking the second one. Only
`private.score_so_far(attempt)` asks the first.

## 8. Accommodations: extra time

- **Stored as a multiplier** (decision 6): **1.5×** or **2×** (the
  roster offers those two; the database allows 1.00–3.00 in steps of 0.25,
  so other plans fit without a migration). 1.00 means none.
- **Standing per student, per class**, set on the class roster. It applies
  to every assessment in that class; the start page and dashboard show it
  ("1.5× time").
- **Per-assignment override** for one student: a different multiplier, or
  1.00.
- At start, the student's time limit is `ceil(time_limit × multiplier)`
  minutes, and the close time is extended by the same extra minutes, so a
  student with 1.5× who starts on time can always use all of it. Because
  it's a multiplier, it stays right when the teacher changes an assignment's
  time limit before it opens.
- A change after the student started applies through **Add time** (§6.5),
  audited; the multiplier itself never rewrites a running deadline.
- Only the teacher sees why; students see their own time, not the reason.

## 9. Database changes (for review; no migration yet)

### 9.1 New tables

All with RLS on, `SELECT` policies only, written only by RPCs; composite
foreign keys carry `teacher_id`/`student_id` as elsewhere.

| Table | Columns (main) | Notes |
|---|---|---|
| `assessments` | `id`, `teacher_id`, `title`, `kind` (`quiz`/`test`), `instructions`, `status` (`draft`/`published`), `archived_at`, default settings (including `attempt_counts`, default `highest`) | Like `reviews` |
| `assessment_questions` | `assessment_id`, `question_id`, `teacher_id`, `position`, `points` | (question_id, teacher_id) → `questions`; only active questions; unique (assessment_id, question_id) |
| `assessment_assignments` | `id`, `assessment_id`, `class_id`, `teacher_id`, `opens_at`, `closes_at`, `time_limit_minutes`, `shuffle_questions`, `shuffle_choices`, `reference_sheet_ids text[]`, `results_release`, `show_answers`, `attempt_counts` (`highest`/`latest`), `results_released_at`, `archived_at` | Check `opens_at < closes_at`; sheet ids match `^[a-z0-9-]{1,40}$` (the app checks them against the registry) |
| `assessment_assignment_changes` | `id`, `assignment_id`, `student_id` (nullable), `kind`, `before`, `after`, `changed_by`, `changed_at` | Append-only audit: close time, added time, submit for student, release |
| `student_accommodations` | `class_id`, `student_id`, `teacher_id`, `time_multiplier numeric(3,2)`, `updated_at` | Standing per class (§8); check 1.00–3.00 in steps of 0.25; history in the audit table |
| `assessment_student_settings` | `assignment_id`, `student_id`, `time_multiplier` (nullable = use the standing one), `attempts_allowed` | Per-assignment override and retakes |
| `assessment_attempts` | `id`, `assignment_id`, `student_id`, `attempt_number`, `status` (`in_progress`/`submitted`/`submitted_by_timer`/`submitted_by_teacher`), `started_at`, `deadline_at`, `paused_at`, `paused_seconds`, `submitted_at`, `last_seen_at` | Unique (assignment_id, student_id, attempt_number); at most one in progress; `deadline_at` only moves later |
| `assessment_attempt_items` | `attempt_id`, `student_id`, `position`, `question_id`, `choice_order uuid[]`, `points` | The fixed paper; append-only |
| `assessment_answers` | `attempt_id`, `student_id`, `question_id`, `choice_id` (nullable = cleared), `flagged`, `saved_at` | One current row per item; updated only by `save_assessment_answer`, frozen at submit (trigger) |
| `assessment_events` | `id`, `attempt_id`, `assignment_id`, `student_id`, `kind`, `occurred_at` (server), `client_at`, `detail` jsonb (≤ 1 KB) | Append-only; kinds below; the Broadcast trigger lives here |
| `assessment_attempt_scores` | `attempt_id` PK, `points_earned`, `points_possible`, `score_percent`, `item_results jsonb`, `graded_at` | Append-only |
| `assessment_score_overrides` | `id`, `attempt_id`, `teacher_id`, `score_percent`, `note`, `created_at` | Append-only; newest wins |

Event kinds (`assessment_event_kind`): `started`, `resumed`, `answered`
(`question_id`, cleared or not; the history of changes), `left`
(`reason`), `returned` (`seconds_away`), `connection_lost` (written by the
dashboard's check, §5.4), `reference_opened` (`sheet_id`), `copy_blocked`,
`page_modified`, `fullscreen_unavailable`, `submitted` (`by`: student,
timer, teacher), `time_added`, `paused`, `unpaused` (`seconds`).

### 9.2 RPCs

Student: `start_assessment_attempt`, `save_assessment_answer`
(also the heartbeat), `record_assessment_event` (through a Route Handler for
`keepalive`), `submit_assessment_attempt`, `get_assessment_result`.

Teacher: `create_assessment`, `update_assessment`,
`set_assessment_questions`, `publish_assessment` / `unpublish_assessment`,
`archive_assessment` / `unarchive_assessment`, `assign_assessment`,
`update_assessment_assignment`, `set_student_accommodation`,
`add_student_time`, `pause_student` / `unpause_student`,
`submit_for_student`, `allow_another_attempt`,
`release_assessment_results`, `get_assessment_live`.

System: `close_expired_assessment_attempts` (cron; closes and grades only).

### 9.3 Reads

- Students read their own attempts, answers and events; their score only
  when released (§7.3). Never `question_answer_keys` (unchanged).
- Teachers read everything for assignments in their classes, through an RLS
  helper like `is_class_teacher`.
- The question text a student sees comes from `start_assessment_attempt`'s
  payload (the paper, in its order, without keys), not from direct table
  reads, as with practice cards.

## 10. Build plan

| Phase | What | Database |
|---|---|---|
| 1. Reference sheets: **done, live 2026-12-06** | Registry, images (licensed or drawn), the zoomable in-page viewer; available in **reviews** first (the roadmap asks for both), with a per-assignment "allowed sheets" setting. Proves "opening a sheet isn't leaving" on the existing practice page. | One column on `assignments` (allowed sheet ids) |
| 2. Assessments core | Tables, build/assign screens, student sitting (full screen, timer, saves, resume, submit, auto-submit, sheets), SQL grading, cron close, results with release rules, preview | Migration A (tables, RPCs, RLS) |
| 3. Live dashboard | Realtime Broadcast trigger and `realtime.messages` policy, heartbeats, the live page with alerts and the departure log; polling backstop | Migration B (trigger, policy, helper) |
| 4. Accommodations and teacher controls | Extra-time multipliers (standing and per assignment), **Add time** and **Pause student** for one student, Submit for student, retakes with "which attempt counts", score overrides, item analysis | Migration C |
| 5. Later | **Numeric-answer questions first** (decision 7), then regrade after a key fix, Canvas passback, teacher-uploaded sheets, question pools ("5 random from objective X") | — |

Each phase ships on its own. Phase 2 without phase 3 is already usable: the
results page shows the departure log after the fact.

Testing follows the existing pattern: DB tests for every RPC rule
(deadlines and grace, release, freezing at submit, shuffles stored once,
teacher-only keys, closing expired attempts, accommodations), the catalog
test's new counts, and browser checks at 1280×800 in Chrome, Safari and
Edge, keyboard-only included.

## 11. Decisions (2026-12-05)

| # | Question | Decision |
|---|---|---|
| 1 | Own tables, or reuse `assignments` / `practice_attempts`? | **Own tables**: approved (§3) |
| 2 | How alerts reach the teacher | **Realtime Broadcast from a database trigger, 20-second polling as a backstop**: approved, with private channels restricted by a `realtime.messages` policy to the class's teacher (§5.3.1) |
| 3 | What leaving does | **Changed Dec 28, 2026: locked out until a teacher lets them back in**, with one 5-second return per attempt; a switch per quiz or test, on by default (§4.5). Before: log and alert only |
| 4 | Does the timer stop while a student is away? | **No**: approved, plus teacher **Add time** and **Pause student** for one student, in the teacher-controls phase (§6.5) |
| 5 | Default result release | **After the window closes, score only; "show answers" off**: approved (§7.3) |
| 6 | Accommodations | **Changed: a time multiplier (1.5×, 2×)**, standing per student per class, overridable per assignment (§8) |
| 7 | Question types | **Multiple choice only**: approved. **Numeric-answer questions are the first thing to add after this** (phase 5), through the question bank |
| 8 | Reference sheets | **A code registry, built first and offered in reviews too**: approved; teacher uploads later |
| 9 | Which attempt counts after a retake | **Changed: a per-assessment setting, highest (default) or latest** (§6.6) |
| 10 | Late-save grace | **10 seconds**: approved (§4.7) |

**Added 2026-12-09** (with the phase 8 plan, `docs/redesign-phase-8-plan.md`):

| # | Question | Decision |
|---|---|---|
| 11 | Live view order | **"Needs a look" first** (away, lost connection, paused), with a count at the top; then everyone else by name (§5.1) |
| 12 | Getting the teacher's attention when the live view isn't the window they're in | A page can't bring itself to the front, so: **desktop notifications** (Notification API; clicking one focuses the live view; a warning on the page if notifications are blocked), a **Pop out** mini live view that stays on top (Document Picture-in-Picture, Chrome and Edge; the button is hidden where unsupported), and the **tab title and icon turning red with a count** until the tab is visible again. No desktop notification while the live view is the focused, visible window or a pop-out is open. Sound stays **off** by default, remembered on the device. Alerts must still arrive promptly while the tab is in the background: timers there are throttled, so the Realtime connection must not depend on a page timer (its heartbeat runs in a Web Worker, and alerts are shown from the message handler) |
| 13 | Results | Per question: the **share right** and the **most-picked wrong answer**, **hardest first**; plus the **share right by skill** (§6.4) |
| 14 | Projector view | **None** |
| 15 | Turning on alerts | The permission prompt only ever opens from a click on **Turn on test alerts**, never on page load. Offered the first time a teacher assigns a test, at the top of the live view while alerts are off, and in teacher settings (**Test alerts**, with **Send a test alert**). After allowing: a test notification and "Did you see it?"; **No** shows how to allow Chrome notifications in the computer's settings (Mac and Windows) and to turn off Focus / Do Not Disturb. If the browser has blocked the site, it shows how to unblock it from the address bar |
