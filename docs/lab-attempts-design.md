# Lab attempts: saving, resuming and integrity: design (for approval)

Status: **approved 2026-12-05, built** (§10 lists the decisions, §11 what
changed while building).
Phase 2 of `docs/labs-dashboard-design.md` ("Save attempt records … to
Supabase. Unlocks Continue, Your attempts, View report"). The migration is
written but **not applied anywhere** until the user has reviewed it.

## 1. What this adds

1. **Every lab attempt is saved.** One row per attempt (student, lab, mode,
   start and end, status), plus its event log, trial data, answers and, for
   guided attempts, its score: everything the titration lab's attempt record
   holds today (`lib/labs/titration/attempt.ts`).
2. **Resume.** A student who leaves mid-lab, or whose browser closes, comes
   back to the same attempt at the point of its last save (at most about 10
   seconds earlier), with the bench as they left it.
3. **The server owns the unknown and the score.** The server chooses the
   unknown concentration and stores it where the student can't read it until
   hand-in. The score the database stores is computed on the server by the
   existing scoring module (`lib/labs/titration/scoring.ts`), never sent by
   the browser.
4. **Read access.** Students see only their own attempts; teachers see the
   attempts of students in their classes. Free play attempts are saved but
   never scored.
5. **A place for lab assignments.** Each attempt has an empty link for the
   lab assignment it belongs to, filled in phase 3.

What this does **not** add: lab assignments, due dates, which attempt counts
for a grade, Canvas passback, the teacher's "Might need help" flags (all
phase 3–4), or the Labs pages themselves (phase 1).

## 2. Limits (read this first)

- **The browser has to know the unknown.** The lab draws the flask turning
  pink at the right drop, and in free play draws bromothymol blue and methyl
  orange across their pH ranges. That needs the concentration, so the
  browser gets it when the lab starts. A determined student can always dig
  it out of the page's memory. The server can keep it out of the obvious
  places (no readable table, no labeled field, no debug hooks; §5.1). It
  can't make it secret from the browser that runs the simulation.
- **The event log is reported by the browser.** The server can't see the
  bench. It can stamp each batch with its own clock, enforce order, reject
  impossible events and flag implausible runs. A student who writes their
  own requests can still send a fabricated "perfect" log, the same way the
  practice integrity design accepts that detection runs in the browser
  (`docs/practice-integrity-design.md` §2).
- **What the server does guarantee:** the student can't choose or change the
  unknown; accuracy and endpoints are judged against the server's value; the
  stored score is exactly what the scoring module gives for the saved record;
  and a handed-in attempt can't be changed.
- **Today, before any of this, the lab gives the unknown away.**
  `window.__labState` holds the attempt record, including
  `header.unknown.concentrationM`, on every visit. Adding `?dev=1` to the
  address opens the test panel for anyone, in production. The panel shows
  the HCl concentration and pH, sets the NaOH added, and jumps to any step
  with careful-student readings filled in. Both must be closed before
  attempts are saved (§8, items 1–2).

## 3. Database changes

One new migration, `…_mastery_lab_lab_attempts.sql`. Existing migrations
are untouched. Conventions follow `docs/database-design.md`:

- writes only through `SECURITY DEFINER` RPCs;
- RLS with `SELECT` policies only;
- `ON DELETE RESTRICT`;
- composite foreign keys that carry `student_id`;
- server clocks (`clock_timestamp()`);
- append-only logs.

### 3.1 Types

| Type | Values |
|---|---|
| `lab_mode` | `guided`, `free_play` |
| `lab_attempt_status` | `in_progress`, `handed_in`, `abandoned` |

### 3.2 New tables

| Table | Columns | Notes |
|---|---|---|
| `lab_attempts` | `id`, `student_id`, `student_role` (= `'student'`), `lab_id` text, `lab_version` text, `mode` `lab_mode`, `status` `lab_attempt_status`, `started_at`, `last_saved_at`, `ended_at` (null while in progress), `revision` integer, `last_event_seq` integer, `trials` jsonb, `answers` jsonb, `resume_state` jsonb, `assignment_id` uuid (null; §7), `class_id` uuid (null; §7) | `(student_id, student_role)` → `user_roles`. Unique `(id, student_id)` as a composite foreign-key target. **At most one `in_progress` attempt per (student, lab, mode)** (partial unique index), so free play never abandons a guided attempt. `lab_id` is the lab registry's id (`titration`), checked against `^[a-z][a-z0-9-]{1,40}$`: labs are defined in code (phase 1), so there's no labs table. |
| `lab_attempt_events` | `attempt_id`, `student_id`, `seq`, `type` text, `detail` jsonb, `client_at` timestamptz, `received_at` timestamptz | PK `(attempt_id, seq)`. `(attempt_id, student_id)` → `lab_attempts`. Append-only. `seq` runs 1, 2, 3 … with no gaps (insert trigger), matching `LabEvent.seq`. `type` matches `^[a-z_]{1,40}$`; `detail` ≤ 2 KB; at most 3,000 events per attempt. `received_at` is the server clock at the save that brought it; `client_at` is the browser's `LabEvent.at`, kept for the timeline but never trusted. |
| `lab_attempt_secrets` | `attempt_id` PK, `student_id`, `concentration_m` numeric(4,3), `seed` integer, `created_at` | `(attempt_id, student_id)` → `lab_attempts`. Written once by `start_lab_attempt`; never changed. Readable by the student **only once the attempt is handed in** (§3.5). |
| `lab_attempt_scores` | `attempt_id` PK, `student_id`, `scoring_version` text, `total` numeric(4,1), `areas` jsonb, `key_id` integer, `scored_at` | Guided, handed-in attempts only (trigger). Written once, by `record_lab_score` with a valid server signature (§5.2). `areas` is `Score.areas` as the module returns it, including the plain-language reasons. |
| `private.lab_signing_keys` | `id`, `secret` bytea, `created_at`, `retired_at` | In `private`; no API role can read it. Holds the key that proves a score came from the app's server (§5.2). |

**Why the events get their own table** (and trials, answers and the resume
state don't): events are appended for the whole attempt and will be counted
across a class (phase 4's "Common mistakes" groups `reading_rejected`
reasons, overshoots and so on). Trials, answers and the resume state are
small documents that are replaced on each save while the attempt is in
progress, then frozen.

**Why the unknown and the score are separate tables:** each has different
read rules from the attempt (the unknown is hidden until hand-in) and a
different writer (the score comes only from the app's server). Separate
tables keep those rules to plain row policies.

### 3.3 Status and what can change

| Status | How it's reached | What can change |
|---|---|---|
| `in_progress` | `start_lab_attempt` | Events are appended; `trials`, `answers`, `resume_state`, `revision`, `last_saved_at` are replaced by `save_lab_progress` |
| `handed_in` | `hand_in_lab_attempt`: guided from the results sheet; free play from **Finish** (§6) | Nothing, except adding its one score row (guided) |
| `abandoned` | `start_lab_attempt` with "start a new attempt instead" (§4.4) | Nothing |

`ended_at` is set with the status change, from the server clock. A trigger
rejects any change to a `handed_in` or `abandoned` attempt, and any event,
score or secret that doesn't fit its attempt's status and mode (backstops,
as in the existing schema).

### 3.4 RPCs (student)

| RPC | What it does |
|---|---|
| `start_lab_attempt(lab_id, mode, start_new boolean default false, assignment_id uuid default null) → jsonb` | Requires the student role. `assignment_id` must be null in phase 2 (§7). If the student has an attempt `in_progress` for this lab **in this mode** and `start_new` is false, returns it (resume). If `start_new` is true, first marks it `abandoned`. An attempt in the other mode is never touched. Otherwise creates one: the server draws the unknown (§5.1), writes `lab_attempt_secrets`, and returns `{attempt_id, mode, status, started_at, sim, saved}`. `sim` is what the simulation needs (§5.1); `saved` is `{last_event_seq, revision, trials, answers, resume_state}`, empty for a new attempt. |
| `save_lab_progress(attempt_id, revision, events jsonb, trials jsonb, answers jsonb, resume_state jsonb) → jsonb` | Own attempt, `in_progress`, and `revision` equal to the stored one (otherwise rejected as "open somewhere else", §4.3). Appends the events (their `seq` must continue from `last_event_seq`; an event already saved with the same `seq` and the same content is skipped, so a retried save is harmless; different content is rejected). Rejects `test_jump` events (§8 item 2). Replaces the documents, bumps `revision`, sets `last_saved_at`. Returns `{revision, last_event_seq}`. Size caps as in §3.2, plus `resume_state` ≤ 16 KB and `answers` ≤ 4 KB. |
| `hand_in_lab_attempt(attempt_id, revision, events, trials, answers) → jsonb` | A final save, then `handed_in` and `ended_at`. Returns the whole record **including the unknown** (it's handed in now): exactly what the scoring module needs. |
| `record_lab_score(attempt_id, scoring_version, score_text text, key_id, signature) → void` | Own attempt, guided, `handed_in`, not yet scored. Checks `signature = hmac(attempt_id ‖ scoring_version ‖ score_text, key)` for a non-retired key (`pgcrypto`'s `hmac`), then stores the parsed score. Anyone can call it, but only the app's server can produce a valid signature (§5.2). |
| `get_lab_attempt(attempt_id) → jsonb` | The attempt as the caller may see it (own, or a teacher's student): header, events, trials, answers, score if any, and the unknown only once handed in. For the report and the teacher's timeline; plain `SELECT`s through RLS would work too, this just saves round trips. |

No teacher write RPCs in phase 2. Teacher Preview isn't saved
(dashboard design: "Preview, not saved").

### 3.5 Row-level security

| Table | Student | Teacher | Admin |
|---|---|---|---|
| `lab_attempts`, `lab_attempt_events` | own, regardless of enrollment | attempts of students in their classes (below) | — |
| `lab_attempt_scores` | own | same as above | — |
| `lab_attempt_secrets` | own, **only when the attempt is `handed_in`** | same as above, any status | — |
| `private.lab_signing_keys` | — (no grants) | — | — |

**"Students in their classes"** in phase 2, when attempts aren't tied to a
class: the student has an **active** enrollment in one of the teacher's
classes. A new helper, `private.teaches_student(student_id)`, follows the
existing `private.is_class_teacher` pattern. With "ever enrolled", the rule
the `profiles` policy uses, a teacher would keep seeing a student's lab work
for other teachers' classes years later (decision 3). In phase 3, an attempt
linked to an assignment is also visible to that assignment's teacher,
whatever the enrollment.

**Free play** attempts are saved and visible like guided ones; they just
never get a score row (trigger: score requires `mode = 'guided'`).

### 3.6 Grants and the catalog test

`authenticated` gets `SELECT` on the four public tables and `EXECUTE` on the
five RPCs; nothing for `anon` or `service_role`. `catalog.test.mjs`'s
allowlists (tables with RLS, grants, functions) grow accordingly. The app
**still never uses the service-role key** (§5.2 is how the score is trusted
without it).

## 4. Saving and resuming

### 4.1 What a save holds

- **New events** since the last save (the attempt record's log).
- **`trials`**, the results table's rows and which titres have been
  calculated.
- **`answers`**, the results sheet so far (the draft, so it survives a
  reload).
- **`resume_state`**, the bench as JSON:
  - goggles on;
  - the indicator in the flask;
  - the burette (`fillDrops`, `dispensedDrops`);
  - the flask and waste beaker (`landedDrops`, `wasteDrops`, `sampleIn`);
  - the selected cell;
  - the number of misreads (it picks Salty's next "Are you sure?");
  - and the guide's **step id** and `fired` list.

  It's the test panel's checkpoint (`Saved` in `titration-lab.tsx`) without the
  parts that can't be stored: Salty's queued lines and fix-it tasks hold
  functions, so they aren't saved.

### 4.2 How often

| When | Why |
|---|---|
| Every **10 seconds**, if anything changed | Bounds what an unexpected close can lose |
| **At once** on a step change, a reading recorded or rejected, New trial, and opening the results sheet | The moments a student would hate to repeat |
| **On leaving**: Leave lab, leaving full screen, the tab hidden (`visibilitychange`), the page closing (`pagehide`) | Leaving normally loses nothing |
| **Hand in** | The final save, in the same call |

Saves are sent one at a time; a failed save is retried with the same events
(the server skips ones it already has). The save on `pagehide` uses a
`fetch` with `keepalive: true` (a request the browser finishes after the page
is gone). supabase-js accepts a custom `fetch`, so it's still the normal RPC
with the student's session.

### 4.3 If the browser closes without warning

A crash, a dead battery or a killed browser sends nothing. The student loses
what happened since the last save, **at most about 10 seconds**. Coming
back:

- **The bench** returns to the last save. Anything in motion stops: the
  stopcock comes back closed, swirling stops, a hand action is undone, the
  same as a test-panel jump. Liquid is counted in whole drops, so the
  burette and flask stay in step.
- **Salty** restarts the saved step from its first line, after a short "Welcome
  back! Here's where we were." If its task is already done, the guide moves
  on, as it does today. Restarting by step id, not position, means a script
  edit between visits doesn't land them on the wrong step. If the step no
  longer exists, the lab restarts that trial's setup.
- **The log** keeps what was saved. Events lost in the crash are simply not
  there; a `resumed` event marks the join.
- **Two tabs:** the second tab to save gets "open somewhere else" (the
  `revision` check) and offers to take over, which reloads from the server.
  (Practice solves the same problem differently: `next_card` returns the
  card already on screen. A lab's state is too large to merge, so one tab
  wins.)

### 4.4 Resume or start again

`start_lab_attempt` returns the attempt in progress for that mode unless
the student chooses **Start a new attempt instead** (dashboard design),
which marks it `abandoned`. A student can have one guided and one free play
attempt in progress at the same time. In phase 2 an attempt in progress never times out: a lab can
take more than one class period (decision 4). Phase 3 can close attempts
when an assignment closes.

## 5. The unknown and the score

### 5.1 The server chooses the unknown

`start_lab_attempt` draws the unknown in SQL with the lab's rule (titration:
0.080–0.120 M, 3 decimal places, as `lib/labs/titration/unknown.ts`) and
stores it in `lab_attempt_secrets`. The browser stops calling
`generateUnknown()` for real attempts (it stays for tests and Preview).

- **The student can't choose or reroll it.** Today every page load draws a
  new one. Now it's fixed per attempt, and an attempt in progress always
  comes back.
- **It isn't in any table the student can read** until hand-in, and the
  browser's attempt record no longer carries it in its header.
- **The browser still receives it,** as the simulation parameter `sim`
  (§2, first point). The design doesn't pretend otherwise. Labeling it `sim`
  rather than `concentration` only keeps it out of casual view; it isn't a
  safeguard.
- **Scoring reads the server's copy,** so the browser's copy doesn't affect
  the score, whatever happens to it.

**Cost:** small. One SQL function per lab type
(`private.titration_unknown()`). The rule then lives in SQL and in
`unknown.ts`; a shared test fixture checks they agree on the range and
rounding.

### 5.2 The server computes the score

Hand-in goes through a **Next.js server action**, `handInLabAttempt`:

1. It calls `hand_in_lab_attempt` as the student (their session, as every
   action does today), which freezes the attempt and returns the full record
   with the unknown.
2. It runs `scoreAttempt` from `lib/labs/titration/scoring.ts` on that
   record: the same module, the same tests.
3. It signs the result with the server-only key (environment variable
   `LAB_SCORE_SIGNING_KEY`, never sent to the browser) and calls
   `record_lab_score`.
4. The report shows the stored score.

A student who calls the RPCs directly can hand in, but can't store a score:
they don't have the key. An attempt handed in without a score (step 3 failed,
or the student bypassed the action) is **"scoring"**. The report page's
server code sees that, scores it and stores it, so it heals itself. The
record is frozen, so scoring it later gives the same result.

**What it costs:**

| Cost | Detail |
|---|---|
| A shared secret | The same key in Vercel's environment and in `private.lab_signing_keys`, set through the SQL editor (a new row in database design §3.3, "Privileged exceptions"). Rotation: add a new key, switch the environment variable, retire the old key; scores keep the `key_id` they were signed with. |
| A server round trip at hand-in | Two RPCs and the scoring: well under a second. The report waits for it. |
| A "scoring" state | Usually invisible; the teacher's views must handle a handed-in attempt without a score. |
| `SCORING_VERSION` | A constant in `scoring.ts`, stored with each score. Changing the rubric never changes a stored score; re-scoring old attempts would be an explicit action (not designed here). |
| Event-log plausibility | Not in phase 2. Phase 4's flags can add checks: a hand-in faster than physically possible, readings that don't follow the fills and New trials in the log, sequence oddities. These are flags for the teacher, never automatic zeros. |

**Alternatives considered:**

- **Port the scoring module to SQL**, so `hand_in_lab_attempt` scores
  directly. That fits the "database is the source of truth" model best and
  needs no secret. But it means two implementations of about 350 lines,
  including parsing typed answers with units, significant figures and
  scientific notation. Every rubric change would have to be made twice while
  the rubric is still being tuned. Not recommended now; worth revisiting once
  the rubric is stable.
- **Score on read, store nothing.** No secret and no "scoring" state. But a
  stored score is what keeps grades stable when the rubric changes; without
  one, old scorer versions would have to stay in the code. It also rules out
  class averages in SQL, and phase 4 passback would need it anyway. Not
  recommended.
- **The service-role key** on the server. Simplest, but the database design
  forbids it (§3.3: "The app must never use the service-role key"), and it
  would give the server unlimited rights to fix one value. Rejected.

## 6. Free play

- Saved and resumable like guided.
- It needs an end: **Finish** in the Menu ("Finish free play? You can still
  view your readings."), which calls `hand_in_lab_attempt`. There's no
  results sheet and no score.
- **Its report** shows the readings and results with no points:
  - each trial's readings and titre;
  - how far past the endpoint each trial went;
  - how closely the titres agree, and the concordant mean;
  - the true unknown, revealed on Finish.

  The rubric calls for this report (titration-lab.md); it's built with this
  phase, from `lib/labs/titration/report.ts`.
- Free play never gets a score row; the trigger enforces it.

## 7. Linking to lab assignments later (phase 3)

Phase 2 adds `lab_attempts.assignment_id` and `lab_attempts.class_id`, both
null, with a check that they stay null, and gives `start_lab_attempt` an
`assignment_id` parameter that must be null. Phase 3 then:

- drops the check and adds the composite foreign key `(assignment_id,
  class_id)` to whichever table it chooses (`assignments` or a new
  `lab_assignments`, still open in the dashboard design);
- lets `start_lab_attempt` accept an assignment the student can work on;
- adds the RLS branch "the teacher of the attempt's assignment";
- decides attempts allowed and which attempt counts.

Adding the columns now keeps the table and the RPC signatures unchanged in
phase 3. The project avoids changing RPC signatures; see the note on
`questions_per_attempt` in the practice integrity design.

## 8. Changes to the existing lab code

| # | Change | Where |
|---|---|---|
| 1 | **Test panel and debug hooks off in production.** `?dev=1` only in development builds, and in a teacher's Preview (not saved). `window.__labState` only with the test panel. | `app/ui/labs/titration/titration-lab.tsx` |
| 2 | **No test jumps in saved attempts.** The panel isn't available there (item 1); the server also rejects `test_jump` events. | same; `save_lab_progress` |
| 3 | **Start from the server.** On entering, call `start_lab_attempt`. Use its `attempt_id` (`startAttempt` already takes one) and its `sim` in place of `generateUnknown()`. If `saved` isn't empty, restore it (item 5). | `titration-lab.tsx` |
| 4 | **A save loop** (§4.2): keeps the last saved `seq` and `revision`, batches new events, retries, flushes on leave and `pagehide`, and handles "open somewhere else". | new `app/ui/labs/shell/attempt-sync.ts` |
| 5 | **Resume**: rebuild the bench and the guide from `resume_state`, reusing the test panel's checkpoint restore (`jumpToStep`'s reached-step branch and `store.restore`); add Salty's "Welcome back" line and the `resumed` event. | `titration-lab.tsx`, `salty-script.ts` |
| 6 | **Hand-in through the server action**; the report shows the stored score. The browser no longer calls `scoreAttempt` itself; it waits for the result ("Scoring your lab…"). `endAttempt` is the server's job. | `lab-report.tsx`, `titration-lab.tsx`; new `lib/lab-attempt-actions.ts` |
| 7 | **`SCORING_VERSION`** constant; the module otherwise unchanged (it's already pure and deterministic, so it runs in Node as is). | `lib/labs/titration/scoring.ts` |
| 8 | **The attempt header** takes its times from the server; the browser's clock stays on each event as `client_at` only. The record's `unknown` field is filled only after hand-in. | `lib/labs/titration/attempt.ts` |
| 9 | **Free play Finish** in the Menu (§6). | `titration-lab.tsx` |
| 10 | **"Your progress is saved"** in Leave lab's confirmation becomes true; leaving waits for the flush (briefly) before going. | `titration-lab.tsx` |
| 11 | **The route:** the lab opens a given attempt (`/labs/titration?attempt=…`), tied to phase 1's lab page and **Enter the lab**. | `app/(app)/labs/titration/` |

Items 4 and 6 add files outside the lab folders (`lib/lab-attempt-actions.ts`,
the migration, `supabase/tests/`). The titration lab's scope rule asks for
approval first; this design is that request (decision 6).

## 9. Testing

- **Database** (`supabase/tests/`, a new `lab-attempts.test.mjs`):
  - status transitions and the freeze;
  - one attempt in progress per student and lab;
  - gap-free `seq`, idempotent retries, rejected conflicting retries and
    `test_jump`;
  - the size caps;
  - the `revision` check (two tabs);
  - the unknown hidden until hand-in, then readable;
  - teacher visibility by active enrollment, and isolation between
    teachers;
  - free play never scored;
  - `record_lab_score` with good, wrong, retired and missing signatures;
  - `assignment_id` rejected while phase 3 isn't built.

  Plus the catalog allowlists.
- **Concurrency:** two `start_lab_attempt` calls for the same student and
  lab give one attempt; `save_lab_progress` and `hand_in_lab_attempt` racing
  leave either a clean save then hand-in, or a rejected save.
- **App:**
  - the save loop (batching, retry, flush, revision conflict) with a fake
    RPC;
  - the resume round trip: the bench → `resume_state` → the bench gives the
    same snapshot as before;
  - the server action signs exactly what it scored;
  - the SQL unknown and `unknown.ts` agree (shared fixture).

## 10. Decisions (2026-12-05)

| # | Decision | Outcome |
|---|---|---|
| 1 | How the score is trusted (§5.2) | **Server-signed score**: approved |
| 2 | Test panel and `__labState` in production (§8 items 1–2) | **Development builds and teacher Preview only**: approved, done first as its own commit |
| 3 | Which teachers see an attempt not linked to an assignment (§3.5) | **Active enrollment only**: approved |
| 4 | When an attempt in progress is abandoned (§4.4) | **Only on "Start a new attempt instead"**: approved |
| 5 | How many attempts in progress (§3.2) | **Changed: one per student, per lab, per mode**, so a student can practice in free play without abandoning a guided attempt |
| 6 | Files outside the lab folders (§8) | **Approved**; the migration is shown to the user before it's applied anywhere |
| 7 | Free play's end (§6) | **Finish in the Menu**: approved, plus the **free play report** (readings and results, no points) |

## 11. As built (2026-12-05)

Where the build differs from, or adds to, the sections above:

- **RPC parameters.** `start_lab_attempt` also takes `p_lab_version`.
  `save_lab_progress` and `hand_in_lab_attempt` take `p_revision` and
  `p_tab_id`: a save naming an old revision is refused ("open somewhere
  else") unless it comes from the tab that made the last save, so a reply
  that tab lost doesn't lock it out. Already-saved events sent again are
  skipped if identical and refused if different.
- **Saves go through a route handler**, `POST
  /api/labs/attempts/[attemptId]/save` (as practice events do), not
  supabase-js with a custom `fetch`. It's the same RPC as the student, and
  the page can send it with `keepalive` as it closes.
- **The unknown in the browser.** The attempt record's header keeps the
  simulation's copy in browser memory (the lab needs it anyway, §2). It's
  never saved from the browser; after hand-in the header has the server's.
- **Teachers and admins also hold the student role**, so the database would
  accept their attempts. The page doesn't save their runs: they're previews
  (`labAccess().saves`).
- **Hand-in** is the server action `handInLabAttempt`
  (`lib/lab-attempt-actions.ts`). If its reply is lost and the student tries
  again, `getLabAttempt` fetches the handed-in attempt and scores it if it
  has no score (the self-healing in §5.2). Without `LAB_SCORE_SIGNING_KEY`
  the report still shows the score, but none is stored.
- **Score retry (migration review, 2026-12-05).** A handed-in guided attempt
  whose score wasn't stored (no key yet, a network error) is scored again
  and stored whenever it's loaded through `getLabAttempt`, by the student's
  report or by a teacher. So `record_lab_score` accepts the student **or one
  of their teachers** as the caller; the score is stored as the student's.
  The signature, not the caller, is what vouches for the score. The decision
  is `labScoreFor` in `lib/labs/titration/pending-score.ts`.
- **A saved step that no longer exists** resumes at that trial's first step
  (or the start).
- **Free play's Finish** logs a `finish` event; the Menu then offers "Your
  results".
- **Item 11, built differently (with the Labs pages):** no `?attempt=` link.
  The lab page `/labs/titration` opens the lab at
  `/labs/titration/lab?mode=guided|free`, which resumes that mode's attempt
  in progress; `&new=1` starts a new one instead.
- **The signing key**: `LAB_SCORE_SIGNING_KEY` is `<key id>:<secret in hex>`
  (at least 32 bytes), matching a row in `private.lab_signing_keys`.
- **If the server can't be reached** (or the migration isn't applied), the
  lab runs unsaved and says so at the top of the screen.
