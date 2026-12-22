# Browser tests

Playwright tests for the class pages (navigation redesign phase 2).

```sh
npx supabase start                      # once: the local stack (the tests start their own next to it)
npm run test:e2e                        # the full suite, 2 lanes at a time (the cloud checks run it on every push)
npm run test:e2e -- --changed           # only the specs for this branch's changes (while building)
npm run test:e2e -- e2e/02 e2e/31       # these files (plus any earlier files they build on)
npm run test:e2e -- --one-lane          # the full suite one file at a time, the old way
npm run test:e2e -- --mac-only          # only what the cloud can't run: 3D labs, and 52, 53, 56 in WebKit
npm run test:e2e -- --lane=labs         # one lane only (how the cloud checks split the suite)
npm run test:e2e -- --lanes-at-once=4   # more lanes side by side (default 2; or E2E_LANES_AT_ONCE)
npm run test:e2e -- --in-turn           # the full suite, one lane after another: for a busy or hot Mac
npx playwright show-report              # the last run's report
```

- **In the cloud.** Every push to a branch other than `main` runs
  `.github/workflows/checks.yml` on GitHub Actions: typecheck, lint, unit
  tests, build, the database suite, and each lane on its own computer
  (`--cloud --lane=<name>`), then one merged report and the "Full suite
  (cloud…): …" line (`e2e/ci-summary.mjs`). The 3D lab specs (the labs
  lane and 41, `MAC_ONLY` in `e2e/lanes.mjs`) are left out there: a cloud
  computer (2 cores, no graphics card) takes over 90 s to load a lab and
  they time out. So are the WebKit runs of the photo hand-in specs 52, 53
  and 56 (`WEBKIT_ON_MAC`): the cloud's WebKit reads photos and names
  downloads differently from Safari. Their Chromium runs stay in the cloud.
  Run the Mac's part with `npm run test:e2e -- --mac-only`; it must pass
  before a deploy. It uses only databases made for the run, no
  secrets. Reports, traces and logs are kept as the run's artifacts.
- **How a run works** (`e2e/run.mjs`): it waits its turn (one browser test
  run at a time on this computer, across sessions and worktrees), empties
  the browser tests' own database and applies every migration
  (`e2e/stack.mjs`, below), builds the
  app for production once (`.next-e2e`; reused while the code is the same),
  starts it on http://127.0.0.1:3200, seeds each lane its own accounts, and
  runs the lanes side by side (`e2e/lanes.mjs`). Inside a lane the files run
  in name order, one at a time, as they always did. The specs that measure
  speed (41, 42, 43) run last, alone. The results are merged into one report
  and `e2e/.run/results.json`; each lane's log is in `e2e/.run/`.
- **Their own database.** The browser tests use a second local Supabase
  (`e2e/.stack`, ports 553xx, started on the first run), emptied before every
  run. The one `npm run dev` uses (ports 543xx, your hand-test accounts) is
  never touched. Before this, every run added accounts to that one, and after
  3,000+ the "needs attention" lists got slow enough to time out. The test
  stack uses about 1.5 GB of memory while it runs; to free it:
  `npx supabase stop --workdir e2e/.stack`. `--shared-db` runs against the
  `npm run dev` database the old way (never emptied).
- **Production build, with test-only features.** The dev pages, calendar
  files instead of Google, and a lab's test panel work in this build only
  (`lib/test-build.ts`: a flag the runner sets, and a Supabase on this
  machine, and not Vercel). They can't switch on in the hosted app.
- **`--changed`** (`e2e/areas.mjs`) finds every page that imports a changed
  file and runs the specs that visit those pages. Anything shared by every
  page, migrations, or the test setup runs the full suite. It's for speed
  while building; the full suite still has to pass before a deploy.
- **Local only.** `local-supabase.mjs` reads the addresses from
  `supabase status` and stops unless the API and database are on
  127.0.0.1/localhost. The app runs on its own server at
  http://127.0.0.1:3200 (build folder `.next-e2e`), pointed at the local
  Supabase, so it can run next to your `npm run dev`.
- **Seed.** `seed.mjs` adds a fresh teacher, a student, a teacher with no
  classes, three classes (Chemistry with Periods 2, 3, 5 and three units;
  Physics with Period 1; Earth Science with Periods 1 and 4 for the Grades
  tab: graded practice already past due, with a missing, a late and an
  adjusted grade, and a student quiet for 10 days; Zoology with Period 6
  for late labs: a lab graded on completion, past due, one hand-in on time
  and one late), skills, practice and
  answers. For the student pages, the student also takes Algebra from a
  second teacher: one unit done, the current unit with an improving skill,
  one almost there and one not started, and a practice left in progress
  (Continue). The past-due practice gets a 5-second deadline, so seeding waits
  a few seconds. Every run adds new
  accounts (names end in a run tag), so runs don't depend on each other.
  Accounts and ids go to `e2e/.lanes/<lane>/seed.json` (`e2e/.seed.json`
  for a plain `npx playwright test`); the password is in `seed.mjs`
  (local test accounts only).
- **Order.** Within a lane the files run in name order, one at a time, and
  each file's tests run in order: later tests start where earlier ones left
  the data. Files that build on another file's data are listed in `CHAINS`
  (`e2e/lanes.mjs`) and always share a lane.
- **Screenshots** of the main pages are saved to `e2e/screenshots/` on every
  run (not committed).
