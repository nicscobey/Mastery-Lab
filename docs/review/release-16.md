# Release 16: five pieces joined (Dec 24, 2026)

**Live since Dec 24, 2026** (`e57e685c`). The database went first. Every stored score, grade and
class was the same before and after, and the live database matches the tested one.

Branch `claude/release-16`, on main with release 15 live (`11f1618e`). It joins:

| Piece | Review and hand test | Nic's OK to go live |
| --- | --- | --- |
| Admin › Classes: moving a class | `docs/review/admin-classes.md` | Yes, Dec 24 |
| Grades over time | `docs/review/grades-over-time.md` | Yes, Dec 24 |
| Phone photos: a shake that pauses is blurry too | `docs/review/hand-in-blur.md` | Yes, Dec 24 |
| Co-teachers: three fixes | `docs/review/co-teacher-fixes.md` | Yes, Dec 24 |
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

**On the exact version that went live:**

- **GitHub's full checks:** every job green. Browser suite, Chromium and WebKit: 951 passed, 0 failed
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51708010651).
- **Mac-only tests:** 72 passed, 0 failed. An earlier run on the same version had one failure: the
  density lab drew 29.4 frames a second, and the floor is 30. Both labs are close to that floor.

**Two weak tests for the next batch** (both passed in GitHub's WebKit, and failed in an extra run on
the Mac):

- `86-admin-classes`, test 1: reloads before `teacher=` is in the address. It should wait for it.
- `95-school-years`, "the teacher looks at the closed class": needs more than 60 seconds on the Mac.
