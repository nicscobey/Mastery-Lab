# Grades over time (Dec 24, 2026)

Branch `claude/grades-over-time`, on `claude/release-15` (`4c7906d0`) with main
`b57fe0c7`, so it needs release 15 first. How it works: `docs/grades-page-design.md` §4a. Asked for by Nic, who approved
the drawings and going live as drawn (Dec 24).

- **Students:** a class's Grades tab has **Grade over time**, and a link to **every class on
  one graph**, color-coded.
- **Observers:** Home is as it was, with one new link under the classes: **See Kim's grades
  over time**.
- **On the graph:** show or hide classes, pick the dates, and point at any day to see what
  moved each grade.

## Migration

`20271115120000_mastery_lab_grades_over_time.sql`: one new function, and `my_grades_page`
again with four more things in it. Nothing is stored, and no score or grade changes.
**Database first:** the app that's live before this ignores what's added, and this app needs
it. If anything going out earlier changes `my_grades_page`, this one has to be made again
from it. Spot check, 1:

```sql
select count(*) from pg_proc where proname = 'grade_item_history';
```

## Decisions to look at

1. **A line starts at 5 scores.** Before that, the page says how many there are.
2. **The dotted start can run off the graph.** One early 0% would otherwise flatten every
   class's line. The list below it still has every number. (A change from the drawings.)
3. **Work turned in on paper is missing until you type its score,** as it is in the class
   grade. The graph shows that dip if you type it days after it was due.
4. **Today's weights, points and drop rules are used for the whole line.** Earlier ones
   aren't kept, so changing them redraws the past too.
5. **Regraded work shows only its last score,** from the day it came in.
6. **Observers can also open every class** from a class's Grades tab, as students can.
7. **No overall average** of all classes.
8. **Classes that are over have no graph.** They leave it when they move to past years.

## Checks

Run in the cloud: typecheck, lint, production build, 1,112 unit tests (one in
`safe-fetch.test.ts` can't run there, no network), all 936 database tests, and the whole
Chromium suite, 654 tests with none failing. New: `grades-over-time.test.ts`, three tests in
the database's `grades-page` file, and `87-grades-over-time.both`.

One list in the database tests, of functions that read who is in a class, needed the two
functions here; that file passes again. Everything for four classes comes back in about
0.1 seconds.

**Still to run before it's live:** GitHub's full checks (WebKit too), and Mac-only.

## Hand test

1. As a student with at least 5 scores in a class, open **Grades**. Does the line end on the
   grade at the top?
2. Point at a drop. Does it name the right work?
3. Press **See all my classes on one graph**. Hide a class, then **Show all classes**.
4. Press **Last 4 weeks**, then **Pick dates**.
5. As the teacher, change one of those scores in Grades. The student's line moves today, and
   the graph says you changed it.
6. Leave a new test's scores unshared. The graph says nothing about them.
7. As an observer, sign in. You're on Home. Press **See … grades over time**, then the way back.
8. Open it on a phone and tap the graph.
