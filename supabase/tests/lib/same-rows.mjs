// Everything a person can read, before and after a change to the database's
// functions or views: every table and view in public that signed-in people may
// select from, and the named checks. The change is undone and redone inside one
// transaction, so both see the same data at the same moment.
import { readFileSync } from 'node:fs';

export const before = (name) => readFileSync(new URL(`./${name}-before.sql`, import.meta.url), 'utf8');

/** One hash and count for each thing `uid` can read (null: nobody signed in). In the caller's transaction, whose role it puts back. */
export async function readable(s, uid, relations, checks = {}) {
  const role = uid ? 'authenticated' : 'anon';
  await s.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [uid ? JSON.stringify({ sub: uid, role }) : '', uid ?? '']);
  await s.query(`set local role ${role}`);
  const out = {};
  const ask = async (name, sql) => {
    await s.query('savepoint asking');
    try {
      const [r] = await s.query(sql);
      out[name] = `${r.n} rows ${r.h}`;
    } catch (error) {
      out[name] = `refused: ${error.code} ${error.message}`;
      await s.query('rollback to savepoint asking');
    }
    await s.query('release savepoint asking');
  };
  for (const name of relations) await ask(name, `select count(*)::int as n, md5(string_agg(x::text, '|' order by x::text)) as h from ${name} x`);
  for (const [name, sql] of Object.entries(checks)) await ask(name, sql);
  await s.query('reset role');
  return out;
}

/** The tables and views signed-in people may select from. */
export const relationsOf = async (s) =>
  (await s.query(`select format('%I.%I', n.nspname, c.relname) as r from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and has_table_privilege('authenticated', c.oid, 'select') order by 1`)).map((x) => x.r);
