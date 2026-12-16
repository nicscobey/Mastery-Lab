# skill-status-speed: the skill-status query, fast

Your decision of 2026-12-13: fix the slow student skill-status query,
ahead of anything else after the density lab. Branch
`skill-status-speed`, from `main` (it needs nothing from the other
branches). Not pushed, not deployed.

**Why:** the full browser run kept failing on student and teacher pages
that read `student_skill_status` (Home, a student's pages, Students). The
database log showed that query cancelled at the 8-second limit. On the
local data, one student's own rows took 7–8 seconds under load.

## Migrations

One: `20261229130000_mastery_lab_skill_status_speed.sql`, applied to the
local database only (in one transaction, by psql).

- **The view `public.student_skill_status`, rewritten, same rows.**
  - Before, it worked out answers and proficiency for every student and
    class, then joined them with a full join. Its columns were
    `coalesce(answers', proficiency's)`, and a filter such as
    `student_id = me` can't pass through that. So every query worked out
    the whole view (every answer in the database, each checked against
    its read rule) and then kept one student's rows.
  - Now answers and proficiency are one list, grouped once by class,
    student and skill. A filter on the student or the class goes straight
    to the tables, so only those rows are read.
  - The same columns, types and order (`create or replace view`), the
    same `security_invoker` and the same grants.
- **Two indexes**, so "this student's rows" is a lookup:
  `question_responses (student_id, objective_id)` and
  `objective_mastery (student_id, objective_id)`.

**Can the database go first?** Yes. No code changes; the app reads the
same view with the same columns. Undo: put back the old view text from
`20261210120000` section 6 (the indexes can stay).

## Same rows: tested

On the local data (83,246 answers, 8,333 proficiency rows, 7,023
students), the new view was created beside the old one and compared, then
removed:

- **The whole view, no read rules:** 7,817 rows each, identical (every
  student's rows).
- **As the student, signed in as each one:** 79 students, all identical.
  The set covers the 15 with the most answers, students proficient
  without answers in that practice, students removed from a period, in
  archived classes, in more than one class, with more than 10 answers on
  one skill, with no answers at all, and 30 picked at random. 50 had
  rows.
- **As the teacher:** 25 teachers, each reading their class
  (`course_id = …`), all identical.
- **Not every one of the 7,023 students as themselves:** the old view
  takes 3–8 seconds a student on this machine, about 6–15 hours for all
  of them. The whole-view comparison covers every student's rows; the
  read rules are the same for both views, and the 104 signed-in
  comparisons check them. If you want the full signed-in pass anyway, it
  can run overnight.
- **In the DB suite, permanently:** `skill-status-speed.test.mjs`
  rebuilds the old view word for word and compares on fixture data as
  each student, their teacher and another teacher.

## Speed, as a student

The heaviest student's own rows (`student_id = me`, what Home and the
student pages ask), signed in as that student; and a teacher's whole
class (`course_id = …`, the Students page). Old and new were run in turn,
three times each, in the same minute. The Mac was very busy (load around
160), so all the numbers are slow, but they're slow alike:

| Query | Before | After |
|---|---|---|
| Student: their own rows | 2.5–2.9 s | 5–23 ms |
| Teacher: one class | 2.4–2.9 s | 4–11 ms |

Earlier, with the load around 60, the same student query took 7.0–8.4 s
(the limit is 8 s), which is why the browser tests failed. Over the 79
students in the comparison: 236 s in all before, 5.6 s after (before the
indexes were added).

## Security

Unchanged. The view runs as the caller (`security_invoker`), so every
table's read rules apply as before: a student sees only their own rows, a
teacher their own classes' students. The tests compare old and new as
each student, as their teacher and as another teacher.

## Decisions

1. **Indexes as well as the rewrite.** The rewrite alone lets the filter
   reach the tables, but neither table had an index starting with the
   student, so Postgres 17 would still read every row to find one
   student's. The two indexes are small (1.0 MB and 0.4 MB locally). On
   the hosted database, building them briefly holds up new answers being
   saved (a fraction of a second at that size).
2. **A permanent test against the old definition.** The DB test rebuilds
   the old view from the migration that made it, word for word, and
   compares it with the new one on fixture data, as each user (old test
   data can't drift into it). It also checks the query plan: the
   student's or the class's filter reaches the table scans.

## Checks

All run on this branch with `main` merged in.

- Typecheck: clean. Lint (`eslint .`): clean. Build: passes.
- Unit tests: 384/384.
- DB suite: 312/313. The one failure was `grades.test.mjs` "late work
  raised the share but not the grade", a deadline race while the machine
  was loaded; a rerun of that file passed 14/14.
- Browser, Chromium: 241/242. The one failure was spec 04 test 26: the
  page landed on the new practice, but had already removed `?new=1`
  from the address before the test checked it (a timing race; this branch
  changes no page code). A rerun of spec 04 passed 10/10.
- Browser, WebKit: 15/15.

Rerun 2026-12-15 with `density-lab` merged in (what goes live):

- Typecheck, lint and build clean; unit 410/410; DB suite 322/322.
- Browser, full run (Chromium and WebKit): 237 passed, 2 failed, 8 not run
  because they follow a failure. Specs 15-21 rerun: 49/49.
  - Spec 18 (the live view when a student comes back to full screen) failed
    in both full runs of the day and passed in both smaller ones; spec 21
    needs the quiz spec 18 hands in. These branches don't touch that code,
    but the live view can lag behind a student's return: worth a look.
- Dry run on the hosted database: exactly `20261229120000` and
  `20261229130000`.

Rerun 2026-12-16 with the live `main` merged in (density's migration is
`main`'s, word for word; this branch adds only its own migration, test and
this doc):

- Typecheck, lint and build clean; unit 425/425; DB suite 325/325.
- Browser, every spec outside the labs, Chromium and WebKit: 228 passed, 1
  failed, 7 not run because they follow it. Specs 12 and 13 then took
  three reruns: the first two had one failure each, the third passed
  19/19, unchanged. The lab specs weren't repeated: the app code is the
  same as `main`'s, which passed them earlier the same day.
  - Spec 12 "Lena's report" failed twice, and not because of this branch
    (the page doesn't read this view): **a click made in the first moment
    after a page appears can be lost.** The browser never asks for the next
    page; a second click works. On a local production build: 0 of 40
    clicks at normal speed, 11 of 20 with the processor slowed 6 times. It
    was there before this branch, so slow Chromebooks may meet it. Not
    fixed here.
  - Spec 12 "Assign a draft practice" failed once, with the machine busy
    (the page still said Draft after 15 seconds). Cause not traced.

## Spot check (after the database update)

Read-only: `npx supabase db query --remote --read-only -f <file>`.
Expect: `runs_as_caller`, `new_view` and `signed_in_can_read` true,
`anon_can_read` false, 2 new indexes, the same 8 columns.

```sql
select
  (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.student_skill_status'::regclass) as runs_as_caller,
  (select string_agg(attname, ', ' order by attnum) from pg_attribute
    where attrelid = 'public.student_skill_status'::regclass and attnum > 0) as columns,
  pg_get_viewdef('public.student_skill_status'::regclass) like '%UNION ALL%' as new_view,
  has_table_privilege('authenticated', 'public.student_skill_status', 'select') as signed_in_can_read,
  has_table_privilege('anon', 'public.student_skill_status', 'select') as anon_can_read,
  (select count(*) from pg_indexes where schemaname = 'public'
     and indexname in ('question_responses_student_idx', 'objective_mastery_student_idx')) as new_indexes;
```

## Hand test

Nothing on screen changes, so there's little to judge by eye:

1. As the seeded student, open **Home**: it loads at once, and the
   skills it shows as proficient are the same as before.
2. As the teacher, open a class's **Students** page and one student's
   page: the skill statuses ("Proficient", "Developing", last 10) are as
   before, and the pages load quickly.
