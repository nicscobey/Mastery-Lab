// Run by stopped-tests.test.mjs, never by itself. The tests called "stops" run
// out of time or fail on purpose, on the connection that the others use.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './db.mjs';

let s;
const seen = [];
const rows = async () => (await s.query('select n from stopped_tests.kept order by n')).map((r) => r.n);
before(async () => {
  s = await Session.open('stopped-tests');
  await s.query('drop schema if exists stopped_tests cascade; create schema stopped_tests; create table stopped_tests.kept (n int)');
  await s.query("create function stopped_tests.no() returns trigger language plpgsql as $$ begin raise exception 'the check'; end $$; create trigger no before delete on stopped_tests.kept for each row execute function stopped_tests.no()");
});
after(() => s.close());

const halfDone = async (n) => {
  await s.begin();
  await s.query('alter table stopped_tests.kept disable trigger user');
  await s.query('insert into stopped_tests.kept values ($1)', [n]);
};
/** The next test: its commit keeps its own row only, and the check still works. */
const next = (n, expected) => async () => {
  await s.owner('insert into stopped_tests.kept values ($1)', [n]);
  await sleep(1500); // the stopped test's code would ask again now
  assert.deepEqual(await rows(), expected);
  await assert.rejects(s.owner('delete from stopped_tests.kept'), /the check/);
};

test('stops while the database works', { timeout: 700 }, async () => {
  await halfDone(1);
  try {
    await s.query('select pg_sleep(20)');
  } finally {
    await s.commit().catch((e) => seen.push(e.message));
  }
});
test('good after that', next(2, [2]));

test('stops between two questions', { timeout: 700 }, async (t) => {
  const own = await Session.open('stopped-tests-own');
  t.after(() => own.close());
  await own.begin();
  await own.query('lock table stopped_tests.kept in access exclusive mode');
  await own.query('insert into stopped_tests.kept values (3)');
  await sleep(1200);
  await own.commit().catch((e) => seen.push(e.message));
  await s.owner('insert into stopped_tests.kept values (3)').catch((e) => seen.push(e.message));
  await Session.open('stopped-tests-late').catch((e) => seen.push(e.message));
});
test('good after an own connection', next(4, [2, 4]));

test('stops in a test inside it', { timeout: 700 }, async (t) => {
  await t.test('stops inside', async () => {
    await halfDone(5);
    await sleep(1200);
    await s.commit().catch((e) => seen.push(e.message));
  });
});
test('good after a test inside', next(6, [2, 4, 6]));

test('stops with an error, its transaction open', async () => {
  await halfDone(7);
  throw new Error('on purpose');
});
test('good after an error', next(8, [2, 4, 6, 8]));

test('good: everything asked late was refused', async () => {
  assert.equal(seen.length, 5, seen.join('\n'));
  for (const message of seen) assert.match(message, /ran out of time/);
  await s.query('drop schema stopped_tests cascade');
});
