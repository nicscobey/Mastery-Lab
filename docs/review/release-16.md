# Release 16: five pieces joined (Dec 24, 2026)

Branch `claude/release-16`, on main with release 15 live (`11f1618e`). It joins:

| Piece | Review and hand test | Nic's OK to go live |
| --- | --- | --- |
| Admin › Classes: moving a class | `docs/review/admin-classes.md` | Yes, Dec 24 |
| Grades over time | `docs/review/grades-over-time.md` | Yes, Dec 24 |
| Phone photos: a shake that pauses is blurry too | `docs/review/hand-in-blur.md` | Yes, Dec 24 |
| Co-teachers: three fixes | `docs/review/co-teacher-fixes.md` | Not yet |
| Materials and Find | `docs/review/materials.md` | Yes, Dec 24 |

## Migrations, database first, in this order

After release 15's seven:

1. `20271025120000_mastery_lab_move_classes.sql`
2. `20271102120000_mastery_lab_materials.sql`
3. `20271115120000_mastery_lab_grades_over_time.sql`
4. `20271120120000_mastery_lab_co_teacher_fixes.sql`

Each file's spot check is in its piece's review.

## What joining them changed

- **A class the school moved:** its new teacher has it in Materials and Find. The old one no
  longer finds anything in it, and can't mark or delete anything in it.
- **A closed year's class:** Materials and Find are there to look at. Showing a test's questions
  after closing works, and doesn't count as changing the test.
- **An empty class:** Units and Materials both offer "Copy in a past class".

## Checks

In the cloud, Dec 24, 2026:

- **Browser, Chromium:** every test but the Mac-only files, on the first four pieces: 688 passed,
  none failed. Then main and the co-teacher fixes came in, and the tests for co-teachers, school
  years, rubrics, Home, class news, Admin Classes and Materials ran again: 84 passed, none failed.
- **Database:** every test, on this version: 991 passed.
- **Types and lint** pass. **Unit tests:** 1,161 pass, and one needs the internet, which the cloud
  doesn't have.

**Found by the first full run (GitHub and the Mac), and fixed:**

- **Find:** a skill's questions are named after it and are newer, so once they loaded they
  pushed a hand-in with the same words off the list of six. Questions now come after everything
  else whose name matches.
- **Admin's search boxes** (People, already live, and Classes): opening a link within a quarter of
  a second of typing did nothing, because the search then changed the address and stopped the page
  from opening. Now the link wins, and the search is done if you come back.
- **GitHub's tests:** one group had grown past its 45-minute limit, so it's now two groups
  (`e2e/lanes.mjs`). Every test still runs. Two long tests have more time.
- **Two tests left things behind for later ones:** the Materials database test left a class
  closed, and the Materials browser test's closed class was in the year the school years test
  closes and reopens. Neither is a fault in the app.

Not run yet: WebKit and the Mac-only tests. GitHub's checks and `npm run test:e2e -- --mac-only`
cover those before a deploy.
