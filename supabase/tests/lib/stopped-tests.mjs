// Loaded before every test file (run-tests.mjs). A test that runs out of time
// is reported, but its code carries on. On the connection it shares with the
// next test, that test's commit would keep its half-done work, triggers
// switched off included, and later files would fail for no reason of their own.
// So here, when a test runs out of time:
//   - its connections are ended by the database, which undoes what was open;
//     the ones it shared with other tests are opened again;
//   - whatever its code still asks is refused.
// A test that fails with a transaction open has that connection opened again too.
import * as runner from 'node:test';
import { Session } from './db.mjs';

const current = runner.getTestContext; // not in Node 22, where the limit ends the whole file
let asking = new Set(); // the tests (and tests inside them) that asked something since the last one ended
const stopped = new WeakSet();

if (current) {
  Session.asker = () => {
    const now = current();
    if (!now || now.name === '<root>') return undefined; // before, after and the hooks around each test
    if (stopped.has(now)) throw new Error('This test ran out of time, so the database no longer answers it.');
    asking.add(now);
    return now;
  };

  runner.afterEach(async (t) => {
    const why = t.passed ? null : t.error?.failureType;
    if (why === 'testTimeoutFailure') {
      for (const one of asking.add(t)) stopped.add(one);
      for (const session of [...Session.all]) await (asking.has(session.openedBy) ? session.end() : session.renew());
    } else if (why && why !== 'cancelledByParent') {
      for (const session of [...Session.all]) if (session.client.getTransactionStatus() !== 'I') await session.renew();
    }
    if (why !== 'cancelledByParent') asking = new Set();
  });
}
