// The browser tests only ever run against the LOCAL Supabase (supabase start)
// and a local app. This reads the local stack's addresses from
// `supabase status` and refuses anything that isn't on this machine.
// Never print the keys it returns.
import { execFileSync } from 'node:child_process';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function assertLocal(url, what) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    throw new Error(`${what} is not a valid URL.`);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to run the browser tests: ${what} points at "${host}", not this machine.`);
  }
}

export function localSupabase() {
  let status;
  try {
    // e2e/run.mjs asks `supabase status` once and passes the answer on, so the
    // many fixture scripts don't each wait for it. Checked the same way below.
    status = JSON.parse(
      process.env.E2E_SUPABASE_STATUS ??
        execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
    );
  } catch {
    throw new Error('Local Supabase is not running. Start it with `npx supabase start`.');
  }
  const apiUrl = status.API_URL;
  const dbUrl = status.DB_URL;
  const publishableKey = status.PUBLISHABLE_KEY || status.ANON_KEY;
  if (!apiUrl || !dbUrl || !publishableKey) throw new Error('`supabase status` did not report the local URLs and key.');
  assertLocal(apiUrl, 'the Supabase API URL');
  assertLocal(dbUrl, 'the database URL');
  return { apiUrl, dbUrl, publishableKey };
}
