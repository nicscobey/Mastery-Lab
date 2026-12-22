# release-dec21c: photo hand-ins, two bug fixes, the class grade, bigger Salty

Branch `release-dec21c`, from `main` at `90e5971`. Nic asked for each to go
live once it passes its tests (Dec 21).

## What was merged, in order

1. `hand-in-scan`: the camera waits for a page and crops to it; a build with
   a Supabase secret key in the public settings now stops. No migration.
2. `hand-test-fixes`: pictures in bulleted lists are kept; the Units page no
   longer freezes on a big class. No migration.
3. `class-grade`: the overall class grade. Two migrations.
4. `bigger-salty`: a bigger Salty, bigger question text, zoom. No migration.

The only conflict was `docs/review/README.md`; every entry was kept.

## Migrations

`20270217120000_mastery_lab_class_grade.sql` and
`20270217130000_mastery_lab_category_required.sql`. The database goes first,
then the code. What they do and the spot check: `docs/review/class-grade.md`.
The dry run against the live database listed exactly these two.

## Changed on this branch

- Spec 87, "adding a lab with Assign now": it opened the lab already in the
  unit instead of the one just added, because the list hadn't refreshed yet.
  It now opens the new one. Every check in it stayed.

- Browser tests: `npm run test:e2e -- --in-turn` runs the same full suite one
  lane after another. On this Mac that took 74 minutes and kept it cool.
- `--one-lane` can fail spec 48: spec 15 adds a question to a skill that 48
  then practices. Use `--in-turn` instead.

## Checks

- Typecheck, lint and build: clean.
- Unit tests: 799 passed, 0 failed.
- Database suite: 622 passed, 0 failed.
- **Full suite: 554 passed, 0 failed, 0 flaky, 18 skipped** (Chromium and
  WebKit; the skipped ones only apply to one of the two), run with
  `--in-turn` (below).
- Earlier full runs that night were stopped after failures. The Mac was
  overloaded and slowed itself down (heat), and pages timed out. Of the specs
  that failed in the first, all passed when run alone.
- Not tested: a real camera with a real page, and pinch zoom on a real
  trackpad. The hand tests cover both.

## Hand test

Each branch's review doc has its own hand test: `hand-in-scan.md`,
`hand-test-fixes.md`, `class-grade.md` and `bigger-salty.md`.
