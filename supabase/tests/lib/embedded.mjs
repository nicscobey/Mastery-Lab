// Starts a throwaway PostgreSQL 17 server (official binaries via the
// embedded-postgres package), applies the Supabase stand-in and the
// migrations, and returns a DATABASE_URL for the non-superuser "postgres" role.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '..', '..', 'migrations');
const DB = 'mastery_lab_test';

export async function startEmbedded({ until, skip = [] } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mastery-lab-pg-'));
  const port = 55400 + Math.floor(Math.random() * 500);
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'supabase_admin',
    password: 'supabase_admin',
    port,
    persistent: false,
    // UTF-8 like the hosted and local Supabase databases. Without it the
    // encoding follows the shell's locale, and a shell with none set gets
    // SQL_ASCII: then a long dash ("2026–27") is three separate bytes and
    // text checks that are right on the real database fail here.
    initdbFlags: ['--encoding=UTF8', '--locale=en_US.UTF-8'],
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  const stop = async () => {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  };

  try {
    const base = { host: '127.0.0.1', port };
    const bootstrap = new pg.Client({ ...base, user: 'supabase_admin', password: 'supabase_admin', database: 'postgres' });
    await bootstrap.connect();
    await bootstrap.query(`create database ${DB}`);
    // UTC, like the hosted and local Supabase databases. Otherwise it takes the
    // computer's own time zone, and a time comes back as the day before it is
    // in UTC: on a Mac in California, tests that compare days fail every evening.
    await bootstrap.query(`alter database ${DB} set timezone to 'UTC'`);
    await bootstrap.end();

    const admin = new pg.Client({ ...base, user: 'supabase_admin', password: 'supabase_admin', database: DB });
    await admin.connect();
    await admin.query(fs.readFileSync(path.join(here, 'supabase-stub.sql'), 'utf8'));
    await admin.end();

    // Apply migrations as the non-superuser "postgres", like Supabase does.
    const owner = new pg.Client({ ...base, user: 'postgres', password: 'postgres', database: DB });
    await owner.connect();
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .filter((f) => !until || f.split('_')[0] <= until)
      .filter((f) => !skip.includes(f.split('_')[0]));
    for (const file of files) {
      try {
        await owner.query('begin');
        await owner.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
        await owner.query('commit');
      } catch (error) {
        await owner.query('rollback').catch(() => {});
        throw new Error(`Migration ${file} failed: ${error.message}`);
      }
    }
    await owner.end();
    console.log(`Embedded PostgreSQL 17 on port ${port}: applied ${files.length} migration(s).`);
    return { url: `postgresql://postgres:postgres@127.0.0.1:${port}/${DB}`, stop };
  } catch (error) {
    console.error(error.message); // before stopping: that ends the open connections, which can hide it
    await stop();
    throw error;
  }
}
