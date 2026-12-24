// Runs the browser tests (npm run test:e2e). Local only: it stops unless the
// Supabase it is pointed at is on this machine, and it never touches the
// hosted one.
//
//   npm run test:e2e                     every spec, Chromium and WebKit (the full suite)
//   npm run test:e2e -- --changed        only the specs for what this branch changed (e2e/areas.mjs)
//   npm run test:e2e -- e2e/12 e2e/31    only these files (a file that builds on an earlier one needs it too: e2e/lanes.mjs)
//   npm run test:e2e -- --one-lane       the full suite in one lane, one file at a time (the old way)
//   npm run test:e2e -- --lane=labs      one lane only (the cloud checks run each lane on its own computer)
//   npm run test:e2e -- --mac-only       only what the cloud can't run: the 3D lab specs, and the photo
//                                        hand-in specs in WebKit (e2e/lanes.mjs, MAC_ONLY, WEBKIT_ON_MAC)
//   npm run test:e2e -- --cloud          everything but those (what the cloud checks run, lane by lane)
//   npm run test:e2e -- --lanes-at-once=3  run up to 3 lanes side by side (default 2; E2E_LANES_AT_ONCE too)
//   npm run test:e2e -- --in-turn        every lane, one after another (a busy or hot Mac)
//   npm run test:e2e -- --dev            against `next dev` instead of a production build
//   npm run test:e2e -- ... -- -g "Lena" anything after a second -- goes to Playwright
//
// What it does:
// 1. Waits its turn: one browser test run at a time on this computer, across
//    every session and worktree (a lock in the repository's .git folder).
// 2. Builds the app once (production, `next build`, folder .next-e2e), with
//    the test-only features of lib/test-build.ts. A build of exactly the same
//    code is reused.
// 3. Starts it on http://127.0.0.1:3200.
// 4. Seeds each lane its own accounts and classes (e2e/seed.mjs), in parallel.
// 5. Runs the lanes side by side (e2e/lanes.mjs). Inside a lane the files run
//    in name order, one at a time, exactly as before.
// 6. Merges the results into one report (npx playwright show-report) and
//    e2e/.run/results.json, prints a summary, and exits 1 if any test failed.
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAINS, LANES, isMacOnly, isWebkitOnMac, laneOf, withPrerequisites } from './lanes.mjs';
import { specsForChanges } from './areas.mjs';
import { acquireLock } from './lock.mjs';
import { summarize } from './summary.mjs';
import { freshStack } from './stack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E = path.join(ROOT, 'e2e');
const RUN = path.join(E2E, '.run');
const PORT = 3200;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DIST = '.next-e2e';

// ---- arguments ----
const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const ours = dd === -1 ? argv : argv.slice(0, dd);
const passThrough = dd === -1 ? [] : argv.slice(dd + 1);
const flag = (f) => ours.includes(f);
const option = (name) => ours.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const filters = ours.filter((a) => !a.startsWith('--'));
// One lane only: the cloud checks (.github/workflows/checks.yml) give each
// lane its own computer and merge the reports afterwards.
const onlyLane = option('lane');
const macOnly = flag('--mac-only');
const cloud = flag('--cloud');
// How many lanes run side by side on this computer. Two by default: more
// overloads this Mac. The cloud runs one lane per computer.
const lanesAtOnce = Math.max(1, Number(option('lanes-at-once') ?? process.env.E2E_LANES_AT_ONCE ?? 2) || 2);
const oneLane = flag('--one-lane');
const inTurn = flag('--in-turn');
const useDev = flag('--dev');
const changed = flag('--changed');

const started = Date.now();
const secs = () => `${Math.round((Date.now() - started) / 1000)} s`;
const log = (msg) => console.log(`[e2e ${secs()}] ${msg}`);

// ---- which spec files ----
const allSpecs = readdirSync(E2E)
  .filter((f) => /\.spec\.ts$/.test(f))
  .sort()
  .map((f) => `e2e/${f}`);
for (const f of allSpecs) {
  if (!laneOf(f)) {
    console.error(`${f} fits no lane in e2e/lanes.mjs. Give it a number prefix that one of the lanes covers.`);
    process.exit(2);
  }
}

for (const chain of CHAINS) {
  const lanesOfChain = new Set(chain.map((p) => laneOf(`${p}-x.spec.ts`)));
  if (lanesOfChain.size !== 1) {
    console.error(`Files ${chain.join(', ')} build on each other but sit in different lanes (e2e/lanes.mjs). Put them in one lane.`);
    process.exit(2);
  }
}

let specs = allSpecs;
if (changed) {
  const picked = specsForChanges(ROOT, allSpecs);
  if (picked.all) {
    log(`changed files outside the mapped areas (${picked.why}): running every spec.`);
  } else {
    specs = picked.specs;
    log(`changed: ${picked.specs.length} spec file(s) for this branch's changes.`);
    for (const why of picked.reasons) console.log(`  ${why}`);
    if (specs.length === 0) {
      log('Nothing this branch changed is covered by a browser test. Nothing to run.');
      process.exit(0);
    }
  }
}
if (filters.length) specs = specs.filter((f) => filters.some((x) => f.startsWith(x.replace(/^\.\//, '')) || f.includes(x)));
if (specs.length === 0) {
  console.error(`No spec file matches ${filters.join(' ')}.`);
  process.exit(2);
}
if (specs.length < allSpecs.length) {
  const needed = withPrerequisites(specs, allSpecs);
  const added = needed.filter((f) => !specs.includes(f));
  if (added.length) log(`also running ${added.join(', ')}: the picked files build on them (e2e/lanes.mjs).`);
  specs = needed;
}
if (onlyLane) {
  const known = [...LANES.map((l) => l.name), 'quiet'];
  if (!known.includes(onlyLane)) {
    console.error(`--lane=${onlyLane}: no such lane. The lanes are ${known.join(', ')} (e2e/lanes.mjs).`);
    process.exit(2);
  }
  specs = specs.filter((f) => laneOf(f) === onlyLane);
  if (specs.length === 0) {
    log(`no spec file to run in lane ${onlyLane}.`);
    process.exit(0);
  }
}
// The Mac's part: the 3D lab specs, and the WebKit runs of WEBKIT_ON_MAC
// (e2e/lanes.mjs; E2E_SPLIT tells playwright.config.ts which browser).
if (macOnly) specs = specs.filter((f) => isMacOnly(f) || isWebkitOnMac(f));
if (cloud) specs = specs.filter((f) => !isMacOnly(f));
if (specs.length === 0) {
  log('no spec file left to run.');
  process.exit(0);
}
const isFull = !onlyLane && !macOnly && !cloud && specs.length === allSpecs.length && passThrough.length === 0;

const lanes = oneLane
  ? [{ name: 'all', files: specs }]
  : [...LANES.map((l) => l.name), 'quiet']
      .map((name) => ({ name, files: specs.filter((f) => laneOf(f) === name) }))
      .filter((l) => l.files.length);

// ---- local Supabase only ----
// Normally the browser tests' own Supabase (e2e/stack.mjs), emptied before
// the run. With --shared-db, the one `npm run dev` uses, as before (never
// emptied; it keeps every old run's accounts).
const sharedDb = flag('--shared-db');

// The app's settings as `next dev` reads them on this machine
// (.env.development.local). `next start` would otherwise read .env.local,
// whose values are the hosted app's (its Supabase, and the production lab
// score signing key): those must never be used here, so these take their
// place (process settings win over .env files). Values are never printed.
const devEnv = readDevEnv(path.join(ROOT, '.env.development.local'));

/** Points every child at the test database; returns the app server's settings. */
async function prepareDatabase() {
  let statusText;
  let signingKey = null;
  if (sharedDb) {
    try {
      statusText = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      throw new Error('Local Supabase is not running. Start it with `npx supabase start`.');
    }
  } else {
    const stack = await freshStack(ROOT, log);
    statusText = stack.statusText;
    signingKey = stack.signingKey;
    log('test database ready: empty, with every migration.');
  }
  process.env.E2E_SUPABASE_STATUS = statusText; // for the seed, the fixtures and Playwright
  // The daily jobs' secrets, for this run only (spec 84 calls the picture
  // cleanup and adds the key's hash to the test database itself).
  process.env.E2E_CRON_SECRET = randomBytes(32).toString('hex');
  process.env.E2E_JOB_KEY = randomBytes(32).toString('base64url');
  const { localSupabase } = await import('./local-supabase.mjs');
  const supabase = localSupabase(); // throws unless every address is on this machine
  return {
    ...devEnv,
    ...(signingKey ? { LAB_SCORE_SIGNING_KEY: signingKey } : {}),
    STEMWISE_DIST_DIR: DIST,
    NEXT_PUBLIC_SUPABASE_URL: supabase.apiUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
    STEMWISE_ICAL_FIXTURES_DIR: path.join(E2E, '.ical'),
    STEMWISE_DEV_PAGES: '1',
    STEMWISE_E2E_BUILD: '1',
    CRON_SECRET: process.env.E2E_CRON_SECRET,
    CALENDAR_SYNC_KEY: process.env.E2E_JOB_KEY,
    NEXT_TELEMETRY_DISABLED: '1',
  };
}
let appEnv = {};

// ---- children, and cleaning up after them ----
const children = new Set();
function run(cmd, args, { env = {}, logFile, quiet = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    children.add(child);
    let out = '';
    // Written as it comes, so a server stopped at the end still leaves its log.
    const file = logFile ? createWriteStream(logFile) : null;
    const take = (chunk) => {
      const text = chunk.toString();
      out += text;
      file?.write(text);
      if (!quiet) process.stdout.write(text);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code) => {
      children.delete(child);
      file?.end();
      resolve({ code: code ?? 1, out });
    });
  });
}
function killAll() {
  for (const child of children) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {}
  }
}

const release = await acquireLock(ROOT, { what: isFull ? 'full browser suite' : `${specs.length} spec file(s)`, log });
let exitCode = 1;
const stop = (sig) => {
  killAll();
  release();
  process.exit(sig === 'SIGINT' ? 130 : 143);
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

try {
  rmSync(RUN, { recursive: true, force: true });
  mkdirSync(path.join(RUN, 'blobs'), { recursive: true });
  rmSync(path.join(E2E, '.lanes'), { recursive: true, force: true });
  appEnv = await prepareDatabase();

  // ---- 2. build (or reuse a build of exactly this code) ----
  let server;
  if (useDev) {
    log('starting `next dev` (--dev)…');
    server = run('npx', ['next', 'dev', '--port', String(PORT), '--hostname', '127.0.0.1'], { env: appEnv, quiet: true, logFile: path.join(RUN, 'server.log') });
  } else {
    const stamp = buildStamp();
    const stampFile = path.join(ROOT, DIST, 'e2e-build-stamp');
    if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp && existsSync(path.join(ROOT, DIST, 'BUILD_ID'))) {
      log('reusing the production build of this exact code.');
    } else {
      log('building the app (production)…');
      rmSync(stampFile, { force: true });
      const b = await run('npx', ['next', 'build'], { env: appEnv, quiet: true, logFile: path.join(RUN, 'build.log') });
      if (b.code !== 0) {
        console.error(b.out.split('\n').slice(-40).join('\n'));
        throw new Error('The build failed (e2e/.run/build.log). Fix it, then run the tests again.');
      }
      writeFileSync(stampFile, stamp);
      log('built.');
    }
    server = run('npx', ['next', 'start', '--port', String(PORT), '--hostname', '127.0.0.1'], {
      env: appEnv,
      quiet: true,
      logFile: path.join(RUN, 'server.log'),
    });
  }
  server.then(({ code }) => {
    if (code !== 0 && exitCode !== 0) log(`the app server stopped (code ${code}); see e2e/.run/server.log.`);
  });

  // ---- 3 + 4. server up, lanes seeded (at the same time) ----
  const seeds = lanes.map((lane) =>
    run('node', ['e2e/seed.mjs'], {
      env: { E2E_SEED_FILE: path.join(E2E, '.lanes', lane.name, 'seed.json') },
      quiet: true,
    }).then(({ code, out }) => {
      if (code !== 0) throw new Error(`Seeding lane ${lane.name} failed:\n${out}`);
    }),
  );
  await Promise.all([waitForServer(), ...seeds]);
  log(`app ready at ${BASE_URL}; ${lanes.length} lane(s) seeded.`);

  // ---- 5. the lanes, side by side ----
  log(`running ${specs.length} spec file(s) in ${lanes.length} lane(s), up to ${lanesAtOnce} at once: ${lanes.map((l) => `${l.name} (${l.files.length})`).join(', ')}`);
  const runLane = async (lane) => {
      const t0 = Date.now();
      const dir = path.join(E2E, '.lanes', lane.name);
      const r = await run('npx', ['playwright', 'test', ...lane.files, '--reporter=blob,line', ...passThrough], {
        env: {
          E2E_LANE: lane.name,
          E2E_SPLIT: macOnly ? 'mac' : cloud ? 'cloud' : '',
          E2E_BASE_URL: BASE_URL,
          E2E_SEED_FILE: path.join(dir, 'seed.json'),
          E2E_AUTH_DIR: path.join(dir, 'auth'),
          // Each lane its own folder: a blob reporter empties its folder when it starts.
          PLAYWRIGHT_BLOB_OUTPUT_DIR: path.join(RUN, 'blobs-by-lane', lane.name),
          FORCE_COLOR: '0',
        },
        // One lane alone (the cloud checks): show its progress as it goes.
        quiet: lanes.length > 1,
        logFile: path.join(RUN, `lane-${lane.name}.log`),
      });
      const tail = r.out.trim().split('\n').slice(-3).join(' | ');
      log(`lane ${lane.name} done in ${Math.round((Date.now() - t0) / 1000)} s: ${tail}`);
      return { lane: lane.name, code: r.code };
  };
  // The lanes side by side, up to lanesAtOnce at a time (--in-turn: one
  // after another, each still on its own accounts); then the quiet lane
  // alone (e2e/lanes.mjs, QUIET).
  const queue = lanes.filter((l) => l.name !== 'quiet');
  const results = [];
  const atOnce = inTurn ? 1 : lanesAtOnce;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
      while (queue.length) results.push(await runLane(queue.shift()));
    }),
  );
  const quiet = lanes.find((l) => l.name === 'quiet');
  if (quiet) {
    log(`the other lanes are done; now the timing specs, alone: ${quiet.files.join(', ')}`);
    // They measure frames a second and freezes, so wait (up to 5 minutes)
    // for the machine to settle after the other lanes: the 1-minute load
    // average lags, and a busy processor would fail them. Half the processors
    // free: with all of them still busy, the same code drew anywhere from 23
    // to 38 frames a second, and a steady 35 once the machine was calm.
    const calm = cpus().length / 2;
    const until = Date.now() + 300_000;
    while (loadavg()[0] > calm && Date.now() < until) await new Promise((r) => setTimeout(r, 5_000));
    log(`${loadavg()[0] > calm ? 'still busy, starting anyway' : 'machine settled'} (load ${loadavg()[0].toFixed(1)}).`);
    results.push(await runLane(quiet));
  }

  // ---- 6. one report ----
  for (const lane of lanes) {
    const dir = path.join(RUN, 'blobs-by-lane', lane.name);
    if (!existsSync(dir)) continue;
    for (const zip of readdirSync(dir).filter((f) => f.endsWith('.zip'))) copyFileSync(path.join(dir, zip), path.join(RUN, 'blobs', `lane-${lane.name}-${zip}`));
  }
  await run('npx', ['playwright', 'merge-reports', '--reporter=html,json', path.join(RUN, 'blobs')], {
    env: { PLAYWRIGHT_JSON_OUTPUT_NAME: path.join(RUN, 'results.json'), PLAYWRIGHT_HTML_OPEN: 'never' },
    quiet: true,
  });
  const summary = summarize(path.join(RUN, 'results.json'));
  exitCode = results.every((r) => r.code === 0) && summary.failed === 0 ? 0 : 1;
  console.log('');
  console.log(
    `${isFull ? 'Full suite' : macOnly && !onlyLane ? 'Mac-only tests' : onlyLane ? `Lane ${onlyLane}` : 'Browser tests'}: ${summary.passed} passed, ${summary.failed} failed, ${summary.flaky} flaky, ${summary.skipped} skipped, ${summary.didNotRun} didn't run, in ${secs()}.`,
  );
  for (const f of summary.failures) console.log(`  FAILED  ${f}`);
  if (summary.failed || summary.flaky) console.log('Details: npx playwright show-report; each lane\'s log is in e2e/.run/.');
  if (!isFull && !onlyLane && !macOnly) console.log('This was not the full suite. The full suite (the cloud checks, or npm run test:e2e) must pass before any deploy.');
} catch (err) {
  console.error(err.message ?? err);
  exitCode = 1;
} finally {
  killAll();
  release();
}
process.exit(exitCode);

// ---- helpers ----
function readDevEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

async function waitForServer() {
  for (let i = 0; i < 360; i += 1) {
    try {
      const res = await fetch(`${BASE_URL}/login`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('The app did not start within 3 minutes (e2e/.run/server.log).');
}

/** A fingerprint of everything that goes into the build: same fingerprint, same build. */
function buildStamp() {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const h = createHash('sha256');
  h.update(git('rev-parse', 'HEAD'));
  h.update(git('diff', 'HEAD', '--binary'));
  for (const f of git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean).sort()) {
    if (/^(e2e|docs|supabase\/tests|test-results|playwright-report)\//.test(f)) continue;
    h.update(f);
    try {
      h.update(readFileSync(path.join(ROOT, f)));
    } catch {}
  }
  // What the build bakes in (not the per-run signing key, which only the server reads).
  h.update(JSON.stringify(Object.entries(appEnv).filter(([k]) => /^(NEXT_PUBLIC_|STEMWISE_)/.test(k)).sort()));
  h.update(process.version);
  return h.digest('hex');
}
