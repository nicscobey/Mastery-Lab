#!/usr/bin/env node
// Runs the STEMwise database tests.
//
//   node run-tests.mjs                     all *.test.mjs files
//   node run-tests.mjs concurrency.test.mjs one file
//
// Without DATABASE_URL: starts an embedded PostgreSQL 17, applies the
// Supabase stand-in and every migration, runs the tests, then deletes it.
// With DATABASE_URL: uses that LOCAL database (e.g. after `supabase db reset`);
// non-local hosts are refused.
//
// Embedded only, to reproduce behaviour before a fix:
//   MASTERY_MIGRATIONS_UNTIL=<version>   apply migrations up to and including it
//   MASTERY_MIGRATIONS_SKIP=<v1>,<v2>    skip these migration versions
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabaseUrl } from './lib/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

let embedded;
if (process.env.DATABASE_URL) {
  assertLocalDatabaseUrl(process.env.DATABASE_URL);
  console.log('Using DATABASE_URL (local). Migrations must already be applied, e.g. with `supabase db reset`.');
} else {
  const { startEmbedded } = await import('./lib/embedded.mjs');
  embedded = await startEmbedded({
    until: process.env.MASTERY_MIGRATIONS_UNTIL,
    skip: (process.env.MASTERY_MIGRATIONS_SKIP ?? '').split(',').map((v) => v.trim()).filter(Boolean),
  });
  process.env.DATABASE_URL = embedded.url;
}

const requested = process.argv.slice(2);
const files = (requested.length
  ? requested
  : fs.readdirSync(here).filter((f) => f.endsWith('.test.mjs')).sort()
).map((f) => path.resolve(here, f));

const exitCode = await new Promise((resolve) => {
  // A test that never finishes fails after 3 minutes (the longest takes about
  // 25 s), so the run can't hang with no output. stopped-tests.mjs keeps it from
  // spoiling the tests after it.
  const child = spawn(process.execPath, ['--import', new URL('./lib/stopped-tests.mjs', import.meta.url).href, '--test', '--test-concurrency=1', '--test-timeout=180000', ...files], {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => resolve(code ?? 1));
});

if (embedded) {
  await embedded.stop();
}
process.exit(exitCode);
