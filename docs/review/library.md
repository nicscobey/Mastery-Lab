# The library, first version (Dec 27, 2026)

**Live since Dec 27, 2026** (`8a85b914`).

Branch `claude/library`, on `main` (`15eeea66`). How it works:
`docs/library-design.md`. **No migration, no database function changed, no
scoring change.** The app can go live by itself, and going back is safe.

- **Library** is in teachers' left menu: search the 2 lessons and 11 labs, open
  one to see if it fits, try it, and add it to one or more classes.
- **Only 3 can be added today**: the two lessons and the titration lab. The
  other 10 labs say "Preview only", because they don't save work or score yet.
- **From a class**: "Look in the library" on Units and Materials. It remembers
  the class and unit, so Add asks nothing.
- **Students, observers and admins who don't teach** can't open it or see it in
  the menu. A teacher seeing the site as a student can't either.

- **After the retest:** the search knows the ordinary words for every lab and lesson
  ("molecular geometry", "solubility rules", "short lab"); a unit like Kinetics no longer
  gets gas laws; Add recovers when the unit was deleted; Undo ends right when its answer
  is lost; two pages adding at the same moment add it once.

## What a check means in "Add to a class"

**Live since Dec 29, 2026** (release 8, `394838da`). Nic asked that it be clear whether a checked box is in or out (Dec 28, 2026). No migration.
How: `docs/library-design.md` §4.

Hand test: open **Introduction to Stoichiometry** and choose **Add to a class**. Check a class. Read "What to add": can you
tell what will be added without trying it? Check and uncheck "Its notes", and watch the count and the
button. Then open it from a unit's "Look in the library" and look at the choices beside Add.

## Notes with each lesson

**Live since Dec 29, 2026** (release 8, `394838da`). Branch `claude/made-notes`, with notes made in STEMwise. How: `docs/library-design.md` §9.

- Introduction to Stoichiometry has 17 slides and Balancing equations 14, following Nic's own decks, with a handout and an answer key.
- **To go live:** migration `20271214233000`, then the private file `library-notes.sql`, then the app.
  Without the file the page says the slides couldn't be loaded, and Add says they aren't available yet.
- **For Nic to read first:** the slides themselves. They follow Nic's decks slide by slide; a question slide and its
  answer slide are one slide here, because Next uncovers the answer. The teaching notes were added.
- The lesson, its notes, practice, check and test all say "Introduction to Stoichiometry". Migration
  `20271214234000` changes the three stored titles. A search for "mole ratios" still finds all five.

Decisions to look at:

1. **"Its notes" isn't ticked.** The lesson already teaches a student working alone.
2. **Notes go right after the lesson**, before its practice.
3. **Showing the notes to students ends Undo.** After that they're removed from the unit like any notes.
4. In search, "handout" and "slides" mean notes; "worksheet" still means practice.

Hand test: search `mole ratio slides` and open the notes. Read them, and open the handout. Add Balancing equations to a
class with its notes ticked. Open them from the unit, change a slide and press Present. Add them to a second class and
press Undo in the message.

## Practice with each lesson

**Live since Dec 27, 2026** (`eb81220c`).

Branch `claude/library-practice`, on `main` (`ee40a96b`). How: `docs/library-design.md` §6.
Nic said yes to the questions on Dec 27.

- Introduction to Stoichiometry (once called Mole ratios) and Balancing equations each come with practice: 4 skills and 58
  questions, and 5 skills and 115. Ticked when the lesson is added.
- One migration, `20271214130000`: two tables (`private.library_practice`,
  `private.library_practice_added`), a column
  (`reviews.library_id`) and three new functions (`library_practice_content`,
  `add_library_practice`, `undo_library_practice`), and a private one they use
  (`library_practice_state`). **One existing function
  changed: `private.tg_no_delete`**, so Undo can take out exactly what it added.
- **Order: the migration, then the questions' SQL file (`library-practice.sql`, not
  in this repository), then the app.**
- Decisions to look at: search shows practice on its lesson, not as a result of
  its own, unless it's asked for; the skills arrive with the unit; Undo refuses
  once the practice is assigned, changed or used.
- Checks: `supabase/tests/library-practice.test.mjs`, `lib/test/library.test.ts`,
  and `e2e/97-library.both.spec.ts` in Chromium and WebKit.

Hand test:

1. In the library, open **Balancing equations** and choose **Add to a class**.
   "Its practice" is ticked. Add it.
2. In the class's Units, the practice is right after the lesson, hidden, and its
   skills are in the unit. Open it and change a question.
3. In the library, type `balancing practice`, open it, and read a few questions
   and answers.
4. Add **Introduction to Stoichiometry** with the practice unticked. Only the lesson arrives.
5. Choose **Try it as a student** on the practice and do a round.

## Short checks with each lesson

**Live since Dec 27, `853e00e1`, with the ten questions Nic read.**

Branch `claude/library-checks`, on `claude/library-undo-message` (`4b8f8ca4`, on main
`cc63a395`), so it holds that fix too. How: `docs/library-design.md` §7.

- Introduction to Stoichiometry (once called Mole ratios) and Balancing equations each have a check: a quiz of five questions,
  offered and not ticked when the lesson is added.
- One migration, `20271214140000`: two tables (`private.library_checks`,
  `private.library_checks_added`), a column (`assessments.library_id`), three new
  functions (`library_check_content`, `add_library_check`, `undo_library_check`) and three
  private ones. **Two existing functions changed, `add_library_practice` and
  `library_practice_state`**: they now share code with checks and do what they did.
- **Order: the migration, then the questions' SQL file (`library-checks.sql`, not in
  this repository), then the app.**
- Decisions to look at: not ticked; 15 minutes and a point each; the same five
  questions for every student and on a retake.
- Checks: `supabase/tests/library-checks.test.mjs`, `lib/test/library.test.ts`, and
  `e2e/97-library.both.spec.ts` in Chromium and WebKit.

Hand test:

1. In the library, open **Introduction to Stoichiometry** and choose **Add to a class**. "Its check"
   is there and not ticked. Tick it and add.
2. In the class's Units, the check is last in the unit and hidden. Open it, and choose
   **Preview as student**.
3. In the library, type `balancing exit ticket`. The check comes up. Read its questions.

## Test drafts

**Live since Dec 28, `6a6083b8`, with its 78 questions.**

Branch `claude/library-test-drafts`, on `claude/live-site-fixes-7` (`daa79647`, on main
`8ff8c112`), so it holds those fixes too. How: `docs/library-design.md` §8. Nic said yes
to the drawings and the 78 questions on Dec 27.

- Introduction to Stoichiometry (once called Mole ratios) and Balancing equations each have a test in the library. Adding it makes
  a hidden 10-question draft, or puts the questions in a draft the teacher has started.
- The teacher reads the questions before the test can be assigned.
- One migration, `20271214150000`: two tables (`private.library_tests`,
  `private.library_tests_added`), two columns (`assessments.library_unread`,
  `questions.library_key`), three triggers, six new functions (`library_test_content`,
  `add_library_test`, `draw_library_question`, `swap_library_question`,
  `confirm_library_questions`, `undo_library_test`) and private ones. **Two existing
  functions changed, `library_question_parts` and `library_check_state`**: they leave
  the new columns out, so Undo for practice and checks works as before.
- **Order: the migration, then the questions' SQL file (`library-tests.sql`, not in this
  repository), then the app.**
- Decisions to look at: a point a question and 30 minutes; the teacher's own questions
  can be edited only after ours are read; tests are never offered when a lesson is added.
- Tables inside questions, everywhere: on a phone, a word or formula in a narrow cell is
  no longer cut in two. The table scrolls sideways instead, also in tests, students' answers,
  grading and videos, where a wide one used to run off the edge.
- Checks: `supabase/tests/library-tests.test.mjs`, `lib/test/library.test.ts`, and
  `e2e/97-library-tests.both.spec.ts` in Chromium and WebKit.

Hand test:

1. In the library, type `balancing test`. Open the one result. Does "What it asks" tell
   you enough to know if it fits?
2. Add it to a class. In Units, it's hidden and says "10 questions to check".
3. Open it. Read the questions, swap one, and use − and + on a skill. **Assign** is off.
4. Choose **The questions look good**. Now **Assign** works, and it's an ordinary test.
5. Start a test of your own with one question. Add the **Introduction to Stoichiometry** test and pick your
   draft under "Put the questions in". Yours is still there, first.

## Added once, even from two pages (live since Dec 27, `66317962`)

Branch `claude/library-add-once`, on `claude/live-site-release-4` (`210d25a3`).

- Two pages adding the same thing at the same moment could both add it. The copy
  with the earlier `created_at` was kept, but that's when a page's request started,
  and the one that started first can be added second.
- One migration, `20271214120000`: a new function, `add_library_activity`, looks for
  the item while the class is locked. **No existing function changed.** Database
  first, then the app. Adding again on purpose from Units works as before.
- `supabase/tests/library-add.test.mjs`: 20 pages at once, 45 times over, in one
  unit, two units and none. Test 4b, 40 times in a row in each browser engine.

## Decisions to look at

1. **No class level yet.** Every class is high school, so it would change
   nothing. It comes with the first content for another level.
2. **"Lab here" and "Lesson here" stay** in the menus. The plan had the library
   replace them, but they can assign in the same step and the library can't yet.
3. **No "Save for later" yet.** It needs a new table.
4. **Recommendations include preview-only labs** when they fit the unit being
   taught, with what can be added first.
5. **On a lab's or lesson's own page, a teacher's way back is now Library**, not My Classes.

## Checks

- Unit tests for the search, the unit guess and the recommendations:
  `lib/test/library.test.ts`.
- `e2e/97-library.both.spec.ts`, in Chromium and WebKit: everything above, at
  computer and phone width.
- The specs for the pages around it, on this code: Units, showing and hiding, headings,
  dragging, Materials and Find in both browsers; the menu, labs in units, lessons,
  co-teachers, long lists and the look of every page in Chromium. Unit tests, types and lint.
  One unit test (`safe-fetch`, "too big") can't finish on the cloud computer; its file isn't changed here.
- Not run here: the full browser suite, and the 3D lab specs, which need a Mac.
  Of those, `e2e/36-density-lab.spec.ts` opens the "+ Add to unit" menu.

## Hand test

1. In the left menu, choose **Library**. "Recommended for you" names one of your
   classes and its current unit, or isn't there if we can't tell.
2. Type `balancing`, then a word with a slip, like `titation`. Both find something.
3. Type `students flip the ratio`. Mole ratios comes up and says why.
4. Open a lab marked **Preview only**. It has Preview, and no Add.
5. Open **Introduction to Stoichiometry** and choose **Add to a class**. Is the unit it picked right?
6. Add it, then choose **Undo** in the message. It's gone from the class.
7. In a class's Units, open **+ Add to unit**, then **Look in the library**. The bar names
   the class and unit. Add something, then **Done, back to the class**: it's
   there, hidden from students.
8. In Find, type `gas laws`. The library's match is under your class's own things.
9. Choose **See as a student**. There's no Library in the menu.
