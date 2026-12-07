# Browser tests

Playwright tests for the class pages (navigation redesign phase 2).

```sh
npx supabase start          # once; the tests need the local stack
npm run test:e2e            # seeds, then runs every test
npm run test:e2e -- e2e/02  # one file (still seeds first)
npx playwright show-report  # the last run's report
```

- **Local only.** `local-supabase.mjs` reads the addresses from
  `supabase status` and stops unless the API and database are on
  127.0.0.1/localhost. The app runs on its own dev server at
  http://127.0.0.1:3200 (build folder `.next-e2e`), pointed at the local
  Supabase, so it can run next to your `npm run dev`.
- **Seed.** `seed.mjs` adds a fresh teacher, a student, a teacher with no
  classes, two classes (Chemistry with Periods 2, 3, 5 and three units;
  Physics with Period 1), skills, practice and answers. Every run adds new
  accounts (names end in a run tag), so runs don't depend on each other.
  Accounts and ids go to `e2e/.seed.json`; the password is in `seed.mjs`
  (local test accounts only).
- **Order.** The files run in name order, one at a time, and each file's
  tests run in order: later tests start where earlier ones left the data.
- **Screenshots** of the main pages are saved to `e2e/screenshots/` on every
  run (not committed).
