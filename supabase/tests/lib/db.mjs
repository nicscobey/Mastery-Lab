// Database sessions for the tests. Each Session is its own connection, so
// several Sessions are genuinely concurrent PostgreSQL backends.
import pg from 'pg';
import { assertLocalDatabaseUrl } from './env.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Session {
  constructor(client, name, pid) {
    this.client = client;
    this.name = name;
    this.pid = pid;
  }

  static async open(name) {
    // Only ever a database on this machine (embedded, or local Supabase).
    assertLocalDatabaseUrl(process.env.DATABASE_URL);
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      application_name: `mastery-lab-test:${name}`,
      // A query whose answer never comes (a dead connection) fails the test
      // instead of hanging it; the server's own limit below is 60 s.
      query_timeout: 90_000,
    });
    await client.connect();
    // These settings are for this connection only (SET, not ALTER ROLE or
    // DATABASE): they change nothing for the app or the migrations.
    // Fail instead of hanging if a lock is never released. A transaction a
    // failed test leaves open (begin without commit or rollback) is ended by
    // the server after 30 idle seconds, so its locks don't outlive it.
    await client.query(
      `set lock_timeout = '20s'; set statement_timeout = '60s'; set idle_in_transaction_session_timeout = '30s'`,
    );
    const { rows } = await client.query('select pg_backend_pid() as pid');
    return new Session(client, name, rows[0].pid);
  }

  // Starts a transaction. With a user id, the rest of the transaction runs as
  // the "authenticated" role with Supabase-style JWT claims (auth.uid()).
  async begin(uid) {
    await this.client.query('begin');
    if (uid) {
      await this.client.query('set local role authenticated');
      await this.client.query(
        `select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
        [JSON.stringify({ sub: uid, role: 'authenticated' }), uid],
      );
    }
  }

  async query(sql, params = []) {
    return (await this.client.query(sql, params)).rows;
  }

  commit() {
    return this.client.query('commit');
  }

  rollback() {
    return this.client.query('rollback');
  }

  // One complete transaction as an authenticated user.
  async as(uid, sql, params = []) {
    await this.begin(uid);
    try {
      const rows = await this.query(sql, params);
      await this.commit();
      return rows;
    } catch (error) {
      await this.rollback().catch(() => {});
      throw error;
    }
  }

  // One complete transaction as the connecting role (postgres): fixtures,
  // inspection and deliberate corruption only.
  async owner(sql, params = []) {
    return this.as(null, sql, params);
  }

  close() {
    return this.client.end();
  }
}

// Resolves once `session` is waiting on a lock (row, transaction or advisory),
// as reported by pg_stat_activity. Used to make interleavings deterministic.
export async function waitUntilBlocked(monitor, session, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await monitor.query(
      'select wait_event_type, wait_event from pg_stat_activity where pid = $1',
      [session.pid],
    );
    if (rows[0]?.wait_event_type === 'Lock') {
      return rows[0].wait_event;
    }
    await sleep(15);
  }
  throw new Error(`${session.name} did not block on a lock within ${timeoutMs} ms`);
}

// Captures the outcome of a promise without throwing, so a test can start a
// call that is expected to block and inspect the result later.
export function settle(promise) {
  return promise.then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error }),
  );
}

// True if `promise` settles within `ms` (i.e. it was not blocked).
export async function settlesWithin(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  const result = await Promise.race([promise.then(() => 'settled', () => 'settled'), timeout]);
  clearTimeout(timer);
  return result === 'settled';
}
