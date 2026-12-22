# How we work (standing rules for Claude Code)

The user is a teacher, not a developer. Prompts will be short ("build
roadmap item 5", "deploy builder-3"). These rules fill in everything else,
so finish whole batches without asking for each step.

## A batch, start to finish (do all of this without being asked)

1. **Branch.** Start a new branch from the latest `main`. Before finishing,
   merge `main` in again.
2. **Build** from the design doc. Where the design is silent, choose the
   sensible default that fits `docs/ux-principles.md`, and write the choice
   under "Decisions" in the review doc. Don't stop to ask about these.
3. **Migrations:** apply to the local database only, never reset it. New
   columns default to today's behavior.
4. **Tests for every change**, including the edge cases below. While
   building, run only the browser specs for what changed:
   `npm run test:e2e -- --changed` (or name the files). That is for speed
   only; it never replaces step 6.
5. **Self-review** (next section), and fix what it finds.
6. **Full checks, in the cloud.** Locally, run only the quick checks
   (typecheck, lint, unit tests, and the `--changed` browser specs). Then
   commit and push the branch (`git push -u origin <branch>`): GitHub
   Actions (`.github/workflows/checks.yml`) runs typecheck, lint, unit
   tests, build, the full DB suite and the full browser suite in Chromium
   and WebKit, one lane per computer. Wait for it
   (`gh run watch` / `gh run list --branch <branch>`): every job green, and
   the "Browser suite (all lanes)" job prints "Full suite (cloud…): …
   0 failed".
   **Some tests run on the Mac, not in the cloud:** the 3D lab specs (the
   labs lane and spec 41: a cloud computer is too slow to draw the labs)
   and the WebKit runs of the photo hand-in specs 52, 53 and 56 (the
   cloud's WebKit handles photos and file names differently from Safari;
   their Chromium runs stay in the cloud). `e2e/lanes.mjs` lists them
   (`MAC_ONLY`, `WEBKIT_ON_MAC`). Run them with
   `npm run test:e2e -- --mac-only` when the branch touches labs or hand-ins
   (`--changed` picks those specs), and always before a deploy. They are
   never dropped: a deploy needs them green on the Mac.
   On a failure, download its traces (`gh run download <run id>`), fix,
   push again. Rerun a one-off timeout once (`gh run rerun <run id>
   --failed`) and say which. A test that fails twice is a bug to fix, not
   to skip: never delete, skip or loosen a test to make a run pass.
   Pushing a branch is fine (nothing deploys from a branch); merging and
   deploying still wait for "deploy". The repository is public: before
   pushing, check the branch's whole history for security details that
   would help an attacker.
   The full browser suite can still run locally, e.g. if GitHub is down:
   `npm run test:e2e -- --in-turn` (one lane at a time; side by side
   overheats this Mac), one run at a time across sessions.
7. **Write `docs/review/<branch>.md`:** migrations and what they do,
   decisions made, checks, and whether the database can go live before the
   code. Put a short entry at the top of `docs/review/README.md`.
8. **Write a hand test** at the end of the review doc: 5–10 numbered steps
   the teacher clicks through, each with what they should see. Only what
   automated tests can't judge (does it look right, is it clear).
9. **Report** (short): what's built, decisions to look at, checks (with
   the cloud run's link), and anything that truly needs the user. Then
   stop. Don't merge.

## Self-review before reporting

- **Security:** every new table has RLS; every security definer function
  checks the caller (teacher of that class, or the student themselves) and
  sets `search_path = ''`; grants are revoked from public/anon and given
  only where needed; answer keys never reach students.
- **Test as the real role.** Anything that limits a student (locks,
  closing, limits, hidden answers) gets a DB test that runs as the student,
  and must fail closed: if the check can't read what it needs, refuse.
- **Edge cases to always try:** draft vs published items; a student with
  their own later Due or extra attempts; limits reached (attempts, counts,
  locks); dates in the wrong order (what does the teacher see?); teacher
  overrides; removed or re-added students; archived items; an empty item.
- **Every error a teacher or student can hit** shows a plain message that
  says what to do, never "Something went wrong".
- **Rich text:** does any new place where a teacher types something
  students read use the one editor, at the level in
  `docs/resources-design.md` §1a (Full, Question or Short)? No plain
  textarea for student-facing text.
- **Wording:** never "master"/"mastery" on screen (see CLAUDE.md); teachers
  see "Assessment"; teachers never see the noun "assignment".
- **UX:** saved state always shown; works by keyboard; works at phone width
  (except where full screen is required, which says so).
- **Stored data:** never change how existing attempts or scores are read
  without saying so in the report.

## Ask first (stop and ask only for these)

- Anything that changes stored scores, grades or attempt logs.
- Deleting data, or a migration that can't be undone.
- Security or permission changes the design doesn't cover.
- Merging to `main` (except docs-only commits), pushing `main`, or
  touching the hosted database: only after the user says "deploy".
  Pushing a batch's own branch for the cloud checks is part of every batch
  and needs no ask.

## When the user says "deploy <branch>"

1. Confirm the branch has `main` merged in and pushed, and the cloud
   checks passed on its latest commit (`gh run list --branch <branch>`:
   every job green, "Full suite (cloud…): … 0 failed"), and
   `npm run test:e2e -- --mac-only` passed locally on the latest commit
   ("Mac-only tests: … 0 failed": the 3D labs, and specs 52, 53, 56 in
   WebKit). A `--changed` or single-file run
   doesn't count. If not, run them first. (A full local `npm run
   test:e2e`, nothing after it, counts for both.)
2. Dry run: `npx supabase db push --remote --dry-run`. It needs the user's
   Supabase login: if it hangs or asks for a password, stop and give the
   user the exact command to paste. It must list exactly the branch's new
   migrations; anything else, stop.
3. If the review doc says the database can go first: push the database,
   then run the spot-check SQL from the review doc and show its output.
4. `git checkout main && git merge --ff-only <branch> && git push origin main`.
5. Tell the user what to check once Vercel shows Ready (2–3 things).

## The work queue (`docs/queue.md`)

When the prompt is "work through the queue":

- Take the batches in `docs/queue.md` from the top, one after another,
  each as a full batch (above). Don't wait for the user between them.
- **Branches:** a batch starts from `main`, or from the previous batch's
  branch if that one isn't live yet and it needs it. Say which in its
  review doc. Several batches can then go live in one deploy.
- **Blocked?** If a batch needs one of the "ask first" decisions, write the
  question at the top of `docs/review/README.md` under "Waiting for you",
  skip to the next batch that doesn't depend on it, and keep going.
- After each batch, mark it done in `docs/queue.md` (with its branch).
- **Stop** when the queue is empty, or when everything left is blocked.
  Then report once: what's built, branches in order, decisions to look at,
  questions waiting, and one combined hand test for everything not yet live
  (only what automated tests can't judge).
- Push each batch's branch for the cloud checks, and start the next batch
  while they run; come back to fix any failure before the final report.
- Never deploy from the queue; deploys only happen when the user says so.

## Housekeeping

- Commit new docs promptly; don't leave them untracked.
- New ideas go in `docs/roadmap.md` (see CLAUDE.md).
