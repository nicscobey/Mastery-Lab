# faster-my-tests: a student's list of assessments loads about 12 times faster

Branch `faster-my-tests`, from `main` at `6712b54`. One migration. Nothing
a student or teacher sees changes; only the speed.

## The cause, in plain words

`my_tests` is the database lookup behind a student's Home page, class page
and assessment pages. For every assessment it works out the student's
dates, attempts, lock and counted score. Two things made that slow:

1. **The small helper lookups were re-planned on every call.** Questions
   like "what is this student's own due time?" are tiny functions. Written
   in plain SQL and called from inside another function, PostgreSQL 17
   plans each one from scratch every time it runs: about 1 to 2 ms of
   planning for about 0.03 ms of real work. `my_tests` calls them
   thousands of times.
2. **The same answer was worked out again and again.** Where a value was
   used in several places, PostgreSQL pasted the whole lookup into each
   place. To score one attempt, the student's due time was looked up 12
   times; "are results shown?" up to 9 times per assessment. The "results
   after close" rule also checks every classmate's close time, so the cost
   grew with class size.

Together, a student with many classes and attempts waited tens of seconds,
and on a busy Mac it passed the database's 8-second limit.

## The fix

Migration `20270218120000_mastery_lab_faster_my_tests.sql`:

- The 4 helper lookups (a student's time multiplier, open, due and close
  time) and the 3 scoring functions (one attempt's late-adjusted score,
  the counted attempt, the counted score) are rewritten in PL/pgSQL, which
  keeps its plan for the whole connection. Same names, arguments, results,
  owner, grants and security mode. Each lookup is by a unique key; `limit
  1` keeps the old "first row" behaviour anyway.
- Inside the scoring function and the `my_tests` view, each value is
  worked out once and reused (`offset 0`), instead of being pasted into
  every place that uses it.
- The view keeps exactly the same columns, and still runs as the student
  (`security_invoker`), so every row-level rule still applies.

Stored scores, grades and attempts are only read, never changed. The
8-second limit is unchanged.

## Before and after

Measured on the browser-test database (not the hand-test one), as a
student in 6 classes with 240 assessments (40 per class, 10 questions
each), 30 students per period, about 29,000 attempts in all. Tool:
`node supabase/tests/bench/my-tests-bench.mjs build` then `measure`
(15 runs each).

| Lookup | Before (median) | After (median) |
|---|---|---|
| Whole list (Home and class pages) | 27.3 s | 2.3 s |
| One assessment (an assessment page) | 257 ms | 40 ms |

A second check with old and new side by side on the same data, each
inside a transaction that is rolled back: 22.1 s before, 1.8 s after,
and identical rows.


## Tests

`supabase/tests/faster-my-tests.test.mjs` (5 tests). It loads the old
definitions (`supabase/tests/lib/my-tests-before.sql`) next to the new
ones inside a transaction that is rolled back, and compares them **as each
student**, as the teacher and as the system:

1. Every student's whole list is identical before and after.
2. Named cases: a draft (not shown), an archived period and an archived
   assessment (not shown), an upcoming one (locked), a student's own later
   Due and own time limit, extra time, extra attempts after using them up,
   used-up attempts, a late score with the late rule applied, one
   excused from it and one overridden by the teacher, average vs highest
   counting, results after close (with a classmate still on extra time),
   released and not-yet-released "by hand" results.
3. Every helper and scoring function gives the same answer for every
   assessment × student and every attempt.
4. A removed student sees nothing; re-added, they see the same list and
   the same attempt as before.
5. The teacher's gradebook still shows the late and overridden scores.

The test passes with the migration and without it (so it describes
today's behaviour). Changing a due time by one minute in the new code
makes it fail.

## Decisions to look at

1. **The counted-attempt lookup and the "every attempt" lookup stay
   separate.** Merging them would be a little faster, but they check
   ownership in slightly different ways, so an edge case could change.
   Not worth it.
2. **The benchmark script stays in the repo** (`supabase/tests/bench/`).
   It only runs against the browser-test database and refuses any other.
3. **No timings from the live site yet.** The query below shows them.

## Database can go live before the code?

**Yes.** Same function names, arguments and results, and the same view
columns. The app code doesn't change at all on this branch.

## Spot check after deploy (read-only)

```sql
select p.proname, l.lanname
from pg_proc p join pg_language l on l.oid = p.prolang
where p.pronamespace = 'private'::regnamespace
  and p.proname in ('test_student_multiplier','test_student_close_at',
    'test_student_due_at','test_student_opens_at','test_attempt_graded',
    'test_counted_attempt','test_counted_score')
order by 1;
```

All 7 rows should say `plpgsql`.

## Live timings (read-only, paste into Supabase SQL editor)

```sql
select calls,
       round(mean_exec_time) as avg_ms,
       round(max_exec_time)  as slowest_ms,
       left(regexp_replace(query, '\s+', ' ', 'g'), 90) as query
from extensions.pg_stat_statements
where query ilike '%my_tests%'
order by total_exec_time desc
limit 10;
```

Run it before the deploy and a few days after. To start a clean count
after deploying: `select extensions.pg_stat_statements_reset();` (only
clears the timing counters, no data).

## Checks

Local, on the latest commit:

- Typecheck: pass. Lint: pass (old copies of the code in
  `.claude/worktrees` are left out, as in the cloud). Unit tests: 799
  of 799 pass. Build: pass.
- Database suite: 627 of 627 pass.
- Full browser suite (`npm run test:e2e -- --in-turn`, includes the
  3D labs and the Mac-only photo specs): 554 passed, 0 failed, 0 flaky,
  18 skipped (the usual ones), in 72 min. No reruns.

Note: `pdf-lib` and `pdfjs-dist` were missing from this Mac's installed
packages (the lock file had them). `npm ci` reinstalled them; the lock
file didn't change.

## Hand test

Use a student account on the local site (`npm run dev`).

1. Open the student's Home page. It should look the same as before and
   load without a long wait.
2. Open one of their classes. The same assessments, in the same order,
   with the same dates and Open / Locked / Closed labels.
3. Open an assessment they have finished. Same score and attempts used
   as before.
4. Open one with a later Due just for this student (if you have one).
   It shows their own date.
5. As the teacher, open the gradebook for that class. Scores look the
   same as before.
