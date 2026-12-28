// A test that runs out of time, or fails half way, can't spoil the tests after
// it (lib/stopped-tests.mjs). Runs lib/stopped-tests.fixture.mjs, where some do.
import * as runner from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const file = (name) => new URL(`./lib/${name}.mjs`, import.meta.url);

runner.test('a test that runs out of time or fails half way leaves nothing to the next one', { skip: !runner.getTestContext && 'the runner in this Node ends the whole file' }, async () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // or it would report to this run
  const child = spawn(process.execPath, ['--import', file('stopped-tests').href, '--test', '--test-reporter=tap', fileURLToPath(file('stopped-tests.fixture'))], { env });
  let out = '';
  for (const from of [child.stdout, child.stderr]) from.on('data', (d) => { out += d; });
  await new Promise((resolve) => child.on('exit', resolve));
  const results = [...out.matchAll(/^ *(not ok|ok) \d+ - (.*)$/gm)].map((m) => [m[2], m[1]]);
  assert.equal(results.length, 10, out);
  for (const [name, result] of results) assert.equal(result, name.startsWith('good') ? 'ok' : 'not ok', `${name}\n${out}`);
});
