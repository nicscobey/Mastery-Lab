# github-ci: the full checks run on GitHub, not on the Mac

Branch `github-ci`, from `main` at `45007f1`. No database changes. Test
tooling, docs, and one small fix in the video player.

## What it does

Every push to a branch other than `main` (and every pull request) runs
`.github/workflows/checks.yml` on GitHub Actions:

| Job | What | Time |
|---|---|---|
| Typecheck, lint, unit tests, build | as before | about 1.5 min |
| Database suite | its own throwaway PostgreSQL, as `cd supabase/tests && npm test` | about 4.5 min |
| Browser lanes a, b, c, quiet | each on its own computer: its own local Supabase in Docker, the test build, Chromium and WebKit | 5 to 25 min |
| Browser suite (all lanes) | merges the lanes into one report and prints "Full suite (cloud…): …" | under 1 min |

**Whole run: about 27 minutes** from push to green (lane c is the
longest; it was 14 minutes before main gained about 170 more tests on Dec 21). The repository is public now (Dec 22), so GitHub's checks are
free with no monthly limit; while it was private a run used about 45 of
the 2,000 free minutes a month. A newer push to the same
branch cancels the run still going.

No secrets: the database suite and browser tests use databases made for
the run, and the checks can't reach the hosted Supabase or deploy.
Reports, traces, screenshots and logs are kept 7 to 14 days on the run's
page (Artifacts).

## Decisions to look at

1. **The 3D lab specs run on the Mac, not in the cloud.** GitHub's free
   computers for a private repository have 2 cores and no graphics card.
   A 3D lab is drawn in software there and took over 90 seconds to load,
   so the labs lane and the lab speed check (spec 41) timed out (runs of
   Dec 19). Nothing was loosened: they run on the Mac with
   `npm run test:e2e -- --mac-only` (about 10 to 15 min, one lane), when a
   branch touches labs and before every deploy. The list is `MAC_ONLY` in
   `e2e/lanes.mjs`. Bigger GitHub computers cost extra and need a paid
   organization plan.
1b. **The photo hand-in specs (52, 53, 56) run in WebKit on the Mac
   only** (Dec 22; the coordinator's call while you were away, easy to
   change back). In the cloud's WebKit they failed every time: it named
   "Cell diagram.zip" "Cell_diagram.zip", and blurry or dark photos weren't
   flagged. They pass on the Mac. Their Chromium runs stay in the cloud,
   and `--mac-only` runs their WebKit part, which a deploy still needs.
2. **Pushing branches is now part of every batch** (`docs/how-we-work.md`).
   The repository is private and nothing deploys from a branch. Merging,
   pushing `main` and the hosted database still wait for "deploy".
3. **Local browser runs: at most 2 lanes at once** (`--lanes-at-once=N` or
   `E2E_LANES_AT_ONCE` to change it). The full local suite is slower, but
   the Mac stays usable.
4. **Deploy needs** the cloud checks green on the branch's latest commit,
   plus the Mac-only run. A full local `npm run test:e2e` still counts for
   both.
5. **Test ports in the cloud.** Twice a test Supabase container couldn't
   get its port ("address already in use"): ports 553xx sit in the range
   Linux hands out for outgoing connections. The workflow moves that range
   above them, and `e2e/stack.mjs` tries a failed start once more.

## A real bug the cloud found

**Rewatch could leave the video paused (WebKit).** Spec 46, "answers wrong
then right", failed in WebKit in 2 of the first 3 cloud runs: after
"Rewatch", the video went back but stayed paused, so the question never
came back. The player asked to play while it was still jumping back, and
WebKit dropped the request. Now a play asked for mid-jump waits for the
jump to finish (`app/ui/video/adapters.ts`, uploaded and file videos only;
YouTube and Vimeo are unchanged). It passed in WebKit in the next runs. It
passes on the Mac either way, so it may never have shown in Safari.

## Checks

- Latest cloud run [50550107657](https://github.com/nicscobey/Mastery-Lab/actions/runs/50550107657),
  Dec 19: every job green after one rerun of lane c (spec 45 in WebKit,
  "a wrong file says what to do", timed out once; it passed on the rerun).
  The run before it ([50547696096](https://github.com/nicscobey/Mastery-Lab/actions/runs/50547696096))
  was green on the first try. Full suite (cloud, without the Mac-only 3D lab
  specs): 338 passed, 0 failed, 18 skipped (WebKit skips in 42 and 43, on
  purpose, as before).
- **One-off timeouts to watch.** Lane c is the longest and the cloud
  computer is slow: spec 44 (Chromium, video place after reload) and spec
  45 (WebKit, wrong file message) each timed out once in 6 cloud runs, and
  passed on the next. Spec 45's message did the same once on the Mac
  (`faster-checks.md`). If either fails twice in a row, it's a bug to fix.
- Earlier runs on this branch failed while it was being set up (DB suite
  missing the app's packages, the 3D labs, spec 46); each is fixed above.
- Not run locally: another batch had the Mac's browser tests. The
  Mac-only 3D lab specs haven't been run on this branch; this branch
  doesn't change any lab, and the runner change is covered by the cloud
  run.

## Database first?

Nothing to push: no migrations.

## Hand test

1. Open https://github.com/nicscobey/Mastery-Lab/actions. You should see
   "Checks" runs for the branch `github-ci`, the latest one green.
2. Open that run. You should see 8 boxes (typecheck…, database, four
   browser lanes, the lanes list, all lanes), all with green ticks.
3. Click "Browser suite (all lanes)", then the "Full suite" step. You
   should see "338 passed, 0 failed".
4. Scroll to the bottom of the run's page: "Artifacts" has
   `browser-report` (download it, unzip, open `index.html` to see every
   test).
5. Set a spending limit (see the PR, or the steps below) and check the
   Billing page shows Actions minutes used this month.

## Changed Dec 26, 2026

- **Lane f.** Lane b had grown to the 45 minutes a lane may take. Its eight `85-`
  files, about 17 minutes, have a lane of their own (`e2e/lanes.mjs`). Every test
  still runs.
- **A canceled run isn't a failure.** "Browser suite (all lanes)" no longer runs
  when the whole run is canceled, for example by a newer push. When a lane fails or
  runs out of time, it still runs and fails.

## Changed Dec 30, 2026

- **A slow download no longer uses up the tests' time.** A lane's 45 minutes counted
  everything, and twice in one day GitHub's computer spent 14 and 25 of them installing
  the test browsers, so the lane was stopped with no test failing. The tests now have
  45 minutes of their own, the install has up to 40, and a whole lane up to 100. A
  usual run takes as long as before. Lanes still have to stay under 45, so keep them even.
- **Lane i.** Lane c had grown to 44 of its 45 minutes. Its `82-` files, about half of
  that, have a lane of their own. Each makes its own class, so none needs the files
  that ran before it in lane c. Every test still runs.
