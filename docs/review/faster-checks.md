# faster-checks: the full checks in less than half the time

Branch `faster-checks`, from `main` at `fc036cc` (density-balance live).
No database changes. Test tooling, one app fix (the rich text box), and
the standing rules in `docs/how-we-work.md`.

## The result

| | Before | After |
|---|---|---|
| Browser tests, Chromium and WebKit | **49.3 min** | **19.5 to 23 min** |
| Tests run | 338 | 339 (one new) |
| Passed / failed / skipped | 319 / 1 / 18 | 339 / 0 / 18 |

The same 338 tests ran both times (compared test by test from the two
reports): none was dropped, skipped or loosened. The 18 skipped are skipped
on purpose in WebKit (specs 42 and 43), as before. The one failure before
was a real app bug, fixed here (below). The one new test proves that fix.

The other checks were already quick: typecheck 27 s, lint 31 s, build
39 s, unit tests 11 s, database suite about 6 min.

## Why it was slow, and what changed

1. **One test at a time, against the dev server.** The dev server builds
   each page the first time it's opened, and the whole suite ran in one
   line. Now `npm run test:e2e` (`e2e/run.mjs`) builds the app once for
   production and runs the tests in **four lanes side by side**, plus a
   **quiet lane** at the end for the three timing specs (41, 42, 43),
   which wait for the machine to settle first.
2. **A database that kept growing.** Every run added accounts to the
   local database (3,300+ by now), and the teacher "needs attention" lists
   got slow enough to time out once four lanes ran. The browser tests now
   have **their own local database**, emptied before every run with every
   migration applied. Your dev database (hand-test accounts) is never
   touched.

## Decisions to look at

1. **Test-only features in a production build.** The tests need a few
   test-only pages and helpers (the rich text test page, the fake school
   calendar, lab dev tools). They used to be on only in the dev server.
   Now they're also on in a build made by the test runner, and only when
   all of these hold: the runner's own flag is set, it isn't on Vercel,
   and the Supabase address is this computer. The hosted site can't meet
   that (`lib/test-build.ts`, with unit tests for each case, including a
   look-alike address).
2. **The test build skips Next's own type check** (`next.config.ts`, only
   with the runner's flag): a dev server on another branch leaves stale
   generated files that break it. The real typecheck and `npm run build`
   are still separate checks.
3. **The app server in tests uses this computer's settings, never the
   hosted ones.** `next start` reads `.env.local` (the hosted app's
   values), so the runner sets the local Supabase and a lab score signing
   key made up for each run (stored only in the test database).
4. **Lanes.** Specs that build on each other stay in one lane, in order
   (16 → 18 → 21; 23 → 26 → 31), and the runner stops if they're split.
   The 3D lab specs share one lane: two at once overloaded this Mac.
5. **One browser run at a time** on this computer, across sessions and
   worktrees: a second run waits its turn (up to 2 hours).
6. **Per-batch runs.** `npm run test:e2e -- --changed` runs only the specs
   for pages the branch touched (found by following imports), plus any
   they depend on. Changes to shared parts (layouts, styles, migrations,
   config) run everything. It's for speed while building only:
   `docs/how-we-work.md` now says the full suite, with nothing after
   `npm run test:e2e`, must pass before every deploy.
7. **The test database costs memory.** About 1.5 GB while it runs (the
   dashboard and log services are left off). To free it:
   `npx supabase stop --workdir e2e/.stack`. It uses the same service
   versions as the hosted project.
8. **`npm run test:e2e -- --dev --one-lane --shared-db`** still runs the
   old way, if ever needed.

## Flaky tests: fixed, not skipped

- **Spec 25, rich text (an app bug):** text typed in the first moment
  after a page appears, before it was ready, was silently lost. The box
  now can't be typed in until it's ready (it shows a busy cursor). A new
  test proves nothing typed is lost. The other rich text tests now wait
  until the box is ready, as a person would.
- **Spec 17:** a reload was reported as "resumed" only because the dev
  server reloads slowly. In production a reload is a few seconds, so it's
  "Reloaded the page (not counted)", which is what the app is meant to do.
  The test now expects that, and that no "left the page" was logged.
- **Spec 18:** after "Return to full screen", the test left full screen
  again before it had opened. It now waits for full screen first.
- **Spec 12:** scores didn't save because the test server had the hosted
  signing key (decision 3).
- **Spec 31:** it used to skip a step if spec 23 hadn't run first. Now it
  runs after 23 in the same lane and requires that step (stricter).
- **Spec 07:** it found a hidden copy of the page that Next keeps for the
  Back button. It now looks only at the visible page.
- **Spec 41 (frames a second):** runs alone, after the machine settles.
- **Test setup:** two lanes seeding at once could deadlock in the
  database. The seed now waits its turn (`e2e/triggers-off.mjs`).

## Checks (Dec 18, 2026)

- Typecheck: clean, using the test build's fresh route types (the plain
  `tsc` run trips only on stale files from a dev server on another branch).
- Lint: clean. Build: compiled. Unit tests: all pass, including 5 new.
- Browser, full suite, Chromium and WebKit, last two runs: 339 passed,
  0 failed, 18 skipped (19.5 min); then, after the test database moved to
  the hosted service versions, 339 passed except one: spec 28's Apply got
  "STEMwise is busy right now" (a database timeout while all lanes were
  busy; the app showed the right message). Rerun once: 8 of 8 passed.
- Database suite, on the dev database: 336 passed, 19 failed, none from
  this branch (it has no database changes). The dev database has the held
  branches' migrations (`20270103120000` to `20270108120000`) and a
  signing key row other tests expect to add, so the catalog counts and
  the lab-attempt tests don't match `main`. This affects every branch
  until the dev database matches `main` again (see "For later").

## For later

- The database suite could also run on the browser tests' empty database,
  which always matches the branch. On it today, 3 tests differ for
  reasons outside this branch: the newer storage service refuses the
  test's direct file cleanup, and the newer realtime service adds an `id`
  to live messages that two tests list exactly.

## Can the database go first?

Nothing to push: no database changes.

## Hand test

Only what the automated tests can't judge.

1. Open any assessment's instructions box (or practice instructions) right
   after the page appears, and type straight away. **Expect:** the cursor
   shows "busy" for a moment at most, then everything you type stays.
2. Type in the box normally, add bold and a list. **Expect:** it saves
   as before, and it doesn't look any different from before.
