# Review: a student's return reaches the live view right away

Branch `live-return`, from `61f4bf8` (release-dec20: every earlier batch
merged). Nic asked: "fix the spec 18 delay so a student's return to full
screen reaches the teacher's live view right away." This is the "Spec 18 is
flaky under heavy load (not fixed)" note in `docs/review/README.md`.

## What was wrong

In spec 18, Lena leaves full screen and comes back. Now and then, under
load, the teacher's row stayed "Away: left full screen" for up to 20
seconds even though the database had saved her "returned" at once and sent
its live message. Spec 21 then failed too (it needs Lena to have
submitted in spec 18).

The cause: **a full refresh that was read before her return, landing after
it.** Just before Lena returns, the teacher comes back to the tab
(`visibilitychange` and `focus`), and each of those starts a full refresh.
The refresh was a Server Action, and Next.js runs Server Actions **one at a
time per page** (`node_modules/next/dist/docs/01-app/02-guides/server-actions.md`,
"Sequential dispatch"), so under load the second refresh queued behind the
first. Her "returned" message arrived and cleared "Away"; then the queued
refresh finished with the older state (still away) and replaced the whole
state, putting her back to "Away". Nothing fixed it until the next
20-second refresh, by which time the 5-second check had failed. The live
message wasn't lost: it was overwritten.

The same could happen with messages that arrive out of order (a late
"left" after its "returned").

## What changed

All in the teacher's live view; nothing for students, no database change.

1. **Messages that arrive while a refresh loads are applied on top of it.**
   A refresh remembers which live messages came while it was loading and
   applies them to what it brings back, so a state read before a return
   can't undo it. An older refresh that finishes after a newer one is
   dropped.
2. **A stale message never changes away or lost.** Each row knows the
   newest event its away/lost state already reflects (from the refresh: that
   student's newest event; from messages: the last left, returned, reloaded
   or connection_lost). A left / returned / reloaded / connection_lost
   message about an older event still goes in "What's happened" (in id
   order) but doesn't change the row.
3. **While anyone is away, refresh every 2.5 seconds.** So even if a
   "returned" message is really lost, her return shows within about 3
   seconds. Only while a working, unpaused student is away; skipped while a
   refresh is already loading; it stops once nobody is away. The 20-second
   refresh, refresh on reconnect and refresh on coming back to the tab are
   unchanged.
4. **The refresh reads straight from the database** (the browser's
   Supabase client with the teacher's own session, the same
   `get_assessment_live` the Server Action called) instead of through a
   Server Action. It no longer waits behind, or holds up, the teacher's
   Add time / Pause / Submit for student clicks. The unused
   `loadLiveState` action is removed.

The message logic moved out of the component into pure functions in
`lib/test-live.ts` (`applyMessage`, `withMessagesSince`, `anyoneAway`,
`AWAY_REFRESH_MS`), so it is unit-tested. `docs/redesign-phase-8-plan.md`
§8b notes the new refresh rule.

## Migrations

None. The database can go live before or after the code (nothing to push).

## Decisions

1. **2.5 seconds while someone is away.** Fast enough for "a couple of
   seconds", cheap (one read per 2.5 s only while a student is away, and
   never two at once). A paused or submitted student who was away doesn't
   trigger it (they don't "need a look").
2. **Per-student guard by event id, not by time.** Event ids come from one
   sequence, and one student's events are sent in order, so "id ≤ the
   newest event this row reflects" means stale. Events other than
   left/returned/reloaded/connection_lost never move the guard, so a late
   "returned" after an "answered" still counts.
3. **A stale "left" still alerts** (toast and notification, once per event
   as before): it was a real departure; only the row's state ignores it.
4. **Departures count:** after a refresh read before a "left", the on-screen
   count can be one short for up to 2.5 seconds (the quick refresh brings
   the database's count). Same as before, just shorter.
5. No change to stored scores, attempts or event logs; nothing students see
   changes.

## Tests

- **Unit** (`lib/test/test-live.test.ts`, 3 new): left then returned; a
  late "left" after her "returned" leaves her Working (and both are in the
  log, newest first); stale vs newer connection_lost; a "returned" after an
  "answered" still counts; another student's messages don't touch her; a
  heartbeat clears lost; paused or submitted away students don't need the
  quick refresh; reload and excused-return handling; a refresh read before
  her return plus the "returned" that came while it loaded shows her
  Working; a refresh read after her return ignores the older "left"; empty
  state.
- **Browser** (spec 18, "a student leaves…"): the teacher's live
  connection now goes through Playwright's `routeWebSocket`; on Lena's last
  return the test **drops her "returned" live message on purpose** and
  still sees "Working" and "Nobody needs a look" within 5 seconds (and
  checks a message really was dropped). With the quick refresh turned off,
  this check fails (run once to prove it: "Received: Away: left full
  screen" after 5 s). Spec 18's other timeouts are unchanged.

## Checks

- Typecheck (`next typegen` + `tsc --noEmit`): clean. Lint: clean.
- Build: passed.
- Unit: 706 passed, 0 failed (12 in `test-live.test.ts`, 3 new).
- DB suite (full): 553 passed, 0 failed (no database change).
- Proof: spec 18 with the quick refresh turned off fails at the new
  "dropped return" check (row still "Away: left full screen" after 5 s).
- Specs 18 + 21 (with the specs they need), 4 runs in a row through the
  lock: 33 passed, 0 failed each time.
- **Full browser suite** (Chromium + WebKit): "Full suite: 471 passed,
  5 failed, 0 flaky, 18 skipped, 3 didn't run". Rerun once
  (`npm run test:e2e -- 15 21 39 41`: 51 passed, 2 failed):
  - 15-test-builder "Periods & dates without a school calendar…" (60 s
    test timeout under load): **passed on rerun** (one-off).
  - 21-tests-controls "a reload isn't leaving…" (60 s test timeout while
    opening the Results page *after* the live-view part, which took about
    1 s): **passed on rerun** (one-off).
  - 39-every-lab titration "start card, Salty…" (two "Acid–base
    titration" headings): **passed on rerun** (one-off).
  - 41-lab-speed titration and density "30+ frames a second": failed both
    times at about 20 frames a second (machine load 4–8, other sessions'
    runs). This branch doesn't touch labs; it needs the quiet-machine rerun
    already planned for spec 41.

## Hand test

Two browsers (or one normal and one private window): the teacher in one,
a student in the other. Assign a quiz that is open now.

1. Teacher: open the quiz's live view. You see "Live" and the student
   "Not started".
2. Student: start the quiz and enter full screen. Teacher: within a few
   seconds the row says "Working".
3. Student: press Esc to leave full screen. Teacher: the row turns red,
   "Away: left full screen", with a toast.
4. Student: click "Return to full screen". Teacher: within about 2 seconds
   the row is back to "Working" and the top says "Nobody needs a look".
5. Repeat 3–4 a few times quickly (leave, return, leave, return). The row
   should always end up matching what the student is doing, never stuck
   on "Away".
6. Teacher: switch to another tab while the student leaves, then come back
   to the live view just as the student returns. The row should show
   "Working" within a couple of seconds, not stay "Away".
7. Student away, teacher: click "Add time" (or Pause) on someone. The
   button should answer at once, as before.
