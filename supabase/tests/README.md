# Mastery Lab database tests

These tests exercise the migrations in `../migrations` against a **local**
PostgreSQL database. They never touch a hosted Supabase project: the runner
refuses any `DATABASE_URL` whose host isn't `localhost`, `127.0.0.1` or `::1`.

The suite creates its own users, classes and grades, and it deliberately
corrupts data inside some tests. Only run it against a disposable local
database.

## Option A: embedded PostgreSQL 17 (no Docker, no Supabase CLI)

```bash
cd supabase/tests
npm install
npm test
```

The runner downloads the official PostgreSQL 17.12 binaries (through the
`embedded-postgres` package) and starts a throwaway server in a temporary
directory. It applies `lib/supabase-stub.sql`, a minimal stand-in for
Supabase's roles, `auth` schema and default privileges, with a
**non-superuser** `postgres`. It then applies every migration as `postgres`,
runs the tests and deletes the server.

**Run a single file:**

```bash
npm run test:catalog
npm run test:functional
npm run test:response-order
npm run test:concurrency     # about 1 minute; includes real deadline waits
npm run test:shuffle
```

**Reproduce behaviour before a fix** (embedded mode only):

```bash
# Before the response-order correction:
MASTERY_MIGRATIONS_SKIP=20261201120000 node run-tests.mjs response-order.test.mjs
# Before both corrections:
MASTERY_MIGRATIONS_UNTIL=20261130121000 node run-tests.mjs
```

## Option B: local Supabase (Docker + Supabase CLI)

The local stack is configured by `supabase/config.jsonc`. Don't run
`supabase link` or `supabase db push`; those target the hosted project.
If the CLI isn't installed globally, prefix the commands with `npx`.

```bash
# From the repository root.
supabase start             # local stack in Docker (applies migrations on first start)
supabase db reset          # optional: re-apply every migration to a clean LOCAL database

cd supabase/tests
npm install
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test
```

Afterwards, run `supabase db reset` again to discard the test data.

**If fixtures fail with `permission denied for table users`:** your local
Supabase doesn't let `postgres` insert into `auth.users`. Create users through
the local Auth API instead, or use Option A. The migrations themselves only
need `REFERENCES`, `TRIGGER` and `SELECT` on `auth.users`.

## What is covered

See `docs/database-design.md` §15 for the full list, including the 15
concurrent-session scenarios. The concurrency tests use separate connections
and confirm through `pg_stat_activity` that the second session is actually
waiting on a lock before the first commits, so the interleavings are
deterministic.
