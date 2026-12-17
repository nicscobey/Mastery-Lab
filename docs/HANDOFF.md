# Handoff: continuing on another computer

Updated 2026-12-17 on the new Mac, for the teacher and for Claude Code.
Claude Code: read this, then `CLAUDE.md` and `docs/how-we-work.md`.

## Start here

**Check out `settings-early-clicks`.** It has everything: all that's live,
plus the four branches that aren't.

**If that branch isn't on GitHub, the work is only on the new Mac.** On
2026-12-17 GitHub refused the sign-in from there, so `density-speed`,
`settings-early-clicks` and the newest `game-meter` commits couldn't be
pushed. Once signed in to GitHub there, run:

```bash
git push origin game-meter density-speed settings-early-clicks
```

## What's live

The live site is `main`. Its newest app code is commit `50e31d0`
("lost-clicks", 2026-12-16). Any later commit on `main` is docs only, like
this file. All database changes up to
`20261229130000_mastery_lab_skill_status_speed` are on the live database.

That includes the shared lab work (L1 to L5), the faster skill status, and
the fix for lost clicks. The density lab is live as **Coming soon**:
teachers can preview it, and students can't open or start it.
`docs/review/README.md` still says "not deployed" on some older entries;
this file is right.

## What isn't live

In order; each starts from the one before:

| Branch | What it holds | Status | Database change |
|---|---|---|---|
| `fix-new-link-test` | A fix to one browser test. Nothing on screen changes | Done | No |
| `game-meter` | On each practice card, the last 10 answers and "3 more right puts you at Proficient" | Done. Hand test taken as passed (the teacher's word, 2026-12-16) | Yes, one: `20261230120000_mastery_lab_answers_by_attempt` (an index; can go first) |
| `density-speed` | The density lab runs about as smoothly as titration | Done. Hand test to do, with a school Chromebook | No |
| `settings-early-clicks` | Class settings waits until it can save, so no click is lost. Also two design documents | Done. Hand test to do | No |

Every check passed on the last branch, which holds them all: unit 427,
database 326, browser 290 (2026-12-17).

## Where the work stopped

The queue (`docs/queue.md`) is empty. **Next steps:**

1. The teacher does the hand tests and says "deploy game-meter", or
   "deploy settings-early-clicks" to send all four.
2. The teacher answers the questions under "Waiting for you" in
   `docs/review/README.md`. The first one lets game mode steps 2 to 4 start.

Density can't open to students until it reaches 30 frames a second on a
school Chromebook (`docs/roadmap.md`, 2026-12-16, item 1). How to open it:
decision 1 in `docs/review/density-lab.md`.

**Also open:** should the GitHub repository stay public? Anyone can read the
code and these docs. No keys or passwords for the live site were found in it.

**Not explained:** the browser test "Assign a draft practice" (spec 12)
failed once on 2026-12-16 on the old Mac, and has passed in every run since.

## Setting up a new Mac

**The new Mac is already set up** (2026-12-16). On it:

- The code is in `~/mastery-lab`.
- Node 26 is installed but isn't the default. Run `nvm use 26.13.1` first, or
  `nvm alias default 26.13.1` once.
- The `docker` command isn't in Terminal. It's in
  `/Applications/Docker.app/Contents/Resources/bin`.
- Both settings files and the local signing key are in place.

Steps 1 to 6 below were followed there and work. Step 7 is still to do.

### 1. Install

- **Node 26** (the old Mac has 26.13.1; Next.js needs 20.9 or newer):
  https://nodejs.org
- **Docker Desktop:** https://www.docker.com/products/docker-desktop. Open
  it once and leave it running.
- **Git:** run `xcode-select --install`.
- **Claude Code**, if you want it there.
- The Supabase tool needs no install: `npx supabase` fetches it. The old Mac
  used 3.6.0.

### 2. Get the code

```bash
mkdir -p ~/Projects && cd ~/Projects
git clone https://github.com/nicscobey/Mastery-Lab.git mastery-lab
cd mastery-lab
git checkout game-meter
npm install
(cd supabase/tests && npm install)
npx playwright install chromium webkit
```

### 3. Start the local database

```bash
npx supabase start
```

The first time takes several minutes. It builds an empty database from the
migrations on this branch. Then show its address and key:

```bash
npx supabase status
```

### 4. Settings files

Neither file is on GitHub, and they never should be. Both go in the
project folder.

| File | Where it comes from | Settings |
|---|---|---|
| `.env.local` | **Copy by hand from the old Mac** (AirDrop or a password manager, not email) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `LAB_SCORE_SIGNING_KEY` |
| `.env.development.local` | Make a new one (below) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `LAB_SCORE_SIGNING_KEY` |

`.env.local` points at the **live** database. `.env.development.local`
points at the local one, and wins when you run `npm run dev`. **Make it
before running the site,** or the site on your Mac will use live data.

Make `.env.development.local` with two lines, using the local address
(`http://127.0.0.1:54321`) and the publishable key that `supabase status`
showed:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<the local publishable key>
```

Then give the local database its own key for signing lab scores. Without
it, labs run but stay at "score pending", and some browser tests fail.
Paste all of this once; it doesn't show the key:

```bash
KEY=$(openssl rand -hex 32)
printf '\nLAB_SCORE_SIGNING_KEY=1:%s\n' "$KEY" >> .env.development.local
printf "insert into private.lab_signing_keys (id, secret) values (1, decode('%s','hex'));" "$KEY" |
  docker exec -i supabase_db_mastery-lab psql -U postgres
unset KEY
```

It should answer `INSERT 0 1`.

`CRON_SECRET` and `CALENDAR_SYNC_KEY` live only in Vercel. Nothing to copy.

### 5. Test data, then the site

```bash
node e2e/seed.mjs
npm run dev
```

Open http://localhost:3000. The seed makes a teacher, students, classes and
answers. Their sign-in emails are in `e2e/.seed.json`; the password is near
the top of `e2e/seed.mjs`. They work only on that computer.

### 6. Check that everything works

```bash
npm run test:e2e                      # browser tests; adds fresh test data first
(cd supabase/tests && LC_ALL=en_US.UTF-8 npm test)   # database tests; need no setup
```

The lab picture tests (spec 40) compare with pictures taken on the old Mac,
so small drawing differences there may be the computer, not a bug.

### 7. Only before the first deploy from the new Mac

```bash
npx supabase login
npx supabase link --project-ref <project ref, from the Supabase dashboard>
```

## Good to know

- **The local database starts fresh.** Classes and test data from the old
  Mac don't come over. The live site's data isn't affected.
- **A fresh copy needs `npx next typegen` before the typecheck,** or it shows
  about 100 errors that aren't real.
- **The unit test command** is
  `node --import ./lib/labs/titration/test/register.mjs --test $(git ls-files 'lib/*.test.ts')`.
- **Claude's memory doesn't come over by itself.** It isn't on GitHub
  because the repository is public. To bring it, copy this folder to the
  new Mac's place for it, `~/.claude/projects/-Users-nicscobey-mastery-lab/memory/`.
  On the old Mac it's `~/.claude/projects/-Users-nicscobey-Projects-mastery-lab/memory/`.
- **Also only on the old Mac:** `samples/SampleItemBank.zip` (a Canvas
  export). Copy it if you still want it.
- **Every pushed branch gets a Vercel preview.** Opening one asks for your
  Vercel sign-in. By the setup in `docs/go-live-checklist.md` previews use
  the **live** database, so anything you save in one is real.

## For Claude Code: rules that aren't in the other docs

- Never push `main`, deploy or touch the hosted database without the
  teacher's explicit go-ahead for that deploy.
- Never reset or recreate the local database without asking.
- Never print or store key values (signing key, sync key, `CRON_SECRET`, or
  the keys in `supabase status`).
- Don't edit `docs/one-page-builder-design.md` or `docs/ux-principles.md`
  unless asked; another chat may be writing them.
- Don't run prettier. US spelling.
- If browser tests fail only because the computer is busy, rerun them when
  it's quiet. Never deploy around them. The lab speed check (spec 41) also
  fails when another program is using the graphics chip.
