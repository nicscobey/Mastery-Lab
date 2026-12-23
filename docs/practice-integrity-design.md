# Practice loop, integrity, timing and fluency: design (for approval)

Status: **implemented** in migration `20261202120000_mastery_lab_practice_loop_integrity.sql`
(approved 2026-12-01). Differences from the draft, all minor:

- **No new enum value for idle sessions.** An idle session is closed as
  `completed` / `completed_by_student`, and its `session_ended` event records
  `{"reason": "inactive"}`. PostgreSQL can't use a newly added enum value in
  the same transaction, and this leaves the existing check constraint
  untouched.
- **The watch view is split in two:** `student_watch_list` (per-assignment
  events) and `student_speed_flags` (the cross-review fast flag).
- **Legacy timing:** response times are null for cards in sessions that
  *started* before the migration.

**Changed December 23, 2026: full screen is the teacher's choice** (migration
`20270401130000_mastery_lab_practice_full_screen.sql`). Each practice has a
"Full screen" setting, and the class has a default for new practice. Both start
at **Not required**, for practice that already existed too.

- **Not required:** no full screen. Leaving a card (another tab, another
  window) still voids it, and a new question takes its place: "The last one
  doesn't count for or against you." It isn't on the watch list and sends no
  alert. iPhones can practice.
- **Required:** everything below, as before. An iPhone is told before starting,
  on every list that shows the practice, and there is no Start button.

## 1. What this adds

1. **A flashcard loop instead of fixed-length sessions.** Practice is a deck
   that keeps circling back. The server deals **one card at a time** when the
   student asks for the next one, using the rotation rules plus new spacing
   and interleaving rules (§4.1). A **session** is simply one sitting. It ends
   when the student clicks **End session**, or after 30 minutes without
   activity. The teacher's "questions per attempt" setting goes away.
2. **Departure detection.** Where full screen is required, leaving full
   screen, switching tabs, or clicking into another window while a card is on
   screen **voids that card instantly**. A voided card never counts (not
   right, not wrong) and the question comes back later in the loop. Every
   departure is logged.
3. **Copy protection.** Text on the practice page can't be selected, copied,
   cut, dragged or right-clicked. Each blocked attempt is logged.
4. **Server-timed answers.** Each answer records how long the student took,
   measured by the server from when the card was dealt to when the answer
   arrived. Students see their time after each answer and, for a repeat
   question, how it compares with last time.
5. **Fluent.** A new per-objective status above Mastered, earned by answering
   repeat questions correctly at a steady or faster pace. It does **not**
   affect mastery or grades.
6. **Activity log.** A per-session timeline for teachers, like Canvas's quiz
   log.
7. **Students on watch.** A dashboard list of students with departures, blocked
   copy attempts, possible extension activity, or a consistent history of very
   fast answers, with **Details** and **Dismiss**.
8. **Device rule.** Practice that requires full screen is blocked on devices
   that can't do it (iPhones). Laptops, Chromebooks and iPads are fine.

### Decisions this design implements

| Topic | Decision (2026-12-01) |
|---|---|
| Session shape | Continuous loop, one card at a time; a session = one sitting |
| Spacing | A question can't return until at least 5 other cards have been dealt in between |
| Objective mix | Interleave unmastered objectives one card each in turn; every 4th card comes from a mastered objective; all rotate once everything is mastered |
| Session end | **End session**, or automatically after 30 minutes without activity (applied when the student next returns) |
| Leaving during a card | Log it, warn the student, void the card; full screen where the teacher requires it (2026-12-23) |
| Voided answers | Don't count |
| Time limit | None |
| Speed | Shown to students after each answer, compared with their previous time on a repeat; **Fluent** status for steady or improving repeats |
| Fluent rule | Mastered, plus 3 correct repeat answers each no more than 10% slower than the previous correct time on that question. A slower repeat doesn't count but doesn't reset progress; the 3 can be on different questions and needn't be consecutive. |
| Phones | Fine, unless the teacher requires full screen (2026-12-23) |
| Voiding | Instant (no grace period) |
| Watch triggers | Any departure during a card; blocked copy attempts; possible extension activity; a **consistent** history of very fast answers across reviews (≥ 20 answers over ≥ 2 assignments, median ≤ 0.33 × classmates' median, questions with ≥ 5 classmates' answers) |
| Dismiss | Clears the student's current flags for that assignment; new events flag again |
| Event cap | 500 browser-reported events per session |

## 2. Limits (read this first)

- **A web page can't lock the device.** Browsers don't let pages block other
  tabs, windows or apps. Everything here detects and responds; it can't
  prevent. A phone pointed at the screen defeats all of it.
- **Detection runs in the student's browser.** A technically skilled student
  can disable it. The server-side parts can't be bypassed: answers are never
  sent before the student answers, cards are dealt one at a time, and times
  are measured on the server.
- **Extensions can't be detected or disabled reliably.** The page can notice
  some signs of an extension modifying it, but harmless extensions (Grammarly,
  password managers) also do this. It's a signal, never proof.
- **Real lockdown** needs school-managed devices (Chromebook kiosk mode, an
  admin policy blocking extensions) or Safe Exam Browser. Out of scope for the
  MVP.

## 3. Database changes (migration 15)

One new migration, `…_mastery_lab_practice_loop_integrity.sql`. Existing
migrations are untouched. Grading, the mastery rule, replay and finalization
are **unchanged**: timing, fluency and the deck order never enter them.

### 3.1 Changes to existing objects

| Object | Change | Why |
|---|---|---|
| `attempt_items_attempt_question_key` (unique `attempt_id, question_id`) | **Dropped** | In a loop, a question legitimately returns within the same session. Nothing references this key (responses reference the item's identity key). |
| `attempt_end_reason` enum | Adds `inactive` | A session that sat idle for 30 minutes |
| `practice_attempts_status_reason` check | Recreated to also allow `status = 'completed'` with `ended_reason = 'inactive'` | Same |
| `question_responses` | Adds `response_ms integer` (nullable) | Server-measured answer time; null for older responses |
| `assignments.questions_per_attempt` | **Kept but unused.** `create_assignment` and `update_assignment` keep their parameters for compatibility. The app stops asking for it. | Removing a column and changing two signatures isn't worth the churn |
| `private.issue_questions` | Replaced by `private.deal_card` (§4.1); the old function is dropped | One card at a time, with spacing and interleaving |
| `private.attempt_payload` | Content only for answered cards and the current card (§3.4) | No previewing |
| `private.abandon_attempts` | Also logs `session_ended` | Activity log |
| Design doc §4.3 | Updated: the rotation tiers stay; the per-session question count and the "never twice in one attempt" rule are replaced by §4.1 | Documentation |

`attempt_items` and `question_responses` stay append-only. Dealing a card
inserts a new `attempt_items` row at that moment, so `issued_at` **is** the
time the card appeared. Voids are separate rows.

### 3.2 New tables (all append-only, RLS on, `SELECT` policies only)

| Table | Columns | Notes |
|---|---|---|
| `attempt_item_voids` | `attempt_item_id` PK → `attempt_items`, `voided_at`, `reason` | `reason`: `tab_hidden`, `window_blur`, `fullscreen_exit`, `page_left` |
| `practice_events` | `id`, `attempt_id`, `assignment_id`, `student_id`, `class_id`, `attempt_item_id` (nullable), `kind`, `occurred_at` (server clock), `detail` jsonb (≤ 1 KB) | The activity log. Composite foreign keys tie each event to the student's own attempt and card. |
| `watch_dismissals` | `id`, `teacher_id`, `student_id`, `assignment_id` (nullable), `dismissed_at` | `assignment_id` null = the cross-review fast-answer flag |

(The earlier draft's `attempt_item_presentations` table isn't needed: a card
is only dealt when it's shown.)

### 3.3 Event kinds (`practice_event_kind` enum)

| Kind | Written by | Detail |
|---|---|---|
| `session_started` | `start_attempt` (new session) | — |
| `session_resumed` | `start_attempt` (open session) | — |
| `card_dealt` | `next_card` | — |
| `answered` | `submit_response` | `is_correct`, `response_ms` |
| `card_voided` | `record_practice_event` | `reason` |
| `left` | `record_practice_event` | `reason`, `during_card` (bool) |
| `returned` | `record_practice_event` | — |
| `copy_blocked` | `record_practice_event` | `action`: `copy`, `cut`, `select`, `context_menu`, `drag` |
| `page_modified` | `record_practice_event` | Up to 5 tag names of injected elements |
| `fullscreen_unavailable` | `record_practice_event` | Device blocked from practice |
| `session_ended` | `complete_attempt`, `private.abandon_attempts`, inactivity close | `reason` |

### 3.4 RPC changes (47 → 50 public RPCs)

| RPC | Change |
|---|---|
| `start_attempt` | First closes the student's open session if its last activity was more than 30 minutes ago (`completed`, `inactive`, logged). Then returns the open session (`session_resumed`), or creates one (`session_started`). **Deals no cards.** |
| `get_attempt` | Payload change (below). |
| **`next_card(attempt_id) → jsonb`** (new) | Student, own in-progress session, practice available. If the session has a current card (dealt, not answered, not voided), returns it unchanged, so a reload doesn't reset its clock and two tabs can't open two cards. Otherwise deals one with `private.deal_card` (§4.1), logs `card_dealt`, and returns `{item_id, objective_id, prompt, choices}` (no answer). |
| `submit_response` | Also rejects voided cards. Stores `response_ms = clock_timestamp() − issued_at`. Logs `answered`. Additionally returns `response_ms`, and `previous_response_ms`: the student's most recent earlier timed response to the same question in the same assignment (null if none). |
| **`record_practice_event(attempt_id, kind, attempt_item_id, detail) → jsonb`** (new) | Student, own in-progress session. Accepts only `left`, `returned`, `copy_blocked`, `page_modified`, `fullscreen_unavailable`. For `left` naming the current card, it also **voids the card** and logs `card_voided`. Returns `{voided: bool}`. Capped at 500 client events per session; extras are dropped and counted. |
| `complete_attempt` | **End session.** Logs `session_ended`. An unanswered current card simply stays unanswered and its question returns later. |
| **`dismiss_watch(student_id, assignment_id) → void`** (new) | Teacher who owns the assignment, or for the cross-review flag (`assignment_id` null) a teacher of any class the student is in. |

**"Last activity"** for the 30-minute rule is the latest of: session start,
card dealt, answer, or any logged event.

**Closing the window** counts as leaving: the browser's `pagehide` signal voids
the current card at once. The browser can't tell a closed window from a
reload, so the session itself isn't ended then. It's closed as `inactive` the
next time the student starts practicing, with `ended_at` set to the **last
activity time** (when they actually left), not to when they came back. Teacher
screens show a session idle for more than 30 minutes as "Inactive since …"
even before that happens.

**Payload (`private.attempt_payload`):** the session's answered cards (with
feedback, as today), voided cards (`{voided: true, void_reason}`, no content),
and the current card if any (content, no answer). Dealt cards are never
withheld once shown, and undealt cards don't exist.

**Locking:** `next_card` and `record_practice_event` take the same locks as
`submit_response` (L1 share, L3 share, then the per-student L5 advisory lock).
So dealing, voiding and answering for one student are serialized. A void and an
answer racing on the same card: whichever commits first wins, and the other
gets a clear error.

### 3.5 RLS and grants

| Table / view | Students | Teachers |
|---|---|---|
| `practice_events`, `attempt_item_voids` | own | their classes |
| `watch_dismissals` | none | own rows |
| `student_objective_fluency` (view) | own | their classes |
| `student_watch_list` (view) | none | their classes |

`authenticated` gets `SELECT` on the new tables and views and `EXECUTE` on the 3
new RPCs. There are no direct writes, same as everything else.

## 4. Rules

### 4.1 Dealing the next card (`private.deal_card`)

Under the L5 lock, for (assignment, student, session):

1. **Choose the objective.**
   - *U* = assigned objectives not currently mastered, *M* = mastered ones
     (from `objective_mastery`).
   - If both are non-empty and this is the session's 4th, 8th, 12th, … card,
     draw from *M*; otherwise draw from *U*. If one group is empty, use the
     other.
   - Within the group, take the objective **least recently dealt in this
     session** (never dealt first); ties go to review order. This gives
     A, B, C, A, B, C … across the group.
2. **Choose the question** in that objective with the existing tiers
   (design §4.3):
   - 0: pending from an earlier session (its latest dealt card was never
     answered);
   - 1: never answered, random;
   - 2: last answer wrong, oldest first;
   - 3: last answer right, oldest first.

   As today, tiers 2–3 are used only once every active question on the
   objective has been answered.
3. **Spacing:** skip any question dealt among the student's **last 5 cards
   for this assignment** (across sessions). Every live objective has at least
   10 active questions (invariant P), so a candidate always exists. As a
   safeguard, if none does, the least recently dealt question is used.
4. **Deal:** insert the `attempt_items` row (next position in the session;
   choice order shuffled unless the question's `shuffle_choices` is off), set
   `first_issued_at` if needed, and re-check that the question is still active
   (L7), as `issue_questions` did.

A voided card's question is unanswered. It isn't "pending" within its own
session, but tier 1 or its last-answer tier brings it back, subject to
spacing.

### 4.2 Response time

`response_ms = clock_timestamp() at submit − attempt_items.issued_at`, using
the server clock only. Network delay adds a little to every answer, about
equally each time, so a student's own comparisons stay fair.

### 4.3 Fluent (view `student_objective_fluency`)

Per (assignment, student, objective):

- A **qualifying repeat** is a correct response with a `response_ms`, where the
  same student's most recent *earlier correct* response to the same question
  in the same assignment also has a `response_ms`, and
  `response_ms ≤ 1.10 × previous`.
- **Fluent** = the objective is currently mastered, **and** there are at least
  3 qualifying repeats.

It's display-only: the student overview, the teacher's progress table and the
gradebook. Grades stay based on mastery.

### 4.4 Students on watch (view `student_watch_list`)

A student is on the list for an assignment when, **since the last dismissal**
for that student and assignment, there is any `card_voided`, `copy_blocked`
or `page_modified` event.

Plus a teacher-wide **consistently fast** flag:

- For each correct answer with a `response_ms` on a question where at least 5
  *other* students have a timed answer:
  `ratio = response_ms ÷ the median of those students' times on that
  question`.
- Flag when the student has **≥ 20** such answers **across ≥ 2
  assignments** with a **median ratio ≤ 0.33**.
- Dismissing hides the flag until the student has 20 more such answers after
  the dismissal that still meet the rule.

Each row carries counts (voided cards, copy attempts, page-modification
events), the fast ratio when flagged, and the latest event time.

### 4.5 Departure detection (browser)

While a card is on screen and unanswered, any of these sends `left` naming the
card, which voids it:

- `visibilitychange` to hidden (switched tab, minimized, locked screen);
- `window` `blur` (clicked into another app or window, or the browser's
  address bar);
- leaving full screen;
- `pagehide` (navigating away or closing; sent with `keepalive`).

**One exception: the reference panel** (added 2026-12-06, with reference
sheets in reviews; `docs/assessments-design.md` §4.4). Esc is the natural
way to close a panel, but in full screen the browser turns it into "leave
full screen". So if the student leaves full screen **while the reference
panel is open** and a card is on screen:

- the card is covered by "You left full screen" with a **Return to full
  screen** button, and nothing is sent yet;
- back in full screen **within 5 seconds**, with **no** `visibilitychange`
  to hidden, `window` `blur` or `pagehide` in between: the card is **not
  voided**. The page logs `left` naming no card, with
  `{ reason: "fullscreen_exit", reference_panel: true, excused: true,
  away_ms }` (so `during_card: false`; it doesn't put the student on the
  watch list). The teacher's activity list shows "Left full screen with a
  reference sheet open and came back N s later. The question still counts";
- otherwise the card is voided as usual: at 5 seconds if they're still out
  of full screen, or at once on a tab change or window blur (reason
  `fullscreen_exit`) or on leaving the page (`page_left`, with `keepalive`).

Every other departure works as above. In full screen, Esc no longer closes
the panel itself (it stays open across the return). The rule is in
`lib/fullscreen-grace.ts`, with tests in `lib/test/fullscreen-grace.test.ts`;
the database side (an item-less `left` voids nothing) is tested in
`supabase/tests/reference-sheets.test.mjs`. Like every check here it's a
deterrent: the 5 seconds are timed by the browser.

Voiding is instant. Departures while feedback or the summary is on screen are
logged with `during_card: false` and void nothing. On return the student sees:
"You left the review, so that question won't count. Your teacher can see this."
Then a new card is dealt.

### 4.6 Full screen and devices

Only for practice whose teacher requires full screen:

- A card is only requested (`next_card`) while the page is in full screen. If
  it isn't, an "Enter full screen to continue" button replaces the card area.
- Devices without the Fullscreen API (e.g. iPhone) can't start it: "Your teacher
  requires full screen for this practice, and iPhones can't do that. Use a
  laptop, Chromebook or iPad." This is logged once as
  `fullscreen_unavailable`.

### 4.7 Copy protection (browser)

On practice pages: `user-select: none`, and `copy`, `cut`, `contextmenu`,
`dragstart` and `selectstart` are blocked on the card. Each blocked action is
logged as `copy_blocked`, at most one per action type per card.

### 4.8 Possible extension activity (browser)

A `MutationObserver` reports elements the app didn't render:

- new children of `<html>` or `<body>` outside the app root;
- custom elements or `<iframe>`s inside the practice area.

Known Next.js and React nodes are ignored. Logged at most once per session as
`page_modified`, with up to 5 tag names. Expect false positives.

## 5. Screens

**Student practice:**
- One card at a time, with **Next card** after the feedback, and **End
  session** at any time.
- A running tally ("This session: 23 answered, 19 right") and overall mastery.
- After each answer: "Answered in 42 s" and, for a repeat, "8 s faster than
  last time" (or "3 s slower").
- The full-screen gate, the phone message and the departure notice.
- **End session** shows a summary: answered, right, voided, mastery now.
- The assignment overview shows **Fluent** badges and past sessions with
  counts.

**Teachers:**
- Assignment settings and the assign form drop "questions per attempt".
- The progress table gets a Fluent count per student, and each student name
  links to their **activity log** (`/assignments/[id]/students/[studentId]`).
- The activity log has one section per session and a Canvas-style timeline:
  time since the session started, clock time, and the event.
  - Card events show the prompt's first line, right or wrong, and the time
    taken.
  - Voided cards are highlighted.
- **Dashboard: Students on watch**, showing student, class, assignment, reasons
  (e.g. "Left 3 cards · 2 copy attempts · possible extension · consistently
  fast (4× class median)") and latest event, with **Details** and **Dismiss**.

## 6. Existing data

- Responses before the migration have no `response_ms`. They're ignored for
  speed, fluency and the fast flag.
- **Sessions open at migration time** may hold pre-issued, unanswered cards
  from the old model. `next_card` deals those first, in position order, before
  dealing new cards. Response times are recorded as null for every card in a
  session that started before the migration. After that they
  continue as a loop.
- `questions_per_attempt` values remain in the table, unused.

## 7. Testing

- **Database suite (embedded Postgres):**
  - one open card at a time;
  - the payload holds no undealt content;
  - spacing (no repeat within 5 cards);
  - interleaving order;
  - every 4th card from a mastered objective;
  - voided cards can't be answered, never count, and their questions return;
  - `response_ms`;
  - 30-minute inactivity close;
  - void and answer race (concurrent sessions);
  - event cap;
  - RLS for students and teachers;
  - fluency cases (qualifying, slower-but-not-reset, unmastered);
  - watch view (each trigger, dismissal, fast-flag thresholds);
  - the privilege catalog (50 RPCs);
  - existing suites updated for one-card dealing.
- **Browser suite:**
  - full-screen gate;
  - blocked phone (emulated device);
  - tab switch and window blur void the card (shown, logged, counted neither
    way, question returns later);
  - copy and right-click blocked and logged;
  - injected element logged;
  - loop through more cards than the pool;
  - speed feedback on repeats;
  - Fluent badge;
  - End session summary;
  - activity log contents;
  - watch list Details and Dismiss.
