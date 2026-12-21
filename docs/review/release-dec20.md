# release-dec20: everything finished, on one branch

The Dec 20 release ("deploy all"). Branch `release-dec20`, from the roadmap
chain at `61f4bf8` (every Canvas, units and pictures batch up to
`roadmap-dec20`, the doc-only branches and `syllabus`). Not pushed, not
merged to `main`.

## What was merged, in order

1. **`game-stars-extra-credit`** (GS3, extra credit for stars;
   `docs/review/game-stars-extra-credit.md`). Migration `20270112120000`.
2. **`home-calendar`** (C1, the calendar on student Home;
   `docs/review/home-calendar.md`). Migration `20270113120000`.
3. **`grader-student-view`**, which holds photo hand-in (H1,
   `docs/review/photo-hand-in.md`), hand-in from a computer (H2,
   `docs/review/hand-in-camera.md`), the grader (G1, `docs/review/grader.md`)
   and what the student sees (G2, `docs/review/grader-student-view.md`).
   Migrations `20270114120000` to `20270116120000`.

Not merged, on purpose: `drop-ab-columns` (held in the README: it deletes
two calendar columns and can't be undone; its migration is dated
`20270103120000`, before everything live, so it needs a new date when it
goes) and `grader-design` (a design, no code). Items 8 and 9 and the spec 18
fix are their own batches.

## Conflicts and how each was resolved

Every conflict kept both sides.

**GS3 into the roadmap chain**

- `classes/[id]/page.tsx`: the student's class page passes the unit to
  open, the List / Week view and the extra credit lines to `UnitWork`.
- `classes/[id]/settings/page.tsx`: Class settings loads storage, the unit
  view and the extra credit together; Extra credit sits above the storage
  meter.
- `app/ui/student-class.tsx`: `UnitWork` takes `openUnit`, `view` and
  `extraCredit`; the extra credit line shows under a unit in both List and
  Week by week.
- `e2e/lanes.mjs`, `catalog.test.mjs`: both lists (counts below).

**C1**

- `lib/student-home-data.ts`: a Home item keeps its resources (R3) and gets
  `late` (the calendar's "Late").
- `e2e/lanes.mjs`, `catalog.test.mjs`: both lists.

**H1, H2, G1, G2** (17 files)

- **Units board** (`app/ui/units-board.tsx`, `units/page.tsx`,
  `lib/class-content.ts`, `lib/class-units.ts`, `lib/paths.ts`): one board
  with every kind: hand-ins next to resources, headings, text, links and
  files. Filters: All, Practice, Labs, Assessments, Videos, Hand-ins,
  Resources, Skills. "+ New" has Resource and Hand-in; "+ Add to unit" has
  Hand-in here under "Work students do". The unit summary counts hand-ins
  and resources. A hand-in row gets the U1 eye like other graded work (its
  periods, when it shows, its due), and its "Draft" badge (no periods yet)
  became the eye's "Hidden from students", which says the same thing.
- **Class settings** (`settings/page.tsx`, `app/ui/class-settings.tsx`):
  "Students see units as" and "Photos of work (hand-ins)" both, plus extra
  credit and storage.
- **Student rows** (`app/ui/student-work.tsx`, `student-home-due.tsx`,
  `lib/student-home-data.ts`, `lib/student-pages-data.ts`): the Hand-in tag
  next to Read (resources); hand-ins and resources both reach Home and the
  class page.
- **Grades** (`lib/grades-data.ts`): hand-in columns (G1) and extra credit
  columns (GS3) both.
- **`package.json`**: the editor's packages (rich text) and the hand-in
  ones (pdf-lib, pdfjs-dist, qrcode). `package-lock.json` was made again by
  `npm install` from the roadmap side; the hand-in packages are at the same
  versions as on their branch.
- **`e2e/lanes.mjs`**: no two specs share a number (GS3 50, C1 51, hand-ins
  52 to 56, the roadmap chain 57 to 79), so nothing was renumbered. 52, 53,
  54 and 56 went to lane b (lane c was already the longest); 55 stays in the
  quiet lane.
- **`catalog.test.mjs`**: recomputed by running it on the merged database:
  116 tables, 110 readable by authenticated, 299 RPCs, 54 RLS helpers, 18
  view helpers (the reconcile migration adds none).

## The reconcile migration, object by object

`20270212120000_mastery_lab_release_reconcile.sql`. The two lines were
built apart, and the later migrations (`20270117`+) rebuilt some objects
that `20270114` had changed. Every object either line defines was compared
(a script listed each function, view, trigger, policy and constraint created
in `20270112`-`20270116` and in `20270117`-`20270211`, and every later
function that lists activity kinds). The overlaps, and the fix:

| Object | What went wrong | Now |
|---|---|---|
| `activities_kind_check` | `20270125`, `20270201`, `20270202` rebuilt it without `handin`: no hand-in could be made at all | every kind: practice, lab, test, video, handin, resource, heading, text, link, file |
| `activities_kind_columns` | same; dropped the `hand_in_id` rule | the `hand_in_id` rule next to `resource_id` and `note_id` |
| `activities_immutable` trigger | `20270125`, `20270201` left out `hand_in_id` | `hand_in_id`, `resource_id` and `note_id` can't change |
| `public.calendar_feed` | `20270130` rebuilt it from the version before hand-ins: hand-ins left the feed | hand-ins are back, and like everything else only when their unit is shown |
| `private.can_see_hand_in` (the read rule on `hand_ins`, `hand_in_assignments`) | U1 hides everything in a hidden unit; hand-ins didn't know about units | also needs the hand-in's unit shown (fails closed: no placement, not seen) |
| `private.tg_unit_shown_guard` | U1 refuses starting work in a hidden unit by a check on the tables work writes to; hand-ins weren't among them | also on `hand_in_pages` and `hand_in_versions`: no page added, nothing handed in, while the unit is hidden. The teacher is let through |
| `public.my_star_extra_credit` (GS3) | would give a student a hidden unit's name in its extra credit line | only for a shown unit (or a practice in one); the teacher's grades are unchanged |

Checked and fine as they are:

- `public.my_hand_ins` joins `activities` as the student, so U1's read
  rule already hides hand-ins in a hidden unit there.
- `private.my_item_due_at`, `hide_past_due_items`, `student_missing_work`,
  `student_hidden_items`, `grade_sync_states`, `late_waivers`,
  `private.late_waived`: changed by one line only.
- `private.assignment_started` (hiding rules) is about practice only.
- `private.star_extra_credit_rows` works the same with the new kinds (it
  picks practices by `review_id`).
- Copying units or classes: there's no such function yet; hand-ins'
  `private.copy_hand_in` waits for "copy to next school year", as H1 said.

Each part has a DB test that fails without the migration
(`supabase/tests/release-reconcile.test.mjs`; with
`MASTERY_MIGRATIONS_SKIP=20270212120000` all 4 fail: three at "a hand-in
can't be made", the extra credit one on its own).

**Can the database go live before the code?** Yes. `20270112` to
`20270212` go in order; the reconcile only allows a kind back and narrows
what students read, so the code live now keeps working. No hand-in rows
exist on the live database, so the constraints rebuild without trouble.

Spot check after the push:

```sql
select pg_get_constraintdef(oid) like '%handin%' as handin_kind from pg_constraint where conname = 'activities_kind_check';
select count(*) as unit_guards from pg_trigger where tgname in ('hand_in_pages_unit_shown', 'hand_in_versions_unit_shown');
select max(version) from supabase_migrations.schema_migrations;
```

Expected: `true`, `2`, and the last migration pushed.

## The app side

- **Show and hide (U1) for hand-ins** (`lib/visibility-actions.ts`): the
  eye shows a hand-in to the chosen periods (a period that had it gets its
  row back with its dates), hides it by archiving the period rows, and asks
  first when students have added pages. "Show the unit and everything in
  it" includes hand-ins.
- **The student's unit page (U4)**: hand-ins are in Up next, have
  "‹ Unit" at the top of their page and Previous / Next at the bottom.
- **Week by week (U5)**: a hand-in sits in "Homework and work due".
- **See as a student**: shows hand-ins as a period's students would.
- **Coming up** on the class page: hand-ins due soon too.
- **Home calendar (C1)**: hand-ins are homework on their due day; "Late"
  when handed in late.
- **The sharpness test's grayscale fixtures** (`lib/hand-in/test/fixtures/*.pgm.gz`)
  were never committed on the hand-in branch: a `*.gz` line in the
  computer's global git ignore list kept them out, so the unit test failed
  on any fresh copy. They're committed now (forced past that ignore).

## Decisions

- **Hand-in tag color:** fuchsia on the board and on student rows, so it
  doesn't look like Resource / Read, which already used violet.
- **Hand-ins start hidden** like every new item since U1 (the eye shows
  them); the "Draft" badge is gone because the eye says the same.
- **"Scheduled work" (U4's "Opens Mon Jan 12")** stays practice and labs,
  as U4 chose; a hand-in that opens later appears when it opens.
- **A resource can't be "shown with" a hand-in yet**: the U3 rule lists
  practice, labs, assessments and videos, and this release doesn't widen it.
- **A student's own hand-in feedback** (`my_hand_in_feedback`) is still
  readable by its id while the unit is hidden, like their own attempts in
  other kinds; the page that shows it is hidden.
- **Hand-in instructions are a plain text box**, not the rich text editor
  (H1 was built before the editor reached its line). Changing it needs a
  new column and the editor's file rules, so it's a follow-up, not part of
  a merge. Flagged in the report.

## Checks

All on the merged branch (Node 26), after the last code change:

- Typecheck: clean. Lint: clean. Build: passes.
- Unit tests: 736 passed, 0 failed (the new one: hand-ins on the Home
  calendar).
- DB suite: 583 passed, 0 failed (new: `release-reconcile.test.mjs`, 4
  tests; without the reconcile migration all 4 fail). `catalog.test.mjs`
  counts recomputed: 116 tables, 110 readable, 299 RPCs, 54 RLS helpers,
  18 view helpers.
- Full browser suite, Chromium and WebKit: **Full suite: 524 passed, 0
  failed, 0 flaky, 18 skipped, 0 didn't run, in 2592 s** (quiet lane
  included: 41, 42, 43, 55).
- New browser spec `e2e/80-release-hand-ins.both.spec.ts` (lane b): a new
  hand-in starts hidden, its eye shows it, the Hand-ins filter, the student
  finds it in its unit with "‹ Unit", and the unit eye hides it.
- A first run of 52, 80, 51 and 70 failed 3 tests, both real test bugs,
  fixed (not loosened in what they check):
  - 52 (and the same line in 53 and 80) expected the address to still end
    in `?new=1`, but the page drops it once the name is selected, so the
    test raced the page. It now accepts the address with or without it;
    the check that matters (the name is focused) is unchanged.
  - 80 looked for its row in a unit that starts closed; it opens it first.
  Then 52, 53 and 80 passed (29 of 29), and the full suite above.
- Local dev database: it already had `20270112` to `20270116`; only
  `20270212120000` was applied (out of date order, `--include-all`,
  because `20270213`/`20270214` from the item 8/9 batches were already
  applied there; neither touches what the reconcile changes). Never reset.

## Hand test

Only what the release itself changed (each merged batch keeps its own hand
test in its review doc; the combined production list goes in the README).

1. **Units tab › + New.** You see Resource and Hand-in in the menu. Pick
   Hand-in: its page opens with the name ready to type.
2. **Back on Units.** The hand-in has a pink **Hand-in** tag, faded,
   "Hidden from students". The tag reads differently from the purple
   Resource tag at a glance.
3. **Click its eye.** The panel offers All periods, now, and an optional
   Due. Show it: the row is no longer faded.
4. **The Hand-ins filter** shows only hand-ins; **Resources** only
   resources, links and files.
5. **Week by week:** a hand-in sits in "Homework and work due".
6. **As a student:** the hand-in is in its unit on the class page and, if
   it's due soon, in Up next. Open it: "‹ Unit name" at the top, Previous
   / Next at the bottom.
7. **Student Home › Calendar:** a hand-in with a due date is on that day;
   hand it in late and it says Late.
8. **Hide the unit** (the unit's eye): as the student, the hand-in is gone
   from the class page, Home and the calendar; its old link opens nothing.
   Show the unit again: it's back, with any pages already added.
9. **Class settings:** "Students see units as", "Photos of work
   (hand-ins)", Extra credit for stars and the storage meter are all
   there and save.
