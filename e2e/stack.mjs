// The browser tests' own local Supabase, separate from the one `npm run dev`
// uses (which holds your hand-test accounts and is never reset). e2e/run.mjs
// empties this one before every run, so every run starts from a clean
// database with exactly the migrations in supabase/migrations, and the
// database never fills up with old test accounts (which slowed some pages
// until they timed out).
//
// It lives in e2e/.stack (not committed): a copy of supabase/config.jsonc
// with its own name and ports (553xx instead of 543xx), and the same
// migrations. The first run starts it (a minute or so); later runs reuse it.
// To free its memory: npx supabase stop --workdir e2e/.stack
//
// Safety: it only ever resets a database that reports this stack's own name
// and port, on this machine. Anything else stops the run.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const STACK_ID = 'mastery-lab-e2e';
export const STACK_DB_PORT = '55322';
const PORTS = { 54320: 55320, 54321: 55321, 54322: 55322, 54323: 55323, 54324: 55324, 54327: 55327, 54329: 55329, 8083: 8183 };
// Not needed by the browser tests: the dashboard, logs, and image and
// function servers. Leaving them off saves about 1.5 GB of memory.
const SKIP = 'studio,logflare,vector,imgproxy,edge-runtime,postgres-meta,supavisor';

const sb = (root, args, opts = {}) =>
  execFileSync('npx', ['supabase', ...args, '--workdir', path.join(root, 'e2e', '.stack')], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });

/** Writes e2e/.stack from supabase/config.jsonc (every time, so it follows changes there). */
function writeStack(root) {
  const dir = path.join(root, 'e2e', '.stack', 'supabase');
  mkdirSync(dir, { recursive: true });
  let config = readFileSync(path.join(root, 'supabase', 'config.jsonc'), 'utf8');
  config = config.replace(/"project_id":\s*"[^"]*"/, `"project_id": "${STACK_ID}"`);
  for (const [from, to] of Object.entries(PORTS)) config = config.replaceAll(new RegExp(`\\b${from}\\b`, 'g'), String(to));
  // Sign-in links go to the test app, not to `npm run dev`.
  config = config.replaceAll('http://127.0.0.1:3000', 'http://127.0.0.1:3200').replaceAll('http://localhost:3000', 'http://localhost:3200');
  // The tests seed their own data.
  config = config.replace(/("seed":\s*\{[^}]*?"enabled":\s*)true/, '$1false');
  const file = path.join(dir, 'config.jsonc');
  if (!existsSync(file) || readFileSync(file, 'utf8') !== config) writeFileSync(file, config);
  // The same service versions as the hosted project (the CLI pins them in
  // supabase/.temp when linked). Only the version files: never the link itself.
  mkdirSync(path.join(dir, '.temp'), { recursive: true });
  for (const f of ['postgres-version', 'storage-version', 'gotrue-version', 'rest-version', 'storage-migration']) {
    const from = path.join(root, 'supabase', '.temp', f);
    const to = path.join(dir, '.temp', f);
    if (existsSync(from) && (!existsSync(to) || readFileSync(from, 'utf8') !== readFileSync(to, 'utf8'))) writeFileSync(to, readFileSync(from, 'utf8'));
  }
  const link = path.join(dir, 'migrations');
  if (!existsSync(link)) symlinkSync(path.join('..', '..', '..', 'supabase', 'migrations'), link);
}

function status(root) {
  try {
    return JSON.parse(sb(root, ['status', '-o', 'json']));
  } catch {
    return null;
  }
}

function assertOurs(st) {
  const db = new URL(st.DB_URL);
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(db.hostname) || db.port !== STACK_DB_PORT) {
    throw new Error(`Refusing to reset ${db.hostname}:${db.port}: it isn't the browser tests' own database (port ${STACK_DB_PORT}).`);
  }
}

/**
 * Starts the stack if needed, empties its database and applies every
 * migration, and stores a fresh lab score signing key (made up for this run,
 * used nowhere else). Returns `supabase status` and the key for the app.
 */
export async function freshStack(root, log) {
  writeStack(root);
  let st = status(root);
  if (!st?.DB_URL) {
    log('starting the browser tests\' own local Supabase (first run: about a minute)…');
    try {
      sb(root, ['start', '-x', SKIP]);
    } catch (first) {
      // Once more after a clean stop: a container can fail to start for a
      // passing reason (a port not yet free on a cloud computer).
      log(`starting it failed; stopping it and trying once more:\n${String(first.stderr ?? first.message).slice(-500)}`);
      try {
        sb(root, ['stop', '--no-backup']);
      } catch {}
      try {
        sb(root, ['start', '-x', SKIP]);
      } catch (err) {
        throw new Error(`Could not start the browser tests' Supabase:\n${err.stderr ?? err.message}`);
      }
    }
    st = status(root);
    if (!st?.DB_URL) throw new Error('The browser tests\' Supabase did not report its addresses after starting.');
  }
  assertOurs(st);
  log('emptying the test database and applying every migration…');
  try {
    sb(root, ['db', 'reset', '--no-seed', '--yes']);
  } catch (err) {
    throw new Error(`Resetting the browser tests' database failed:\n${(err.stderr ?? err.message).slice(-3000)}`);
  }
  st = status(root);
  assertOurs(st);

  // A signing key for this run only (lib/labs/signing.ts reads "id:hex"); id 90,
  // so it never meets the ids the database tests use (1, 7, 8).
  const secret = randomBytes(32).toString('hex');
  process.env.DATABASE_URL = st.DB_URL;
  const { Session } = await import('../supabase/tests/lib/db.mjs');
  const s = await Session.open('e2e-stack');
  try {
    await s.owner(`insert into private.lab_signing_keys (id, secret) values (90, decode($1, 'hex'))`, [secret]);
  } finally {
    await s.close();
  }
  return { status: st, statusText: JSON.stringify(st), signingKey: `90:${secret}` };
}
