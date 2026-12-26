# Review: the eight new labs together (Dec 25, 2026)

**Live since Dec 25, 2026** (`93ff920d`), for a teacher's Preview only. Students can't open
any of them.

Branch `claude/project-thread-bzq1ut`, from `main` (`3c00da3a`) with the
teacher Home fix (`claude/project-thread-en1ulm`). **No migration**, so there
is no database step, and no stored score is touched.

All eight are **Coming soon with a teacher's Preview**, as density is. Students
can't open them, whatever address they type. Nic chooses which to keep.

| Lab | Unit | Its own review and hand test |
| --- | --- | --- |
| Atomic structure | 2 | `atomic-structure-lab.md` |
| Molecular shape, polarity and IMFs | 3 | `molecule-lab.md` |
| Moles, particles and mass | 4 | `mole-conversions-lab.md` |
| Balancing equations | 5 | `balancing-lab.md` |
| Ionic equations (precipitates) | 6 | `ionic-equations-lab.md` |
| Metals and the activity series | 6 | `activity-series-lab.md` |
| Stoichiometry: making salt | 7 | `stoichiometry-lab-demo.md` |
| Gas laws | 8 | `gas-laws-lab.md` |

**Added after this branch was handed over:** redox, Unit 8 (`redox-lab.md`),
and a change to the activity series lab (no redox in it).

## Different from titration (needs Nic's OK, for all eight)

1. **No gloved hands.** Things move by themselves.
2. **No goggles step**, except mole conversions and stoichiometry.
3. **Buttons as well as objects**, for everything on the bench.
4. **Answers are on a card beside the bench**, not in the notebook, which
   fills itself in.
5. **One run, no trials.**
6. **The score is the questions at the end**, not technique.

Anything else a lab does differently is at the top of its own review.

## To leave a lab out

Take its entry out of `lib/labs/first-versions.ts` and
`app/ui/labs/first-version-loader.tsx`. Balancing, ionic equations, activity
series and gas laws share one page (`app/ui/labs/guided/`).

## What putting them together changed

- **The shared guided page had two versions**, balancing's and gas laws'. They
  are now one, with everything each lab needs: equations with boxes, decimal
  answers, the phone camera.
- **Three labs had a file named `layout.ts`** (atomic structure, molecules,
  mole conversions). Next takes that for a page's layout. Now `places.ts`.
- **Three labs' tests** didn't know about balancing's new kind of answer.
- **Leave lab** goes back to the lab's page, as in titration. It went to the
  start card.
- New: the catalog entries, one loader, and the Preview route.

## Before students can use one

None of these is built yet:

1. Saving a student's work, and coming back to it.
2. A migration that lets the database start it, and a score worked out by the
   server.
3. The score in Grades, and the report a teacher opens.
4. Its place in the every-lab test (saving, wrong moves, finishing).
5. Nic's hand test.

## Decisions

- **Units and minutes in the catalog are my guesses**, not measured.
- **"Boyle's law" stays in the list** as a planned lab. Gas laws covers it, so
  it could go if gas laws is kept.
- The new Preview is stricter than density's: a student can't open one in a
  development build either.

## Checks

- **Online, on the final code** (`fa3f23e3`): typecheck, lint, unit tests,
  build and database pass. Browser suite: 964 passed, 0 failed
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51897412237).
- **On the Mac** (3D labs, and photo hand-ins in WebKit), on the version
  before (`c5f13ca0`): 99 passed, 1 failed. The gas laws description said
  "Boyle's laws", so a density test found two Boyle's law labs. Reworded; that
  file and the student checks then passed (35 of 35). **The whole Mac-only set
  has to run again before a deploy.** It did, below.
- **Students:** for each lab, a student gets "page not found" at its page and
  at its lab address, with and without the preview address.
- **On the exact version that went live** (`93ff920d`): Mac-only tests, 100 passed, 0 failed.
  Online, every job green, 964 passed, 0 failed
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51904564196), with one group of browser
  tests on its second run. The first time, `81-save-changes` in WebKit met a small bug that was
  already on the live site (`docs/roadmap.md`, "Canceled changes can come back").
- **Speed on Nic's Mac:** all eight load in 3.8 to 4.5 seconds and draw 36 to 39
  pictures a second (titration 38, the floor is 30). Not measured on a Chromebook.
- **Not checked here:** playing each lab to the end inside STEMwise. That was
  done on the private demos, before the labs were joined.

**One real, small problem the first online run found, not from the labs and not
fixed:** Admin, Classes, in WebKit. If you search for a class and change when it
meets within about half a second, the search's refresh arrives and drops the
choice, so you have to pick it again (`91-semesters`, last test). It passed
in the next run. Fixed 2026-12-26, not live yet (`admin-search-click.md`).

`93-quarters` passed in both online runs.

## Hand test

1. As a teacher, open a class's Units, **+ Add to unit**, then **Lab here**.
   The eight labs say Coming soon, each with a Preview and no Add. Is the list
   too long?
2. Press **Preview** on Gas laws. Does it feel like the same lab room as
   titration?
3. Open the Menu and choose **Leave lab**. You land on the lab's page.
4. Do the same for the other labs you're thinking of keeping, with each one's
   own hand test.
