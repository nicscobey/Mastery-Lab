# Fill in empty scores, curve scores, hide scores (Nic, Dec 22)

Branch `claude/project-thread-g6ai23`, on top of the first release
(`faster-big-grades`). **Live Dec 23, 2026** (`99bc214`), with faster class tabs
(`class-tabs-load-less.md`) and the mirrored camera (`hand-in-mirror.md`).

Three more choices in an item's menu on **Grades**. The design is in
`docs/grade-changes-design.md`. Nic saw how they work and said yes (Dec 22).

## Migrations (database first)

- `20270315120000` adds `score_changes`, a change kept beside a score, and the
  one function that sets or takes them away. No score, grade or attempt is
  changed, and no class starts with any.
- `20270315130000` adds a "hidden" mark to each period's assessment or hand-in.
  The two checks every shared score goes through now also say no while hidden.

Spot check after the push (`true`, then `0`):

```sql
select (select relrowsecurity from pg_class where oid = 'public.score_changes'::regclass) as protected,
       (select count(*) from public.assessment_assignments where results_hidden_at is not null)
         + (select count(*) from public.score_changes) as changed;
```

## Decisions to look at

1. **A real score replaces a filled-in one** once the work is graded (Nic, Dec 22),
   even when it's lower. Until it's graded, the filled-in score stays.
2. **Late work with no late policy** normally counts as 0. Where a score was filled
   in, the late work's own score counts instead.
3. **Curving again starts from the real scores**, so two curves never add up.
4. **A curve never lowers a score**, and stops at 100% unless "Allow more than
   100%" is checked.
5. **If a score changes while the preview is open**, nothing is saved and it says
   to look again.
6. **An item's own page shows the score as graded.** The new score shows on Grades,
   in the export, and on the student's Grades page, with "Curved" or "Filled in".
7. **Hiding also covers scores from work handed in while it's hidden**, whatever
   the item's setting says, until the scores are shared again.
8. **The Test student is never filled in or curved**, since it counts nowhere.
9. Missing work with a filled-in score still says Missing in filters and in
   "Message students who…", because it still isn't handed in.

## Checks

On `99bc214`, the whole release:

- GitHub: 622 passed, 0 failed (run 51274841325). `44-unit-videos` test 2 failed
  once and passed on its rerun: it reloaded the page while the video's place was
  still being saved.
- Mac-only: 63 passed, 0 failed.

## Hand test

1. On Grades, open the menu on an item and choose **Fill in empty scores…**. You
   see who it changes, with the score now and after.
2. Press Apply. The cell shows the new score and "Filled in · was Missing". Press
   **Undo** in the message: it's Missing again.
3. Choose **Curve scores…**, add 5, and check the preview reads clearly. Apply it.
4. Open the student's own Grades page. The words about the curve should be clear.
5. Back in the menu, choose **Undo curve**.
6. On an assessment whose scores are shared, choose **Hide scores from students…**
   and read what it says before pressing Hide.
