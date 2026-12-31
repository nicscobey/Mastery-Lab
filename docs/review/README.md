# Waiting for you

- **Scores typed for papers are shared like any other** (`claude/submitted-gaps`,
  not live): students are told, "When students see scores" is followed, and four
  small gaps. One database change. A 6-step hand test is in `submitted-gaps.md`.
- **Papers in Needs grading** (live, release 12): papers
  with no score are on Home's list, and Units counts papers
  faster. One database change. A 5-step hand test is in `papers-follow-up.md`.
- **How each assignment is submitted** (live, release 12): Online,
  On paper, Either one or In class, shown wherever work is listed, and Check in
  papers. One database change. A 9-step hand test is in `how-submitted.md`.
- **Three bone lists for the bone labs** (`claude/anatomy-bone-levels`, live since Dec 29 (evening), `9eccdc85`):
  look at the drawing of adding one lab by itself, and check the new bones'
  facts. See `anatomy-bone-levels.md`.

- **Titration and density draw faster on Medium** (`claude/project-thread-l0fwt2`,
  not live): Nic said yes on Dec 31, with Salty's black fingertip fixed first.
  See `fewer-dots.md`.

Each has a recommended answer in the place named.

1. **Hard cards count toward Proficient, before it's switched on:**
   questions 2 to 5 in `docs/game-mode-path-rule-design.md` (on
   `hard-cards-rule`). Question 6 is answered. The rule stays off.
2. **A grading view:** questions 1 to 7 in `docs/grader-design.md`, on the
   held branch `grader-design`.

4. **The rich-text rule in `docs/ux-principles.md`:** the Resources plan
   (R1) asks me to add "any text a teacher writes for students uses the
   editor" to `docs/ux-principles.md`, but an earlier instruction said not
   to edit that file. I haven't. Say "add the rule" and I will (it's also
   in `docs/resources-design.md` §1a either way).
5. **R6 (videos stored in STEMwise)** waits on your video hosting choice
   (`docs/resources-design.md` §5).
6. *(Answered Dec 20: built on `units-hiding-rules`.)* Graded practice
   nobody has started can now be hidden before its due date.
7. *(Answered Dec 20: built on `units-hiding-rules`.)* Hidden headings and
   text no longer leave a trace for students.

8. ~~Random draw meeting a passage~~ **Answered Dec 20: option A.** Built
   on `passage-draw` (below).
9. ~~Cleaning up unused picture files~~ **Answered Dec 20: clean up.**
   Built on `picture-cleanup` (below).

10. ~~Density lab, percent error~~ **Answered Dec 25: yes, under 1 %.**
    Built on `claude/project-thread-lnge41` (below).

# Fill in empty scores leaves typed scores alone (Dec 30, 2026): not live

On `claude/fill-keeps-typed`, on release 12 (`d01e8ae6`). One small migration, database first.
Review: `docs/review/fill-keeps-typed.md`.

# A refused page is checked in the same way until you're back (Dec 30, 2026): not live

Branch `claude/refused-start`, on `claude/shared-browser-start-2`. Also a clearer line for a teacher or observer on a
student's own link to a lab, why a quiz the teacher grades in full has no numbers in its results, and an attempt a
teacher gave counts as work to do on the class page. No migration. Review: `docs/review/refused-start.md`.

# Esc in a box, on a slow Mac (Dec 30, 2026): live since Dec 30, `07e1f1ff`

On `claude/shared-browser-start-2`. In a locked quiz, full screen has 3 seconds to close after Esc in one of our boxes, not 1.
No migration. Review: `docs/review/esc-three-seconds.md`.

# Another attempt shows on Home (Dec 30, 2026): live since Dec 30, `07e1f1ff`

On `claude/shared-browser-start-2`. An attempt a teacher gave one student is on their Home until it's taken. No migration.
**For Nic to confirm:** unused attempts that everyone may take don't show there. Review: `docs/review/another-attempt-home.md`.

# Two students in one browser (Dec 30, 2026): live since Dec 30, `07e1f1ff`

A page left open when another student signs in no longer saves, answers, hands in or starts as them: handouts, videos,
hand-ins, quizzes, lessons, practice and labs. In `claude/shared-browser-start-2`. No migration. Review:
`docs/review/shared-browser.md` and `docs/review/shared-browser-start.md`.

# A box ticked just as the page's code arrives counts (Dec 30, 2026): live since Dec 30, `07e1f1ff`

On `claude/shared-browser-start-2`. A tick or words given in the moment the page's code reaches the box stayed on the
screen, or went back, and weren't saved; now they are, once. So are words typed on a handout that early.
No migration. Review: `docs/review/early-ticks.md`.

# The new notes view (Dec 29, 2026): live since Dec 30, `c038dda5`

Branch `claude/notes-view`, on `claude/scroll-shadow`. Every slide as the class sees it, the handout and answer
key as the pages they print on, black and white printing, and a teacher's own page in place of STEMwise's. One
migration, December 14, 2027, 23:58. `docs/review/notes-view.md`.

# A PDF shows when its page is opened again (Dec 30, 2026): not live

On `claude/pdf-again`. A hand-in opened a second time said "This page didn't load" until a reload; so did a quiz's paper
with files on it. No migration. Review: `docs/review/pdf-again.md`.

# Small fixes to Notes (Dec 30, 2026): live since Dec 30, `c038dda5`

Branch `claude/notes-small-fixes`, on release 10. Jumps past long slides, the cursor on a long slide, long slides on
several sheets, and three leftovers. No database change. `docs/review/notes-small-fixes.md`.

# Tests on Home only on their days (Dec 29, 2026): live since Dec 30, `c038dda5`

Branch `claude/tests-on-their-days`, on main (release 9). "Happening now" shows a quiz or test only on its days or
while a student is on it; a line under Today leads to the ones still open. Review and hand test:
`docs/review/tests-on-their-days.md`. Migration `20271214235600_mastery_lab_tests_on_their_days.sql`, database first.

# Preview on a bone lab's page uses the class's list (Dec 29, 2026): live since Dec 30, `c038dda5`

Branch `claude/bone-preview-list`. It showed the Standard list whatever the class had picked.
`docs/review/bone-preview-list.md`.

# Labs with real glass: a little faster, same graphics (Dec 29, 2026): live since Dec 30, `c038dda5`

Branch `claude/project-thread-l0fwt2`, on `main` (release 9). Titration takes 5 to 11% less time for
each frame, density up to about 4%. No migration. Review and hand test: `docs/review/lighter-glass.md`.

# Scores like 1.1 were refused (Dec 30, 2026): live since Dec 30, `c038dda5`

Branch `claude/two-decimals`, on `claude/points-stay-2`. Some ordinary decimals got "Use at most 2 decimals", for scores
and for what work is worth. No migration. Review and hand test: `docs/review/two-decimals.md`.

# Points on "Grade answers", the rarer cases (Dec 30, 2026): live since Dec 30, `c038dda5`

Branch `claude/points-stay-2`, on `claude/points-stay`. Points changed in another tab, points still saving after a few
other pages, a reload with something still in its box, and who graded last. No migration. Review and hand test:
`docs/review/points-stay-2.md`.

# Points on "Grade answers" stay as given (Dec 29, 2026): live since Dec 30, `c038dda5`

Branch `claude/points-stay`, on main 9eccdc85. Reloading while points save asks first, and older points can't come
back on the screen. No migration. Review and hand test: `docs/review/points-stay.md`.

# Does Find lose what you type? (Dec 29, 2026): tests only

Branch `claude/find-keeps-words`, on `claude/scroll-shadow`. No: one test was steadied and one added; the app is
the same. `docs/review/find-keeps-words.md`.

# One shadow for bars that stay put, and a soft line in switches (Dec 29, 2026): live since Dec 29 (evening), `9eccdc85`

Branch `claude/scroll-shadow`, on release 9. The editors' scroll shadow, now under every bar that stays
at the top. No migration. Review and hand test: `docs/review/scroll-shadow.md`.

# The score so far, while a test is being graded (Dec 29, 2026): live since Dec 29 (evening), `9eccdc85`

Branch `claude/score-so-far`, on `claude/release-after-next`. When a test has questions the teacher grades,
students see their points on the others, outside the class grade. Review and hand test:
`docs/review/score-so-far.md`. Migration `20271214235500_mastery_lab_score_so_far.sql`.

# Test alerts that pop up, and links in Key dates (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/key-date-links`, on `claude/evening-day-test`. Review and hand test:
`docs/review/key-date-links.md`. No migration.

# Tabs that meet the line, and close off when the page scrolls (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/tabs-meet-the-line`, on `claude/release-after-next` (`00946ce9`). Review and hand test:
`docs/review/tabs-meet-the-line.md`. No migration.

- No gray strip under a class's tabs. An editor's tabs get an edge and a soft shadow once the page
  is under them; at the top they look as before.
- In Safari on a phone, a class's menu opens the page that's pressed (it ignored the press).

# Leaving a quiz or test locks the student out (Dec 28, 2026): live since Dec 29 (evening), `9eccdc85`

Branch `claude/leaving-a-test`, on release 8 (`00946ce9`), for release 9: joined with the score so far in
`claude/release-9`. Review and hand test:
`docs/review/leaving-a-test.md`. One migration, December 14, 2027, 23:50.

- The questions go until a teacher lets the student back in; one 5-second return; on by default.

# Three small fixes from the check of release 7 (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/live-site-fixes-11`, on main `21cb0848`. Review and hand test:
`docs/review/live-site-fixes-11.md`. No migration.

- Labs and lessons show in Recent; "Save and go back" after a proof goes back; Undo clears Recent.

# The dissection table: muscles and bones (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/project-thread-6dtsej`, on `claude/next-release` (4f08e528). Review and hand test:
`docs/review/dissection-lab.md`. Five migrations, `20271214180000` to `20271214220000`, after the investigation lab's. The differences from titration
and the muscle facts need Nic's OK.

# One name: Introduction to Stoichiometry (Dec 28, 2026): live since Dec 29, `394838da`

The mole ratios practice, check and test get the lesson's new name. Migration
`20271214234000_mastery_lab_library_titles.sql` changes three stored titles, and nothing already in a class.

# Notes in the library (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/made-notes`. Mole ratios and Balancing equations each have notes: slides, a handout and an answer
key to look over, and "Its notes" when adding the lesson. How it works: `docs/library-design.md` §9. Review and hand
test: `docs/review/library.md`. Migration `20271214233000_mastery_lab_library_notes.sql`, then the private SQL file.

# Notes made in STEMwise (Dec 28, 2026): live since Dec 29, `394838da`

Branch `claude/made-notes`, on `claude/own-notes`. "Make them here" in New notes: slides with words to fill in,
the handout and answer key they turn into, Present, printing, and typing on the handout. How it works:
`docs/made-notes-design.md`. Review and hand test: `docs/review/made-notes.md`. Migration
`20271214230000_mastery_lab_made_notes.sql`.

# Notes from a teacher's own files (Dec 28, 2026): live since Dec 29, `394838da`

A new kind in Units, "Notes": slides, a handout and an answer key, each a Google link or an upload,
and videos by link. Present opens the slides, then offers to give every period the answer key. How it works:
`docs/notes-design.md`. Review and hand test: `docs/review/own-notes.md`. Migration
`20271214223000_mastery_lab_notes.sql`.

# Attendance and conduct for observers (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/observer-attendance`, on `claude/library-test-drafts`. Review and hand test:
`docs/review/observer-attendance.md`. One migration, `20271214160000`.

- Two boxes on an observer's Home, with totals, each class and every date. Made-up records.
- The office says who an observer is. Tutors see attendance without reasons, never conduct.

# The unlabeled jar, the first investigation lab (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `investigation-lab`, on `claude/library-test-drafts`. Review and hand test:
`docs/review/investigation-lab.md`. One migration, `20271214170000`.

- Students pick the tests, rule substances out, and write a proof. It works on a phone.
- You read the proof (2 of the 10 points). Needs grading lists the ones waiting.

# Finding your way (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/wayfinding`, on `claude/library-test-drafts`. How it works:
`docs/wayfinding-design.md`. Review and hand test: `docs/review/wayfinding.md`. No migration.

- A class's tabs are on every page in it, and one link goes back to the page you came from,
  where you were on it.
- Headings, browser tabs and the menu agree, and the menu has a Recent list.

# Test drafts in the library (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/library-test-drafts`, with `claude/live-site-fixes-7` to `-10` merged in. Review and hand
test: `docs/review/library.md`. One migration, `20271214150000`.

- Type `balancing test` in the library. Adding it makes a hidden 10-question draft, or
  puts the questions in a draft you've started. You read them before it can be assigned.
- The questions load from a file that isn't in this repository, after the migration
  and before the app.

# Labs that can't save, new attempts, and smaller fixes (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/live-site-fixes-10`. Review and hand test:
`docs/review/live-site-fixes-10.md`. No migration; the scoring rules don't change.

- A lab or lesson says when work isn't saved, asks before leaving, and lets a signed-out student
  sign in on the same page. A new attempt asks before it ends the one in progress.
- Titration waits for the pink drop; Enter and `\` work after New trial and the slider.
- A late score that counts as 0 says why on the student's Grades page.

# Signed out during a quiz, and a covered button (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/live-site-fixes-9`. Review and hand test:
`docs/review/live-site-fixes-9.md`. No migration, no scoring change.

- A student whose sign-in ends during a quiz is told, and signs in on the same page without
  losing an answer.
- "Submit now" is above a docked periodic table.

# Signing out, and what counts as missing (Dec 28, 2026): live since Dec 28, `6a6083b8`

Branch `claude/live-site-fixes-8`. Review and hand test:
`docs/review/live-site-fixes-8.md`. No migration, no scoring change.

- Sign out ends the sign-in on that computer only, and a hand-in's page opens even when the
  sign-in service is busy.
- Practice that reached 100% by its due time is Done, not Missing; a lab nobody handed in is
  Missing everywhere, not Late.

# A message that moved the page, and two library leftovers (Dec 27, 2026): live since Dec 28, `6a6083b8`

Branch `claude/live-site-fixes-7`. Review and hand test:
`docs/review/live-site-fixes-7.md`. No migration, no scoring change.

- When See as a student can't open, the reason is in a pop-up, so Assign… stays put.
- The library's Add button reaches the right edge, and its list says "comes with practice,
  and you can add a check".

# Short checks in the library (Dec 27, 2026): live

Branch `claude/library-checks`. Review and hand test: `docs/review/library.md`.
One migration, `20271214140000`. Live since Dec 27, `853e00e1`.

- Mole ratios and Balancing equations each have a five-question quiz, offered and not
  ticked when you add the lesson. It arrives hidden, as the class's own copy.
- The questions load from a file that isn't in this repository, after the migration
  and before the app.

# Two small fixes from the live site (Dec 27, 2026): live

Branch `claude/live-site-fixes-6`. Review and hand test:
`docs/review/live-site-fixes-6.md`. No migration, no scoring change. Live since Dec 27, `853e00e1`.

- Materials archives a practice and its skills together, in any order.
- See as a student on work in a hidden unit says that the unit is hidden.

# Practice in the library (Dec 27, 2026): live

Branch `claude/library-practice`. Review and hand test: `docs/review/library.md`.
One migration, `20271214130000`. Nic said yes to the questions on Dec 27.

- Mole ratios and Balancing equations each come with practice, ticked when you add the
  lesson. It arrives hidden, as the class's own copy.
- Undo takes it back only while nothing in it has been changed, assigned or used.
- The questions were loaded from a file that isn't in this repository, after the
  migration and before the app. Changing them means loading that file again.

# The library, first version (Dec 27, 2026): live

Branch `claude/library`, on main. Review and hand test: `docs/review/library.md`.
No migration, no database function changed, no scoring change.

- Teachers search STEMwise's lessons and labs, try them and add them to classes, from
  the left menu or from Units, Materials and Find. Students can't reach it.
- Labs that don't save work yet can be previewed and not added.

# A big class with many quizzes stays quick (Dec 27, 2026): live

Branch `claude/faster-big-class-reads`. Review: `docs/review/faster-big-class-reads.md`.
Two migrations, `20271213120000` and `20271213130000`. No grade or permission changes.

- With 30 quizzes for 150 students, a teacher's Home and Students no longer run into the
  database's 8 second limit.

# "Is this question held for a quiz?" stays quick (Dec 27, 2026): live

Branch `claude/faster-held-questions`. Review: `docs/review/faster-held-questions.md`.
One migration, `20271212120000`. No answer changes.

- Units, practice, skill and quiz pages no longer slow down with every quiz of the year.

# Safari shows a page's outline sooner (Dec 27, 2026): live

Branch `claude/safari-shows-sooner`. Review: `docs/review/safari-shows-sooner.md`.
No migration.

- In Safari, a page opened fresh shows its menu and outline in 0.3 seconds. A big
  class's Units stayed white for 5.

# A save whose answer got lost, on open work (Dec 27, 2026): live

Branch `claude/live-site-fixes-5`, on `claude/live-site-fixes-4` (below). Review:
`docs/review/live-site-fixes-5.md`. No migration, no scoring change.

- Save changes no longer says "Nothing saved yet" when it can't tell. It finds out, and
  the page shows what students have.
- A change made while a save is on its way is the only one still counted as unsaved.

# Two tabs on one open quiz (Dec 26, 2026): live

Branch `claude/live-site-fixes-4`, with `claude/lighter-quiz-page` (below) merged in.
Review and hand test: `docs/review/live-site-fixes-4.md`. No migration, no scoring change.

- Questions another tab or teacher added to an open quiz stay when an older page saves.
  The same for a practice's skills and what a resource is shown with.
- A practice score in a student's Work list says "now".

# A quiz's page without every question of the class (Dec 26, 2026): live

Branch `claude/lighter-quiz-page`. Review and hand test:
`docs/review/lighter-quiz-page.md`. No migration, no scoring change.

- "Pick from a skill" and "Random from a skill" read a skill's questions when it's
  chosen, so a quiz opens with about a fifth of the data in a big class.
- After "Sign out everywhere", the person's next page always says why.

# Needs attention stays quick with many practice answers (Dec 26, 2026): live

Branch `claude/faster-practice-flags`. Review:
`docs/review/faster-practice-flags.md`. One migration, `20271211120000`.

- Two lists behind Needs attention are worked out a faster way, with the same
  rows. Before, class pages would have stopped opening at about 14,000 answers.

# Lighter pages, third batch (Dec 26, 2026): live

Branch `claude/lighter-pages-3`. Review and hand test:
`docs/review/lighter-pages-3.md`. No migration, no scoring change.

- One student's page, an assessment's page and practice pages ask the database for less.
- Grades, Units and Materials send a quarter less code: the text editor comes when it's shown.

# Saves whose answer got lost, typing before the page is ready, and small fixes (Dec 26, 2026): live

Branch `claude/live-site-fixes-3`, on main. Review and hand test:
`docs/review/live-site-fixes-3.md`. No migration, no scoring change.

- A save that went through but lost its answer no longer asks "changed in another window",
  leaves an extra category, or makes a second copy on Try again.
- What's typed, chosen or ticked before a slow page is ready counts, and no longer disappears.
- The small numbers in formulas are a third larger. Three small fixes in Results, Find and Unit work.

# More bugs found on the live site (Dec 26, 2026): live

Branch `claude/live-site-fixes-2`, on `claude/quiz-saving`. Review and hand test:
`docs/review/live-site-fixes-2.md`. No migration, no scoring change.

- Two teachers, or two tabs, no longer lose each other's scores, comments, categories,
  questions, dates or text. The same thing changed twice: it asks, or says so.
- A dropped connection keeps the page and what was typed on it, on about 110 buttons
  and forms. Saves load the page once instead of twice.
- "+1 day" keeps the time of day when the clocks change, and about 12 smaller fixes.

# A quiz keeps saving when the connection drops (Dec 26, 2026): live

Branch `claude/quiz-saving`, on `claude/live-site-fixes`. Review and hand test:
`docs/review/quiz-saving.md`. No migration, no scoring change.

- One short Wi-Fi drop stopped every later answer from saving, and Submit hung. Now each
  answer is tried again until it's saved, and Submit never leaves one out.
- Practice and Hand in keep their page when the connection drops.

# Four bugs found on the live site (Dec 26, 2026): live

Branch `claude/live-site-fixes`. Review and hand test:
`docs/review/live-site-fixes.md`. No migration, no scoring change.

- Words written before a student preview are still there after it, everywhere.
- "Close now" names the students whose own later date still lets them in.
- Student view's bar no longer covers a lesson's sound and replay buttons.

# Lighter pages, second batch (Dec 26, 2026): live

Branch `claude/lighter-pages-2`. Review and hand test:
`docs/review/lighter-pages-2.md`. No migration, no scoring change.

- Student pages, live view, results, grading and the pages for one item read
  much less, and show the same things.
- Moving between a class's tabs makes about 40 % fewer requests.

# Pages ask the database for less (Dec 26, 2026): live

Branch `claude/lighter-pages`. Review and hand test:
`docs/review/lighter-pages.md`. No migration, no scoring change.

- Home, Grades, Units and the other class pages make about a third fewer
  requests, and show the same things.
- When the database doesn't answer, a page says so after 12 seconds.

# Labs: High and Medium are quicker, and Safari opens on Auto sooner (Dec 26, 2026): live

Branch `claude/project-thread-l0fwt2`. Review:
`docs/review/lab-high-medium.md`. No migration, no scoring change.

- High is about 20% faster in titration and density in Chrome, and about a
  third faster in Safari's engine. Mole conversions is about 45% faster.
- On Auto in Safari, titration and density open in 2 to 3 seconds, not 6.

# Fix: hologram labs were black on Medium and High (Dec 26, 2026): live

**Live since Dec 26, 2026** (`6a9d13c4`). Review:
`docs/review/hologram-black-screen.md`. No migration, no scoring change.

- Guided labs at the hologram table show their picture on every graphics
  level again. A new test looks at the picture itself, in all 11 labs.

# Labs open faster, and Auto is smooth from Start (Dec 26, 2026): live

Branch `claude/project-thread-l0fwt2`, with the arms and the hologram table.
Review: `docs/review/lab-first-opening.md`. No migration, no scoring change.

- The first opening is about 2 seconds quicker, the pause after Start is
  gone, and Auto picks its graphics before Start.
- Glass is lighter to draw on Medium and High, and looks the same.

# Labs run more efficiently, same picture (Dec 26, 2026): live

Branch `claude/project-thread-l0fwt2`. Review and hand test:
`docs/review/lab-efficiency.md`. No migration, no scoring change.

- All ten labs: smoother at every graphics level, and quicker to reopen on
  Low and Medium (not the first time). No graphics setting was lowered.
- Finger drags on phones and tablets no longer stop partway.

# The menu holds still, and grading opens faster (Dec 26, 2026): live

Branch `claude/steadier-checks`, on the lessons release. Review and hand test:
`docs/review/steadier-checks.md`. No migration.

- The menu's gray placeholder no longer moves 10 pixels while a page loads.
- The grading view asks for one hand-in instead of the whole class, and gets the
  first PDF ready while it waits.

# Lessons: the first two (Dec 26, 2026): live

**Live since Dec 26, 2026** (`a4140368`), for Nic to try with made-up classes. One migration, applied
(`docs/review/lessons.md`, with a 10-step hand test).

- A new kind of assignment that teaches, practices, then asks six questions:
  Mole ratios and Balancing equations.
- Finishing gives full points, or a teacher can grade the best score.
- Before students use them: two balancing shortcuts and the balancing order to
  check against how it's taught.

# Admin, Classes: a choice right after a search is kept (Dec 26, 2026): live

**Live since Dec 26, 2026** (`a4140368`). Review: `docs/review/admin-search-click.md`.
No migration.

- A row's Change, Reopen and other buttons wait until the search has caught up.

# Canceled changes stay canceled (Dec 26, 2026): live

Branch `claude/canceled-changes`. Review and hand test: `docs/review/canceled-changes.md`.
No migration.

- Cancel now clears the kept copy before the changes leave the page, so a quick
  reload can't bring them back.

# Density: one figure is enough for a small percent error (Dec 25, 2026): live

Branch `claude/project-thread-lnge41`, on top of the eight new labs below.
Review: `docs/review/density-hand-test.md`, "Answered". No migration.

- Scoring change: under 1 %, a percent error with one significant figure
  (0.1 %) gets full credit. Attempts already started keep the old marking.

# The eight new labs together (Dec 25, 2026): live, for a teacher's Preview only

Branch `claude/project-thread-bzq1ut`, which also has the teacher Home fix below.
Review and hand test: `docs/review/new-labs.md`. No migration.

- Atomic structure, polarity and IMFs, mole conversions, balancing, ionic
  equations, activity series, stoichiometry and gas laws, all Coming soon.
- Students can't open them. Which to keep is Nic's choice.

# Teacher Home holds still at weekends (Dec 25, 2026): live

Branch `claude/project-thread-en1ulm`. Review: `docs/review/home-weekend-jump.md`.
No migration.

- At a weekend, what's below "Today" jumped as the page loaded. It doesn't now.
- The two unreliable tests from release 16 are steadier.

# Density lab hand test and fixes (Dec 24, 2026): live

Branch `claude/project-thread-lnge41`. Review: `docs/review/density-hand-test.md`.
No migration, no scoring change.

- Drying a sample, dropping one in, the notebook's tabs and leftover labels
  are fixed. The label and sleeve fixes also apply to titration.
- One significant figure in a percent error: answered yes, under 1 %
  (above).

# The density lab, brought up to titration (Dec 24, 2026): live in Preview

Branch `claude/project-thread-lnge41`. Review and hand test:
`docs/review/density-bar.md`. No migration. Density stays Coming soon.

- The bench opens like titration's: Salty in view, numbered samples, a
  sink, and the **computer** with your readings.
- You see the water: pouring, emptying into the sink, the splash.
- "Your turn" marks the way back to the bench and the notebook; the
  report looks like titration's.
- At phone width, in both labs, Back to bench can be pressed again.

# Release 16: five pieces joined (Dec 24, 2026): live

Branch `claude/release-16`. The order of its four migrations, and its checks:
`docs/review/release-16.md`. The four entries below, and `co-teacher-fixes.md`, say what's in it.

# Materials and Find (Dec 24, 2026): live

Review and hand test: `docs/review/materials.md`.
One migration, database first.

- A **Materials** tab lists everything in a class, in a unit or not, showing or not. Units
  shows only units.
- A **Find** box on every class page and Home.
- **+ New** starts with the unit being taught, and every thing's page says which unit it's in.

# Grades over time (Dec 24, 2026): live

Branch `claude/grades-over-time`, on `claude/release-15`. Review and hand test:
`docs/review/grades-over-time.md`. One migration, database first.

- One graph of every class for students and observers, with classes and dates to choose.
- One class's own line on its Grades tab. Observers still open on Home.

# Phone photos: a shake that pauses is blurry too (Dec 24, 2026): live

Branch `hand-in-blur`, from release 14. No migration. Review:
[`hand-in-blur.md`](hand-in-blur.md).

- A phone photo smeared by a moving hand is refused even when part of it is
  sharp. The computer's camera is unchanged.

# Admin › Classes: moving a class (Dec 24, 2026): live

Branch `claude/admin-classes`, on co-teachers. Review and hand test: `docs/review/admin-classes.md`.

# School years, new classes and past classes (Dec 24, 2026): live

Branch `claude/school-years`. Review and hand test: `docs/review/school-years.md`. Four
migrations, database first.

- Admins make the classes, set up next year early, and close or reopen a year.
- Teachers find classes from any year, and copy one into a new class.
- Closed classes stay open to look at, for students and observers too.

# Co-teachers, helpers and private notes (Dec 24, 2026): live

Branch `claude/co-teachers`. Review and hand test: `docs/review/co-teachers.md`. Three
migrations, database first.

- Add a **co-teacher** or a **helper** to a class, for every period or some, all year or
  until a date.
- Grading together: who has which student open, and who gave each score.
- **Private notes** about a student, for you or the class's teachers.

# Release 14: four pieces joined (Dec 24, 2026): live

Branch `claude/release-14`. The order of its seven migrations: `docs/review/release-14.md`. The
four entries below say what's in it.

# Work for only some students, and student groups (Dec 24, 2026): live

Branch `claude/some-students`, on `claude/rubric-override`. Review and hand test: `docs/review/some-students.md`.
Three migrations, database first.

- Choose who gets each piece of work, with different dates for some, and make-ups for a missed test.
- "Not given" in Grades never counts and is never missing.
- Lab tables, teams students pick, lists only you see, and one hand-in for a whole group.

# Overriding a rubric's score, and Canvas rubrics and announcements (Dec 24, 2026): live

# Free weekly backups (Dec 24, 2026)

Branch `database-backup`: documentation only. Review:
`docs/review/database-backup.md`; how it works: `docs/backups.md`.

Branch `claude/rubric-override`, on `claude/rubrics-news-import`. Review and hand test: `docs/review/rubric-override.md`.
One migration, database first.

- Every row is scored first; then the teacher can type another final score.
- Students see what the rubric gave and the score that counts.

# Help button, and problems and ideas (Dec 24, 2026): live

Branch `claude/help-button`. Review and hand test: `docs/review/help-button.md`. One
migration, database first.

- **Help** on every page, for what's broken, confusing, or an idea. Yours to answer under
  Admin › **Problems and ideas**.
- Students can tell their teacher a question is wrong, from inside a quiz or practice.

# Observers: the office invites, one student at a time (Dec 24, 2026): live

Branch `claude/observers`, on `claude/admin-people`. Review and hand test: `docs/review/observers.md`.

- The school office invites parents, guardians and tutors, one or many at once.
- Observers' Home shows one student at a time, with the others a press away.
- One migration, database first, after Admin's.

# Admin: four tabs, and People (Dec 24, 2026): live

Branch `claude/admin-people`, on main. Review and hand test: `docs/review/admin-people.md`.

- Find anyone in the school, see why they can't sign in, and turn sign-in off or on.
- One migration, database first. It adds a small check before every request to the database.

# Full rubrics (Dec 24, 2026): live

Branch `claude/rubrics`, on `claude/home-news`. Review and hand test: `docs/review/rubrics.md`.
Two migrations, database first.

- Each class has its rubrics, with levels that fill in. Share them with other teachers.
- On hand-ins and on typed, paper and file questions, scored with a click a row.
- Students see how each row went, and you see how the class did on each.

# Home, class news and the News list (Dec 24, 2026): live

Branch `claude/home-news`. Review and hand test: `docs/review/home-news.md`. One
migration, database first.

- A shorter Home for teachers and students, with a limit in every list and **Dismiss**.
- Class news to any of your periods, and one News list in the menu.

# After a score (Dec 24, 2026): live

On `claude/release-10`, with the Grades page below. Review and hand test:
`docs/review/after-score.md`. Two migrations, database first.

- Under a quiz or test score, the skills that cost points and the questions that did.
- "Practice what you missed", with new questions. You decide on each quiz or test whether
  it's on and whether it earns points back; course defaults have the same choices.

# A better Grades page, for students and observers (Dec 24, 2026): live

Branch `claude/grades-page`. Review and hand test: `docs/review/grades-page.md`.
One migration, database first.

- What to do next, "What if?", how the class did, and every score in four groups.
- Parents are now "observers" everywhere. They see grades, and can follow several students.
- A switch in Class settings turns the class comparison off.

# Feedback for each answer, and Canvas Studio videos (Dec 23, 2026): live

Branch `claude/studio-videos`. Review and hand tests: `docs/review/question-types.md`,
parts 10 and 11. Two migrations, database first.

- A switch on each question with choices, and a class default that starts off.
- Explanations now also show in quizzes and tests, with the right answers.
- Each Canvas Studio video becomes a video lesson that says what it still needs.

# Answers you grade, files, matching, order, groups, click the picture (Dec 23, 2026): live

Branch `claude/question-types-links`. Review and hand tests: `docs/review/question-types.md`,
parts 5 to 9. Four migrations, database first.

- Typed, paper and file answers, graded by question or by student.
- Matching, put in order, sort into groups and click the picture check themselves.
- All of them, and activities in passages, come over from Canvas.

# An Overview for students and parents (Dec 23, 2026): live

Branch `claude/class-overview`, on `claude/question-types` (`609b800`). Review and hand test:
`docs/review/class-overview.md`. One migration, database first.

- A class opens on Overview for students and parents: unit, dates, work, skills, you.
- Your own first tab is now Dashboard; the new Overview tab is where you fill it in.

# Slimmer sizes everywhere (Dec 23, 2026): live

Branch `claude/slimmer-sizes`, on top of `save-changes`. Review and hand test:
`docs/review/slimmer-sizes.md`. No migrations.

- Headings, tabs, buttons and spacing are smaller on every page; normal text stays 14 px.
- Touch screens keep full-size buttons.

# Fairer checking of fill in the blanks and number answers (Dec 23, 2026): live

Branch `claude/question-types`, on top of `save-changes`. Review and hand test:
`docs/review/question-types.md`. One migration, database first.

# Choose what students can hand in (Dec 23, 2026): live

Branch `hand-in-file-types`, on `claude/slimmer-sizes` (`e083112`). Review and hand test:
`docs/review/hand-in-file-types.md`. One migration, database first.

- Photos, PDF files, Word files: ticked on each hand-in, with a class default.
- A Word file becomes pages to mark; the file itself can be downloaded.
- The Canvas import keeps the types each assignment took.

# Save changes on work students can open (Dec 23, 2026): live

Branch `save-changes`, on top of `d74bb8f`. Review and hand test:
`docs/review/save-changes.md`. One migration, database first.

- Edits to work students can open wait for **Save changes**; drafts still save by themselves.
- Leaving asks, and a closed browser loses nothing.
- A student reading or handing in is told when the teacher changed it.

# Practice and quizzes, the last bits (Dec 23, 2026): live

Branch `claude/practice-quiz-finish`, on `d74bb8f`. Review and hand test:
`docs/review/practice-quiz-finish.md`. No migrations.

- A started quiz has no links to other work.
- A practice's score so far is the same number everywhere a teacher looks.

# Canvas import: ungraded groups (Dec 23, 2026): live

Branch `claude/canvas-ungraded-groups`, on top of 0439591. Review report:
`docs/review/canvas-ungraded-groups.md`. One migration, database first. Not
deployed.

# Canvas import: grade setup and hand-ins (Dec 23, 2026): live

Branch `claude/canvas-grade-setup`, on top of `claude/student-ready`. Review
report: `docs/review/canvas-grade-setup.md`. One migration.

# Practice and assigning, ready for students (Dec 23, 2026): live

Branch `claude/student-ready`, with the dates and weights branch in it. Review
and hand test: `docs/review/student-ready.md`. Four migrations, database first.

- Practice earns part credit, and full screen is the teacher's choice.
- Assigning says what it will do, asks before opening now, and can be undone.
- A new class asks about late work; a quiz's clock starts with its first question.

# Dates and weights wait for a click (Dec 23, 2026): live

Branch `confirm-dates-and-weights`, on top of the white page tops and typed grades. Review and
hand test: `docs/review/confirm-dates-and-weights.md`. One migration,
database first.

- Changing a date on assigned work waits for a button that says what it does.
- New category weights wait, and say how many grades they'd change.

# White page tops, tabs and steps (Dec 23, 2026): live

Branch `claude/white-top-and-tabs`, on top of the navy unit bars and tables.
Review and hand test: `docs/review/white-top-and-tabs.md`. No migrations.

- The top of every page is white, and every tab has an outline.
- Editors and the Canvas import show steps with circles.
- A parent's page for each student has three tabs.

# Type grades in the gradebook (Dec 23, 2026): live

Branch `gradebook-typing`, on top of `claude/project-thread-gg6uio`. Review and hand test:
[`gradebook-typing.md`](gradebook-typing.md). One migration, database first.

- Click a cell on Grades and type a score, or EX, MI or LA. Whole cells are colored
  for Late, Missing and Excused, and the score still shows.
- Details beside the table: status, late points, a note to the student, history.

# Navy unit bars and striped tables (Dec 23, 2026): live

Branch `claude/project-thread-gg6uio`, on top of the second release (`99bc214`).
Review and hand test: `docs/review/unit-bars-and-tables.md`. No migrations of
its own.

- An open unit has a navy bar, and its weeks run edge to edge.
- Every table has white and gray rows; period rows are navy.

# Fill in, curve and hide scores (Dec 22, 2026): live

Branch `claude/project-thread-g6ai23`. Review and hand test:
`docs/review/score-changes.md`. Two migrations, database first.

# Big classes and class sign-ins (Dec 22, 2026): live

Branch `faster-big-grades`, from `main`. Review and hand test:
[`faster-big-grades.md`](faster-big-grades.md). One migration; the database can
go first.

- Grades, Students and Home open for a class of 150 students with 30 assessments.
- A whole class can sign in at once: a busy sign-in waits and tries again.
- Nobody is signed out because Supabase is busy.

# Needs grading (Dec 22, 2026): live

Branch `needs-grading`. Review and hand test:
`docs/review/needs-grading.md`. One migration, database first, after student
view's.

- Home and each class list handed-in work with no score yet, with a button for
  each period; counts on the Grades tab, in the menu and in Units.

# Class tabs load only what they show (Dec 22, 2026): live

Branch `claude/project-thread-i9mjx3`. Review and hand test:
`docs/review/class-tabs-load-less.md`. No migrations.

- Overview, Students, Grades, Syllabus and Settings no longer load the whole
  class. Nothing on them should look different.

# Look 38: navy frame, white pages (Dec 22, 2026): live

Branch `claude/project-thread-gg6uio`. Review: `docs/review/look-38.md`.
No migrations.

- White and gray pages with thin green lines; navy only for the menu and the
  top.
- A slim menu; My Classes opens the class list beside it.

# The computer camera is a mirror (Dec 22, 2026): live

Branch `hand-in-mirror`, from `main`. No migration. Review:
[`hand-in-mirror.md`](hand-in-mirror.md).

- The live picture is a mirror; the picture handed in is the right way round.

# Student view (Dec 22, 2026): live

Branch `claude/project-thread-9q9hmy`. Review and hand test:
`docs/review/student-view.md`. One migration, database first, after the grading
steps.

- **See as a student** opens the student's own pages as a Test student that
  saves real work and counts nowhere. Reset clears it.

# Gradebook column widths and item menus (Dec 22, 2026): live

Branch `claude/project-thread-g6ai23` (on `main`). Drag a heading's edge on
Grades to change its column's width, and open the menu on it for due dates,
sorting, messaging and more. No migration. See
`gradebook-column-widths.md`.

# Dragging in Units, and labs only when assigned (Dec 22, 2026): live

Branch `claude/project-thread-i9mjx3`. Review and hand test:
`docs/review/units-drag-labs.md`. One migration; the database can go first.

- Units: one item lifts, by its name too, and lands on the gold line.
- Students do only the labs their teacher assigns: no Labs page or free play.
- A big class with no current unit opens only its first unit, so Units loads faster.

# Sizes, gray text and scrolling (Dec 22, 2026): live

Branch `claude/project-thread-gg6uio`. Review: `docs/review/look-sizes.md`.
No migrations.

- Text, buttons and boxes are back to about their old sizes; gray text is
  darker.
- The tabs stay in view while an assessment is edited.

# Hand-in photos, round two (Dec 22, 2026): live

Branch `hand-in-scan-2`, from `main`. Fixes from Nic's hand test. No
migration. Review: [`hand-in-scan-2.md`](hand-in-scan-2.md).

- The computer's camera finds a page held up in front of a white wall.
- The blur check looks at the writing alone, so a sharp desk or a full page
  can't hide a blurry photo.
- Phone photos are cropped to the page (a checkbox turns it off).

# Quarters and the other semester choices (Dec 22, 2026): live

Branch `claude/project-thread-1px87w`. Review and hand test:
`docs/review/quarters.md`; step 6, the last. One migration, database first.

- An admin can choose quarters, grades that carry on, exam shares, a year grade
  and no late work after closing. Nothing changes until one is applied.

# Closing a semester (Dec 22, 2026): live

Branch `claude/project-thread-1px87w`. Review and hand test:
`docs/review/close-semesters.md`; step 5 of 6. One migration, database first.

- Teachers say their grades are ready, an admin closes the semester, and the
  grades saved then stay unless an admin approves a change.

# Semester dates (Dec 22, 2026): live

Branch `claude/project-thread-1px87w`. Review and hand test:
`docs/review/semesters.md`; step 4 of 6. One migration, database first.

- Each semester gets its own class grade once an admin presses Use these
  dates. Until then, nothing changes.

# Drop the lowest (Dec 22, 2026): live

Branch `claude/project-thread-1px87w`. Review and hand test:
`docs/review/drop-lowest.md`; step 3 of 6. One migration, database first.

- A number for each gradebook category; nothing changes until you press Apply.

# Letter grades (Dec 22, 2026): live

Branch `claude/project-thread-1px87w`. Review and hand test:
`docs/review/letter-grades.md`; step 2 of 6. One migration, database first.

- A letter beside every class grade, a switch for each class, and the scale
  and rounding on the Admin page.

# Excused work (Dec 22, 2026): live

Branch `claude/project-thread-1px87w` (from `main`). Review and hand test:
`docs/review/excused-work.md`; design: `docs/letter-grades-semesters-design.md`,
step 1 of 6. One migration, database first.

- Excuse a student from any graded work, in Grades (or type EX) and on the
  item's results. It doesn't count, even with a score, and the score is kept.
- Students and families see "Excused". There's nothing to hand in or take.

# The new look (Dec 22, 2026)

Branch `claude/project-thread-gg6uio` (on the gradebook and the Units view).
Review and one hand test for all three: `docs/review/new-look.md`. No
migrations.

- Navy menu, medium-blue page tops, white panels with navy title bars, on
  every page. Appearance only.
- The site's own "Are you sure?" pop-ups instead of the browser's.
- Phones: a menu button, and one slim bar when held sideways.

# Units view set by the teacher (Dec 22, 2026)

Branch `claude/project-thread-8dsdh4`, from `main`. Students see units in
the view their teacher picked, List or Week by week, and can't switch unless
the class allows it (new class setting, off). One migration; the database
must go first. Review: [`units-view-choice.md`](units-view-choice.md).

# Gradebook feedback (Dec 22, 2026)

Branch `claude/project-thread-g6ai23` (from `main`). Review and hand test:
`docs/review/gradebook-feedback.md`; design: `docs/class-grade-design.md`.
Two migrations, database first.

- Averages count work once it's handed in, graded and shared, due or not.
- Filters on Grades, several at once, with search for students and items.
- Points or percent for each item, with a default for the class.
- Group by period can be turned off, for one list by name.
- Period names stay visible when scrolling right; item names are links.
- Dropdown arrows have room, everywhere in the app.

# faster-my-tests (Dec 22, 2026)

Branch `faster-my-tests`, from `main`. A student's list of assessments
loads about 12 times faster (27.3 s → 2.3 s for a student with 240
assessments; one assessment 257 ms → 40 ms). Nothing on screen changes.
One migration; the database can go first. Review:
[`faster-my-tests.md`](faster-my-tests.md).

# Release Dec 21c: the next four entries together (Dec 22, 2026)

Branch `release-dec21c`: photo hand-ins, two bug fixes, the class grade and a
bigger Salty. Two migrations, database first. Details and checks:
`docs/review/release-dec21c.md`.

# The QR code error, and the computer camera waits for a page (Dec 21, 2026)

Branch `hand-in-scan` (from `main`), not pushed. Review and hand test:
`docs/review/hand-in-scan.md`. The QR code error came
from a wrong setting on the live site, now corrected. The computer's camera
now takes a picture only when it sees a page, once per page, cropped to the
page. No migration.

# Two fixes from the Dec 21 hand test (Dec 21, 2026)

Branch `hand-test-fixes` (from `main`), not pushed. Review and hand test:
`docs/review/hand-test-fixes.md`. A picture added inside a bulleted list is
kept, and the Units page no longer freezes on a big class. No migration.

# Class grade (Dec 21, 2026)

Branch `class-grade` (from `main`), not pushed. Review and hand test:
`docs/review/class-grade.md`; design: `docs/class-grade-design.md`.

- A Class grade column in Grades and its export, weighted by the class's
  categories, with the breakdown on each student's page.
- A Grades tab for students on each class. Scores you haven't shared stay
  hidden.
- Bigger items count more, by points, as Canvas does. Practice and labs have
  a new Points setting, 10 to start.
- Once a class has categories, graded work can't be assigned without one.
- Students see their grade as soon as the first score is graded and shared.
- Two migrations, one new column; the database goes first.

# A bigger, livelier Salty and bigger practice questions (Dec 21, 2026)

Branch `bigger-salty`. Review and hand test: `docs/review/bigger-salty.md`.
Salty sits beside the question about five times wider, blinks, and reacts to
each answer. Question text is bigger, and students can zoom by pinching or
with A− / A+. No migration.

# Roles: parents and the Admin page (Dec 21, 2026)

Branch `roles` (from `ui-polish`, which it includes), not pushed. Review
and hand test: `docs/review/roles.md`; design: `docs/roles-design.md`.

- Parents, as Canvas observers: a student makes a family code in Profile;
  a parent enters it and sees that student's classes, what's due and skill
  levels, read-only. Teachers see who is linked; only admins remove a link.
- An Admin page: teachers, invite a teacher, invitations waiting, family
  links.
- Two migrations, new things only; the database can go first. Full
  browser suite: 539 passed, 0 failed.

# Density lab: two hand-test fixes (Dec 21, 2026)

Branch `density-fixes` (from `ui-polish`), not pushed. Review and hand
test: `docs/review/density-fixes.md`. Guided: only the balance glows for a
sample not yet weighed; the cylinder's water has a curved meniscus. Density
stays Coming soon; your list of "other errors" (roadmap item 3) is still
needed. No migration.

# Hand-in instructions in the one editor (Dec 21, 2026)

Branch `hand-in-editor` (from `ui-polish`), not pushed. Review and hand
test: `docs/review/hand-in-editor.md`. Hand-in instructions now use the
rich-text editor (lists, links, pictures, files); students see them
formatted. One migration (new column; database can go first). Also fixes
"Add a blank" losing the cursor. The lab speed test needs a rerun with the
screen awake.

# UI/UX polish for teachers and students (Dec 21, 2026)

Branch `ui-polish` (from `prod-fixes-dec21`, which it includes), not
pushed. Review and hand test: `docs/review/ui-polish.md`; choices with
alternatives: `docs/ui-polish-dec21.md`.

- Buttons one height per group, teacher pages use the window, menu arrows
  right after the word, quiet icon-and-word item types instead of colored
  pills, stronger borders, and Salty in practice with six faces and no
  goggles that change with the moment.
- All checks pass (load failures passed on rerun; the frame-rate test
  passes with the screen awake). No migration.

# Stoichiometry lab: the pure core (Dec 21, 2026)

Branch `stoichiometry-lab` (from `ui-polish`), not pushed. Review:
`docs/review/stoichiometry-lab.md`. The model, Salty's steps and scoring
for the percent-yield lab, with tests. No screen yet, not on the catalog;
the 3D bench is the next batch. Nothing to hand test yet.

# Prod fixes: grader saving, unit files, preview pictures (Dec 21, 2026)

Branch `prod-fixes-dec21` (from `main`), not pushed. Review:
`docs/review/prod-fixes-dec21.md`.

- The grader and "Add a file" now save through the server, which also fixes
  "You've been signed out" right after signing in. Real teachers were
  likely hitting this too.
- Pictures show in an assessment's "Preview as student"; "Save and add a
  question" keeps the passage; the Text row's eye and ⋯ stay on the row.
- Checks pass except the lab frame-rate test, which fails the same on
  `main` tonight (screen asleep). Rerun it with the Mac awake, then it's
  ready for "deploy prod-fixes-dec21". No migration.

# Production hand test (the Dec 21, 2026 deploy)

Everything below went live together. These are only the things automated
tests can't judge, or that only the real site has (real phones, real
storage, Vercel's daily jobs). Each feature's own review doc has a longer
hand test. Use a teacher account and a student account in one of its
periods, plus a phone.

**Questions: number answers, pictures, more choices, all that apply,
fill in the blanks, passages**
1. Skill › New question: add a picture (paste one), describe it, save.
   As the student in practice, the picture shows and opens larger.
2. Make an "All that apply" and a "Fill in the blanks" question, and a
   number question with units. Answer each as the student: right, then
   wrong. Is the feedback clear?
3. Make a passage with three questions. On an assessment with a random
   block that draws from that skill, the builder's Random tab says a
   passage's questions come together. Preview as student: the passage
   shows once, with its questions right after it.
4. Units: the notice "Pictures without a description" (if any): its link
   opens the skill filtered to them.

**Rich text, resources, files, syllabus**
5. Write instructions with bold, a list, a link and an equation; the
   student sees them the same way.
6. Add a resource and a file to a unit; open both as the student. Class
   settings › Storage shows the meter, and after a day or two a line like
   "Removed 2 unused pictures …" (only if there were unused files).
7. The Syllabus tab: fill it in; the student sees it.

**Units (the new board)**
8. Add a heading, a text note and a link to a unit. Hide a unit with its
   eye, then show it on a date: the student sees nothing until then.
   Week by week: items sit on the right weeks.
9. The student's class page: Up next, "‹ Unit" at the top of an item, and
   Previous / Next at the bottom.

**Canvas import (your real export)**
10. Import a single quiz with pictures: the pictures come over.
11. Import the course: headings, links and pages come over, units start
    hidden. Delete the imported test class afterwards if you don't want it.

**Videos**
12. A video question with a picture and a number answer; watch as the
    student, answer wrong, then right.

**Photo hand-ins and the grader (all new on the real site)**
13. "+ Add to unit" › Hand-in. As the student on an iPhone: take a good
    photo and a blurry one (refused, with the tip). Hand in; the PDF reads
    well on the phone.
14. On a laptop: **Use your phone**, scan the QR code with a phone (no
    sign-in), take a photo, and see it arrive on the laptop.
15. Teacher: Results › **Grade**: rubric points, a comment, a box and a ✓;
    J/K between students. Show scores; as the student, the marks sit
    where you put them, and **Download with comments** reads clearly.

**Game mode extra credit, Home calendar, class subject**
16. Class settings › Extra credit for stars: turn it on for a unit; Grades
    shows its own column. Students see nothing unless you tick it.
17. As the student: Home › My work › **Calendar**: items on their days,
    no-school days clear, and the phone shows a week.
18. New class: type "AP Bio": Subject fills in as Biology.

**Live view during a quiz**
19. Open an assessment's live view while a student takes it on a laptop.
    Have them leave full screen and come back: "Away" then "Working"
    within a few seconds, every time.

**After one day**
20. Vercel › the project › Cron Jobs: the picture clean-up (11:30 UTC)
    and the calendar sync both ran without errors.

# Dec 21 release: everything together, plus items 8, 9 and the live view

- **`release-dec20`**: every finished branch in one line: the roadmap
  chain (Canvas, units, pictures), GS3, the Home calendar, photo hand-in,
  hand-in from a computer, and the grader. The two lines were built
  without each other, so the later migrations would have quietly undone
  hand-ins. A reconcile migration puts both back together (hand-in kind,
  calendar feed, hand-ins in hidden units, a hidden unit's extra credit).
  Two bugs on the hand-in branch itself were fixed (test files never
  committed; a racy test step). **Look at:** hand-in instructions are
  still a plain text box, not the editor (added to the roadmap). Review:
  `docs/review/release-dec20.md`.
- **`passage-draw`** (item 8, option A): a random block takes a passage's
  questions together, counting each toward N; every student still gets N
  questions and the same points. The builder says so when N can't be made.
  Also fixed: shuffled print versions could split a passage. Review:
  `docs/review/passage-draw.md`.
- **`picture-cleanup`** (item 9): once a day, pictures and files nothing
  uses and older than 2 days are removed, with a line under Storage.
  **Look at:** it reuses the calendar's job key; removal runs with the
  public key, so for the second or two a run takes, someone who guessed a
  file's exact name could read that one unused file. Review:
  `docs/review/picture-cleanup.md`.
- **`live-return`** (spec 18): the cause was an older refresh of the live
  view finishing after the student's "returned" message and putting
  "Away" back. Now newer events can't be undone by older ones, the view
  refreshes every 2.5 s while anyone is away, and refreshes no longer
  queue behind the teacher's buttons. Review: `docs/review/live-return.md`.

Checks on the final `release-dec20` (all four merged): typecheck, lint,
build, unit 749 of 749, DB 596 of 596, full browser suite 524 passed,
1 failed (spec 66 test 1, a one-off: the "Saved" pill can lag one render
behind a click, and the test reloaded in that moment). Rerun once with
spec 41 on a quiet machine: 18 of 18 (lab speed 37 frames a second).

# Roadmap: pictures and the subject guess (Dec 20, 2026)

Four roadmap items, each on its own branch, all tested together on
`roadmap-dec20` (U6 plus all four merged in). Checks on the combination:
typecheck, lint, unit 703 of 703, DB 553 of 553; full browser suite 467
passed, 4 failed (specs 18 and 21: the known live-view flake, Lena's
return was saved but reached the teacher late; spec 41: the computer was
busy), rerun once 40 of 40.

- **Pictures without a description + pictures in "Write new"**
  (`pictures-no-description`, from U6): a folded notice above Units counts
  pictures with no description and links to the skill, filtered to them
  (an amber "Pictures without a description" chip). The test builder's
  "Write new" form now takes pictures, like the bank editor. No migration.
  Spec 60: 9 of 9. Review: `docs/review/pictures-no-description.md`.
- **Pictures in the single-quiz Canvas import** (`quiz-import-pictures`,
  from U6): your export now brings 215 more questions (10 still stay
  behind). **Look at:** this import now uses the course import's reader,
  so equations become text, too-long explanations are dropped (not the
  question), and an explanation with a video is left out whole. No
  migration. Review: `docs/review/quiz-import-pictures.md`.
- **Pictures in unit-video questions** (`video-question-pictures`, from
  U6): the video's question editor gets the picture tools; bank questions
  with pictures can now be added to a video; students see the pictures
  while watching (feedback pictures only after a wrong try). One
  migration (a new table, read-only to students); push the database and
  code together. Review: `docs/review/video-question-pictures.md`.
- **Guess the subject from the class name** (`subject-guess`, from main):
  the Subject list starts empty and fills in from names like "AP Bio" or
  "Honors Chem"; once you pick one, typing doesn't change it; it must be
  chosen before saving. No migration. Review: `docs/review/subject-guess.md`.

# Canvas import: headings, links and home-page tables (U6, Dec 20, 2026)

- **`canvas-units-import`** (U6, from `units-hiding-rules`, with K6
  merged in: the first branch with both lines of work together). A Canvas
  module's text headers become Headings and its outside links become Link
  items, in Canvas's order (indents dropped). A front page holding a table
  of dated rows can become units ("Turn it into units", "Keep it as a
  page" or "Both"), with dates moved to this school year. New choice:
  "Everything starts hidden" (default) or "Keep what was published in
  Canvas". Links to Google Docs and the like are flagged; links into
  Canvas are never kept. Your course: 80 headers → 80 headings, 8 links (5
  flagged), no front-page table (yours is links only). **Look at:**
  imported units now start hidden (before, they showed); "Keep what was
  published" never shows practice or assessments, since the import
  assigns nothing; dates move by whole weeks, so a Monday stays a Monday.
  One migration; the database can go first, after K6's and U5's. Checks:
  unit 684, DB 547, build, import specs 41 of 41; full browser suite 458 passed, 2 failed (specs 18 and 21, a one-off: rerun 33 of 33). Review:
  `docs/review/canvas-units-import.md`.

# Hiding rules (your answers to items 6 and 7, Dec 20, 2026)

- **`units-hiding-rules`** (from `units-week-view`): graded practice
  nobody has started can be hidden before its due date. Once any student
  has done anything in it, it waits for its due date as before, and the
  message now says students have started it. A hidden heading or text no
  longer leaves a trace for students (its place in the list isn't sent to
  them). Stored scores and attempts aren't touched. One migration; the
  database can go first. Checks: unit 636, DB 518 (new tests run as the
  student, and fail without the migration), specs 70, 72, 75, 77: 29 of
  29; full browser suite 452 passed, 0 failed. Review:
  `docs/review/units-hiding-rules.md`.

# Week by week (U5, Dec 20, 2026)

- **`units-week-view`** (U5, from `student-unit-page`): a second view of
  the Units tab, "View: List | Week by week". Each heading starts a row
  of days with three columns: In class, Homework and work due, and Read,
  watch, use. It has the same eyes, ⋯ menu and Select as List, plus drag
  to another day and "+ Add a day". Class settings › Units chooses which
  view students start in, and students can switch. **Look at:** typing
  (a Text's words, a heading's title) stays in List; in the week view,
  moving is by drag only, and the keyboard moves are in List; a dropped
  item goes last in its day; a student's switch isn't saved between
  visits. Fixed
  during checks: a save dropped `?view=week`, so a reload went back to
  List. One migration (adds a column, default List); the database can go
  first. Checks: unit 636, DB 517, spec 77 9 of 9 in both browsers; full browser suite 446 passed, 2 failed: spec 75 (U4's), whose fixed-point click landed below the window once U5's view switch moved the row down. Fixed the test; spec 75 rerun 11 of 11. Review: `docs/review/units-week-view.md`.

# Canvas passages come over (K6, Dec 20, 2026; part of it)

- **`canvas-passages`** (K6, from `shared-passages`): a Canvas reading
  passage (a New Quizzes "stimulus") comes over as a K5 passage, with
  its questions grouped under it, in banks and quizzes. Your course: 10
  passages and 31 questions in them come over. Questions that come over:
  2,226 before, 2,257 after. 14 questions stay behind, because their
  passage is only a video. **Look at:** a question never comes over
  without its passage; the same passage used in two skills becomes two
  passages; the one-quiz import doesn't bring passages yet; 6 blocks of
  text with no questions stay behind until K5's text blocks are built.
  One migration; the database can go first (after K5's). Checks: DB 490
  of 490; unit 618; full browser suite 420 passed, 0 failed. Fixed
  during checks: spec 78 failed twice in Chrome because the test's
  made-up course gave seven passage questions the same Canvas ids as
  another bank's, so the import rightly kept them as "already here". The
  test data now gives them their own ids; the app is unchanged. Review:
  `docs/review/canvas-passages.md`.

# Shared passages (K5, Dec 20, 2026; part of it)

- **`shared-passages`** (K5, from `canvas-fill-in-blanks`): a reading
  passage in a skill with its questions grouped under it. Students see it
  above the card in practice, once before its questions on a test (with
  "Back to the passage"), and shuffling keeps a passage's questions
  together. Review, the teacher's paper and print show it. Changing a
  passage students have seen makes a new version. **Not built yet** (in
  the review doc): text blocks on tests, pictures in passages, and a side
  column on wide screens. Fixed during checks: a refused Canvas file could
  show no message. One migration; the database can go first. Review:
  `docs/review/shared-passages.md`.

# Canvas fill-in questions come over (K4, Dec 20, 2026)

- **`canvas-fill-in-blanks`** (K4, from `fill-in-blanks`): Canvas
  fill-in-the-blank, dropdown and Short answer questions (New Quizzes and
  classic) come over as Fill in the blanks, in the course import and the
  one-quiz import. Your course: 84 of its 85 fill-in questions (194
  blanks, 36 of them menus); the last one belongs to a reading passage
  (K6). Questions that come over: 2,142 before, 2,226 after. **Look at:**
  more than one typo allowed in Canvas becomes one; answers that are only
  numbers become number blanks; Canvas's "regular expression" rule stays
  behind. One migration; the database can go first (after K3's). Review:
  `docs/review/canvas-fill-in-blanks.md`.

# Fill in the blanks (K3, Dec 20, 2026)

- **`fill-in-blanks`** (K3, from `all-that-apply`): blanks inside a
  question's sentence: typed (exact, one typo allowed, or contains;
  capitals can matter), dropdown, or number. "Add a blank" or type `__`.
  Practice says which blanks are right and needs all of them; tests give
  part points (right blanks out of blanks). Review, the teacher's paper,
  results (each blank's most common wrong answer), print and the answer key
  all show them. One migration (turns on `fuzzystrmatch`, which Supabase
  offers); the database can go first. Review: `docs/review/fill-in-blanks.md`.

# The student's class page (U4, Dec 20, 2026)

- **`student-unit-page`** (U4, from `unit-links-files`): students get an
  "Up next" strip, the units laid out as the teacher has them, whole rows
  that open with status words (Not started, Keep going, Late, Missing),
  "Opens …" for scheduled work, "My skills here", ✓ Opened on resources,
  and Next / Previous plus "‹ Unit" on every item page. Finding what's due
  tomorrow took under 0.6 s. Fixed during checks: late-policy ticks made
  before the page was ready were lost. One migration; the database can go
  first. Review: `docs/review/student-unit-page.md`.

# Units: links and files (U3, Dec 20, 2026)

- **`unit-links-files`** (U3, from `unit-headings`): a **Link** (title,
  address, opens in a new tab; never a Canvas address) and a **File** (one
  uploaded file that opens on its own STEMwise page in the browser's
  viewer) as items in a unit, with the same eye, order and Remove as
  headings. Hidden ones never reach students; a file opens only through
  its item. One migration; the database can go first. Review:
  `docs/review/unit-links-files.md`.

# Units: headings and text (U2, Dec 20, 2026)

- **`unit-headings`** (U2, from `units-visibility`): headings (with
  optional dates) and short text notes typed right in a unit's list,
  moved and shown with the eye like any item; "+ Add to unit" in three
  groups and a "+" between rows; a unit overview in the full editor.
  Students see shown ones in order; hidden ones never reach them. One
  migration; the database can go first. Review:
  `docs/review/unit-headings.md`.

# Units: show and hide from the list (U1, Dec 20, 2026)

- **`units-visibility`** (U1, from `canvas-pages`): an eye on every item
  and unit (hidden, shown, or shows on a date), a small panel to show
  graded work to all or some periods with a Due, "can't show yet" reasons
  with a link to the fix, Select for several at once, and "See as a
  student" for any period. Nothing in a hidden unit reaches students. The
  "Draft" tag and "Not assigned yet" column are gone. One migration; the
  database can go first. **Waiting for you:** item 6 above. Review:
  `docs/review/units-visibility.md`.

# All that apply (K2, Dec 20, 2026)

- **`all-that-apply`** (K2, from `more-choices`): a question can have
  several right choices ("Select all that apply."). Practice counts it right
  only when every box is right and says how far off ("You found 2 of the
  3…"); tests give part points. Shown in review, the teacher's paper,
  results and print (square boxes). Canvas "Multiple answers" questions now
  come over. **Look at:** ticking every box on a test earns 0, even where
  the part-points formula would give something (decision 1). One
  migration; the database can go first. Review:
  `docs/review/all-that-apply.md`.

# Up to 20 choices (K1, Dec 20, 2026)

- **`more-choices`** (K1, from `rich-text-everywhere`): a question can have
  2 to 20 choices, lettered A to T everywhere (practice, tests, print,
  review), with a quiet note past 10. The Canvas import now brings over
  questions with 7 to 20 choices (+10 from your course). Existing questions
  read exactly as before. One migration; the database can go first.
  Review: `docs/review/more-choices.md`.

# Canvas pages, files and the syllabus come over (R5, Dec 20, 2026)

- **`canvas-pages`** (R5, from `syllabus`): the Canvas import now brings
  pages as draft resources in their units, the front page and the
  syllabus (into the Syllabus tab, as a draft), and the files pages use
  (uploaded from your computer during review). Pictures, PDFs and links
  between pages keep working; links back to Canvas keep only their words.
  Files no page uses stay behind unless you untick "Leave out". Assignments
  say "set up the hand-in". Your course: 172 page items, 15 files used by
  pages (10 MB), 473 unused files (128 MB). Fixed during checks: files from
  the export uploaded without a type and were refused. One migration; the
  database can go first. Review: `docs/review/canvas-pages.md`.

# Pinned resources and the Syllabus tab (R4, Dec 20, 2026)

- **`syllabus`** (R4, from `resources`): a **Syllabus** tab in each class.
  The teacher writes it in the full editor. Below the text, STEMwise fills
  in how grades work, the late policy and (optionally) the units. It stays
  a draft until "Show to students"; then students get the tab and can
  print it. A resource can be **pinned** to the top of the class page.
  One migration; the database can go first. Fixed during checks: the
  editor restarted after its first save. Review: `docs/review/syllabus.md`.

# Resources in units (R3, Dec 20, 2026)

- **`resources`** (R3, from `content-files`): **Resources**: a page the
  teacher writes in the full editor (headings make a table of contents),
  placed in a unit like any item, a draft until shown. It can be shown
  beside a practice, assessment, lab or video ("Stuck? Review: …"), found
  by search, filtered, duplicated, removed and printed. Students read it
  from the class page, Home and the item it's beside. One migration; the
  database can go first. Review: `docs/review/resources.md`.

# Files in rich text (R2, Dec 20, 2026)

- **`content-files`** (R2, from `rich-text-everywhere`): **files and
  pictures in the full editor.** Attach PDFs, Office files, audio, video
  and pictures (from the computer, by drag and drop, or pasted from the
  web, which is copied in); each shows as a card or a picture with a
  description and size. Big files upload in resumable pieces. A storage
  meter counts what a teacher has stored. One migration; the database can
  go first. Spec 41 needs a quiet rerun. Review:
  `docs/review/content-files.md`.

# Rich text everywhere (R1b, Dec 20, 2026)

- **`rich-text-everywhere`** (R1b, from `full-editor` with
  `video-number-answers` merged in): **questions in the editor.** Question
  text, explanations and choices in the question bank and test builder,
  and unit-video questions, choices and feedback, use the new editor (math,
  sub/superscript, tables, boxes…). P1's pictures are now pictures in the
  text, with the same cards. Students see it everywhere questions show:
  practice, tests (secure mode too), results, print and keys, the video
  player. Nothing stored is rewritten: older questions look the same until
  edited. Scores never read the rich text. One migration; the database can
  go first. The grader line's text (hand-in instructions, comments, grade
  notes) is R1c, after both lines are live. Review:
  `docs/review/rich-text-everywhere.md`.

# The full editor (R1, Dec 19, 2026)

- **`full-editor`** (R1, from `main`; no database changes): **the new
  editor, at three levels.** Practice and assessment instructions now have
  headings, colors, boxes, tables, math (KaTeX, chemistry too), pictures by
  address, embeds (YouTube, Drive, Docs, Slides, PhET, Desmos and more, in
  sandboxed frames), a "/" menu, and item links that open the right page
  for teacher or student. Old instructions look the same. The item-link
  picker and moving every other text box over are R1b. Review:
  `docs/review/full-editor.md`.

# Number answers and pictures in questions (Dec 19, 2026)

From `docs/number-and-picture-questions-design.md` (queue N1–N4, P1–P2).
Branches in order, each from the one before. Not deployed.

- **`number-answers`** (N1, from `main`): **number answers in the question
  bank and practice.** In the question editor, Answer type: Multiple
  choice | Number. A number question has a right answer, "how close
  counts" (exactly, ± an amount, a %, or between two numbers) with the
  real window shown ("accepts 0.2475 to 0.2525"), other right answers,
  optional sig figs and units (with other spellings), and Try it. In
  practice, students type the number (and the unit when asked), see
  "You entered: …" first, and get one hint: the number, the sig figs or
  the units. Checked in the database, never the browser. One migration;
  the database can go first. **Goes live with N2**, which brings number
  questions to quizzes and tests. Review: `docs/review/number-answers.md`.
- **`number-answers-2`** (N2, from `number-answers`): **number answers in
  quizzes and tests.** Write a number question in the test builder or draw
  one from a skill; students type the answer (and unit), saved as they
  type; graded in the database with the same check as practice. The
  attempt page, results ("Most common wrong answer" by value, for practice
  too), the review once answers are shown, print and its answer key, the
  student preview, and Duplicate all know them. Choice questions grade and
  read exactly as before. Also fixes dates nudging the Overview on phones
  in the evening. One migration; the database can go first. Review:
  `docs/review/number-answers-2.md`.
- **`canvas-number-answers`** (N3, from `number-answers-2`): **Canvas
  number questions come over.** Both the Canvas course import and the
  single-quiz import read Canvas's "Numerical" answers (exact, ± a margin,
  precision, a range) into number questions, with sig figs and units off.
  From the real course, 238 of its 284 number questions now come over. The
  other 46 have a picture or go with a passage. None was unreadable. 1,902
  questions come over in all (1,664 before). Also fixes a file chosen too
  early on the single-quiz page being lost. One migration; the database can
  go first. Review: `docs/review/canvas-number-answers.md`.
- **`question-pictures`** (P1, from `canvas-number-answers`): **pictures
  in questions.** In the question editor: Add picture (or paste or drag)
  in the question and the explanation, and a Picture button on each
  choice; Describe it ("No description yet" until then), Replace, Remove,
  Move. Pictures are shrunk in the browser and kept in a private storage
  space; each teacher has 1 GB. Students see them in practice, quizzes and
  tests, at their own shape, larger on a tap; an explanation's picture
  only after answering. Also in the bank list, the student preview, one
  student's attempt, and print (at most half the page wide). Pictures
  freeze with an issued question, and copies use the same files. One
  migration; the database can go first. Review:
  `docs/review/question-pictures.md`.
- **`canvas-question-pictures`** (P2, from `question-pictures`): **Canvas
  pictures come over.** In the Canvas course import, pictures in questions,
  answer choices and explanations come with their questions. During review
  the browser takes just those pictures out of your export (it stays on
  your computer), shrinks and uploads them: "Pictures: N of M ready".
  Import waits for them; after a reload it asks for the same file. From
  the real course, 2,115 questions come over now (1,902 before), 213 of
  them with pictures. 10 stay behind for a picture: 9 point to a website
  instead of a file, 1 has two pictures in one choice. One migration; the
  database can go first (after P1's). Review:
  `docs/review/canvas-question-pictures.md`.
- **`video-number-answers`** (N4, from `canvas-question-pictures`):
  **number answers in unit videos.** A video question can be Number, with
  the question bank's fields and "Try it". Students get the same number
  boxes, "You entered: …" and hints (number, sig figs, units); tries,
  rewatch, later-try credit and scores work as for multiple choice. Results
  show the most common wrong answer by value ("0.25 M (3)"). Number
  questions now go from the bank to a video and back. Once students have
  answered one, its right answer can't change (decision 1). Bank questions
  with pictures can't go on a video yet (pictures in videos are on the
  roadmap). One migration; the database can go first. Review:
  `docs/review/video-number-answers.md`.

# Photo hand-in, grader and calendar (Dec 20, 2026)

From `docs/hand-in-grader-calendar-design.md` (queue C1, H1, H2, G1, G2).
Not deployed.

- **`home-calendar`** (C1, from `main`): **a calendar view on student
  Home.** "My work" gets List | Calendar (List stays the default); Month
  and Week, class colors, word statuses, quizzes and tests in bold,
  no-school days shaded, class switches, arrow keys, a phone layout. One
  read-only database function (the prompt said none: students couldn't
  read the school calendar otherwise). Review: `docs/review/home-calendar.md`.

# Photo hand-in, grader and calendar (Dec 19, 2026)

From `docs/hand-in-grader-calendar-design.md` (queue C1, H1, H2, G1, G2).
Not deployed. C1 is on its own branch, `home-calendar`.

- **`grader-student-view`** (G2, from `grader`): **what the student sees.**
  Once scores are released, the student's page shows the score, the rubric
  rows, the note and the numbered comments next to their work with the
  marks drawn on it; earlier versions keep their own score and comments.
  "Download with comments" (student and teacher) makes a PDF copy with the
  marks drawn in and a comments page; "Download all (zip)" on the hand-in
  gives one such PDF per student in a period. No migration. Spec 41's
  titration speed test is to rerun on a quiet computer before deploying.
  Review: `docs/review/grader-student-view.md`.
- **School-year dashes (asked for again): nothing to build.** It was fixed
  and went live on Dec 18 (`school-year-dash`); every dash spelling is
  accepted.
- **`grader`** (G1, from `hand-in-camera`): **the grader.** From Results
  (or a Grades cell, or "Handed in late"), one screen per student: the
  PDF page by page with thumbnails; comment pins (with saved comments to
  reuse), highlight, draw, text, box, ✓ and ✕, in three colors, with
  Undo; rubric buttons and number keys, a note; J/K for the next student
  (it opens at once: the next one is loaded ahead); Hide names. Everything
  saves as you go. Scores go into Grades with the late policy (and
  waivers). "When do students see scores?" per hand-in (as soon as it's
  graded, after the last time to hand in, or when you show them). Spec 41's
  density speed test is to rerun on a quiet computer before deploying.
  One migration; the database can go first, after H2's. Review:
  `docs/review/grader.md`.
- **`hand-in-camera`** (H2, from `photo-hand-in`): **hand in from a
  computer.** "Use this computer's camera" (a live sharpness meter; takes
  the picture by itself when the page is steady) and "Use your phone" (a QR
  code or a short code; the phone needs no sign-in and sees only the first
  name and title; its photos appear on the computer). Each page says where
  it came from. One migration; the database can go first, after H1's.
  Review: `docs/review/hand-in-camera.md`.
- **`photo-hand-in`** (H1, from `main`): **photo hand-in.** A new item kind,
  Hand-in, on the Units tab: instructions, points, an optional rubric, dates
  and the late policy. Students add photos or PDFs (from the phone's camera
  or files); blurry and dark photos are flagged and must be retaken; the
  draft is saved; "Hand in N pages" makes one PDF that the student and the
  teacher both see; "Hand in again" keeps the earlier versions. Teacher
  Results and Needs attention. One migration (new tables, a private storage
  bucket); the database can go first. Review: `docs/review/photo-hand-in.md`.

# Cloud checks on GitHub (Dec 19, 2026)

Branch `github-ci` (`docs/review/github-ci.md`). Every pushed branch now
gets the full checks on GitHub in about 14 minutes, instead of the Mac
running the whole browser suite. The 3D lab specs still run on the Mac
(`npm run test:e2e -- --mac-only`): the cloud computers are too slow for
them. Local browser runs use 2 lanes at most. One fix the cloud found:
Rewatch could leave a video paused in WebKit.

# Game mode, steps 2 to 4 (Dec 18, 2026)

Built from Nic's answers in `docs/game-mode-design.md`. Branches in order,
each from the one before. GQ1, GS1 and GS2 are live (Dec 19); GS3 isn't.

- **`game-quest`** (GQ1, from `main`): **the Quest look for practice.** On
  by default for every class (Class settings › Game mode); each student can
  switch to the plain look. A start screen, a mission with its steps, Salty's
  reactions, a results screen. Answers, levels and grades don't change. One
  database change (two settings). Review: `docs/review/game-quest.md`.
- **`game-stars`** (GS1, from `game-quest`): **stars, earned with each
  answer.** Right 1, comeback +1, reaching Proficient +5, Fluent +10; a daily
  goal of 20 stars from answers. The database decides them inside the
  answer. Students see today's stars, what each answer earned and why, "How
  stars work" the first time, and this run and this week at the end. Stars
  never change a score, a level or Proficient. One new table (append-only).
  Review: `docs/review/game-stars.md`.
- **`game-stars-teacher`** (GS2, from `game-stars`): **the teacher's side
  and the period race.** Daily goal and Period race in Class settings
  (Power-ups and Choose your path shown as "Coming later"); Practice days
  (7) and Stars (7) on Students; a 4-week chart on a student's page; the
  period race (each period's share of the unit at Proficient, no names) on
  practice and the class page. Review: `docs/review/game-stars-teacher.md`.
- **`game-stars-extra-credit`** (GS3, from `game-stars-teacher`, `main`
  merged in): **extra credit for stars.** Off unless the teacher adds it in
  Class settings › Extra credit for stars, for a unit or one practice, with
  points, a star target and a gradebook category. Partial credit, stars by
  the due date only (unless ticked), hidden from students until the due
  date (unless ticked). Its own column in Grades and the export; **not in
  the average yet**, because Grades doesn't work out category grades yet
  (check this). One new table. Can go live on its own. Review:
  `docs/review/game-stars-extra-credit.md`.
- **GP1, power-ups:** waits for step 5 (Choose your path).

# New, Dec 18, 2026

- **`school-year-dash`** (live Dec 18, tests only): the old failing database
  test for a school year written with a long dash ("2026–27") passes. The
  test database now uses UTF-8 like the real ones; the app was right all
  along. All checks pass. See `docs/review/school-year-dash.md`.

- **`faster-checks`** (live Dec 18, code only, no database changes): the
  browser tests take 20 to 26 minutes instead of 49, with the same tests.
  They run in lanes on a production build, on their own local database
  that's emptied each run. Fixes text typed into a rich text box too early
  being lost. See `docs/review/faster-checks.md`, decisions 1 to 8.

- **`density-balance`** (live Dec 18, code only): the
  density balance's display faces you and shows in the Record box, Tare is
  a big labeled key, clicks anywhere on the balance count, and the pulsing
  ring is back. See `docs/review/density-balance.md`, with a hand test.

# Going live (Nic, Dec 17, 2026)

After Nic's hand tests, in this order. Each step needs "deploy".

**Status, Dec 19, 2026: steps 1 to 4 are all live.** Line 1 went live
first; `message-students` (with `hard-cards-rule`, switched off, and the
video line) and then `game-stars-teacher` (with `game-quest` and
`game-stars`) went live on Dec 19, each after a full run with 0 failed.

1. **Line 1:** `long-lists` → `canvas-course-import` → `settings-wait` →
   `carry-progress` → `lab-steps` → `plain-errors` → `salty-splash`.
   Database changes `20261231120000`, `20270101120000`, `20270102120000`.
   (`lab-steps`, `plain-errors` and `salty-splash` were moved onto
   `carry-progress` on Dec 17, so they don't need the held branches.)
2. **`hard-cards-rule`**, switched off. Database change `20270104120000`.
3. **Videos and Message N:** `message-students`, which has
   `unit-videos` → `unit-video-questions` → `unit-video-results` in it.
   Database changes `20270105120000` to `20270108120000`.
4. **Game mode, steps 2 and 3:** `game-quest` → `game-stars` →
   `game-stars-teacher` (one deploy of the last one carries all three).
   Database changes `20270109120000` to `20270111120000`. They're dated
   after the video line's, so they go after it.

5. **Extra credit for stars:** `game-stars-extra-credit`, after Nic's hand
   test. Database change `20270112120000`.

**Held:** `drop-ab-columns` (deletes two unused calendar columns; can't be
undone) and `grader-design` (a design, no code). When `drop-ab-columns` goes
live, its database change `20270103120000` gets a new date after the last
one live, because the ones above will already be live.

# Answered, Dec 17, 2026

- **Canvas import, small question banks:** not combined from the start;
  combining stays one click away on the review page, as built.
- **Salty's splash warning:** fixed (`salty-splash`).
- **Hard cards, question 6:** a right answer never costs Proficient. Built on
  `hard-cards-rule`; the rule stays off.
- **Teachers can see their students' emails:** yes. Built as Message N
  (`message-students`).

# Message N, Dec 17, 2026

- **`message-students`** (from `unit-video-results`, then `hard-cards-rule`
  merged in, not deployed):
  teachers see their students' emails on the roster (and can search by
  email). On a video's Results, **Message N students** opens a Gmail
  message with those who haven't started in Bcc, or copies their emails.
  One database change, which only reads emails. Review:
  `docs/review/message-students.md`.

# Queue, Dec 17, 2026: unit videos (V1–V3)

Nothing deployed. Branches in order, each from the one before:
`unit-videos` → `unit-video-questions` → `unit-video-results`. They go live
inside `message-students`, which has Line 1 and `hard-cards-rule` merged in. Each adds one
database migration. None changes stored scores, grades or attempts.

- **`unit-video-results`** (V3, from `unit-video-questions`):
  - A Results tab: tiles, students who haven't started near the due time,
    % right on the first try and the most common wrong answer, written
    answers, a rewatch strip, and each student's tries. You can give an
    extra try or Excuse a student.
  - Changing a right answer, points or credit after students answered
    waits as "Not applied yet: This changes N students' scores", with Undo
    or Apply.
  - A link that stops working is reported by students' players. The
    teacher can Replace or "Excuse it", and earned scores stay.
  - Offline answers retry.

  Review: `docs/review/unit-video-results.md`.

- **`unit-video-questions`** (V2, from `unit-videos`): questions pinned to
  times on a video, with multiple choice or a written answer. Students get
  tries and "Rewatch that part", and a receipt at the end. Graded on the
  server; answer keys never reach a student early. The score goes into the
  gradebook with the late policy. It never changes skill status. Review:
  `docs/review/unit-video-questions.md`.

- **`unit-videos`** (V1, from `main`): a unit can hold a Video, from a
  YouTube, Vimeo, Drive or file link. It has its own page with four tabs.
  Students get a player that saves their place. Not graded.
  Review: `docs/review/unit-videos.md`.

**Hand test for all three** (only what automated tests can't judge). Use a
real YouTube video you'd show a class, a test student, and a phone or a
narrow window.

1. Units tab → "+ Add to unit" → **Video here**. Paste the YouTube link.
   Do the title and picture fill in, and does the panel read clearly? Then
   try a video whose owner turned off embedding: is the message clear?
2. On the video's page, press play and try the keys (Space, ← →, C). Then
   set a start and stop time. Do the player and its controls look right?
3. **+ Add question at …** at a moment in the video: multiple choice, with
   feedback for a wrong answer. Add a written question too. Drag a marker
   on the timeline. Does the editor beside the player make sense?
4. Settings: read the "Counts toward the grade" sentence and the tries and
   credit choices. Are they clear to you? Assign it to one period, due
   tomorrow.
5. As the student: watch until the first question. Answer wrong, use
   "Rewatch that part", then answer right. Does it feel natural? Close the
   tab partway and come back: does it pick up at the same second? Finish,
   and read the receipt.
6. As the teacher, open **Results**. Are the tiles, the "% right on the
   first try" line, the rewatch strip and the student's tries easy to read?
   Is the "hasn't started" note useful, with **Message N students**?
7. Change the first question's right answer. Is "Not applied yet: This
   changes 1 student's score" clear? Try **Undo changes**, then **Apply**.
8. Gradebook: is the video's column and "N of M finished" where you'd look
   for it?
9. On a phone (or a narrow window): the student's player with a question
   open, and the teacher's Results tab. Do they fit?

# Dec 17, 2026

- **`salty-splash`** (from `plain-errors`, not deployed): **Salty's splash
  warning now shows** when a student drops a sample in, and stays until Next.
  No database change. Review: `docs/review/salty-splash.md`.

`game-meter`, `density-speed` and `settings-early-clicks` are **live** (Dec 17,
2026), with the database change `20261230120000`.

- **`plain-errors`** (from `lab-steps`, not deployed): **every error says what
  to do**; "Something went wrong" is gone. No database change. Review:
  `docs/review/plain-errors.md`.

- **`lab-steps`** (from `carry-progress`, not deployed): the density lab now
  uses the same guide as titration. Nothing changes on screen. No database
  change. Review: `docs/review/lab-steps.md`.

- **`carry-progress`** (from `settings-wait`, not deployed): **a student who
  changes period keeps their practice progress** in every practice both
  periods have, with the dates it was really done. One database change; it
  adds to the old one and changes no existing score. Review:
  `docs/review/carry-progress.md`.

- **`settings-wait`** (from `canvas-course-import`, not deployed): assessment
  and practice pages wait until they can save, as class settings does. No
  database change. Review: `docs/review/settings-wait.md`.

- **`canvas-course-import`** (from `long-lists`, not deployed): **bring a
  whole Canvas course over** from its export file: units, skills, multiple
  choice and true/false questions, practice and assessment drafts, and a
  report. Two database changes, which can go first; one of them keeps student
  pages fast as practices pile up. Review:
  `docs/review/canvas-course-import.md`.

- **`long-lists`** (from `main`, not deployed): **fixes blank grades in big
  classes.** Past 1,000 grades in a class, the rest show "—" today. Also,
  classes with more than about 215 skills open again. No database change.
  Review: `docs/review/long-lists.md`.

# Night of Dec 16, 2026 (all live)

- **`settings-early-clicks`** (D2, from `density-speed`): class settings no
  longer ignores a click that comes before the page is ready. Its controls
  wait, and say so. No database change. Review:
  `docs/review/settings-early-clicks.md`.

- **`density-speed`** (D1, from `game-meter`): the density lab draws about 40
  frames a second on the new Mac, up from 28. No database change. (The
  Chromebook try was dropped Dec 18, 2026: none available.) Review:
  `docs/review/density-speed.md`.

# Dec 16, 2026: game-meter

- **`game-meter`** (from `fix-new-link-test`): each practice
  card shows the skill's last 10 answers and "3 more right puts you at
  Proficient", with a short celebration when the student gets there. One
  database change, an index that makes starting practice faster; it can go
  first. Review: `docs/review/game-meter.md`.

# Fix, Dec 16, 2026: lost-clicks

- **`lost-clicks`** (from `main`, live 2026-12-16): on a slow computer, a quick
  click could miss because the page moved under it (student Home, a lab's
  page, a practice's Periods tab, Profile). Nothing moves now. No database
  change. Review: `docs/review/lost-clicks.md`.

# Queue, Dec 15, 2026: one lab experience (L1–L5)

Nothing pushed or deployed. Branches in order, each from the one before:
`lab-fast-start` → `lab-shell` → `lab-controls` → `density-shell` → `lab-tests`.

**One hand test for all five** (on `lab-tests`, which has them all; only
what tests can't judge). As a teacher:

1. Labs → Acid–base titration → Preview, Guided. Is it faster to Start
   than you remember?
2. Fill the burette, run it onto the scale, open the stopcock wide. Does
   the liquid run smoothly, and does the flask swirl on its own? Near the
   endpoint, open it a crack: is the pink drop by drop?
3. Click the burette: the reading box sits beside the meniscus. Does
   typing a reading there feel quick and clear?
4. Labs → Density of an unknown metal → Preview, Guided. **Does this feel
   like the same lab room as titration?**
5. Goggles, weigh boat, Tare, then a sample to the balance, then into
   the cylinder ("Slide it in"). Does every hand hold look natural, with
   nothing through glass?
6. Read the balance and the cylinder (one click each, eye level). Clear?
7. Pour the cylinder out, squeeze in only a little water, and read it:
   Salty says to start between 30 and 70 mL. Is that clear?
8. Make the window phone-sized in both labs: does everything still fit?

- **`lab-fast-start`** (L1, from `main`): the lab opens faster. Salty is
  built in the background while the start card is up, and the room's
  pictures are smaller and load early. Load time and the longest freeze,
  before and after, are in the review. No database change. Review:
  `docs/review/lab-fast-start.md`.
- **`lab-shell`** (L2, from L1): titration now runs on a shared lab shell
  (the stage, the camera, the room, Salty, the radio, the hands, the
  on-screen controls, saving), which the next labs reuse. Nothing changes
  on screen: titration's tests pass and its pictures match. No database
  change. Review: `docs/review/lab-shell.md`.
- **`lab-controls`** (L3, from L2): titration's controls are simpler.
  - One click does the obvious thing.
  - Readings are typed in a box beside the burette.
  - Salty is shorter.
  - The flask swirls on its own while the burette runs.
  - Bottom controls show only when they work.
  - Hand in appears when the report is complete, and asks first.
  - It works at phone width.

  **One scoring note:** the "needed another reminder to swirl" deduction
  can't happen in new attempts (decision 1). No database change. Review:
  `docs/review/lab-controls.md`.
- **`density-shell`** (L4, from `density-lab` with L3 merged in): density
  now runs on the same shell as titration.
  - The room, the 3D Salty, the radio, the Menu, look-around.
  - Fitted hands for its beaker, wash bottle, cylinder and samples.
  - Eye level in one click.
  - A teacher test panel with jump to step.
  - **Your decision:** "Fill to a readable level" replaces the eye-level
    check, for new attempts only (rubric 1.1.0).
  - Density stays Coming soon until your hand test.
  - Six things it does differently from titration are at the top of its
    review, for your OK.

  No new migration (density's own, from `density-lab`, can go first).
  Review: `docs/review/density-shell.md`.
- **`lab-tests`** (L5, from L4): new shared tests, so every future lab is
  held to the same standard.
  - One browser test runs on every lab (keyboard only).
  - Pictures of each lab's start card, bench and notebook, plus a check
    that they share titration's layout.
  - A speed check: titration 44 and density 40 frames a second here.
  - Pours no longer redraw the whole lab.
  - Fixed: pressing 4 for titration's computer typed "4" into the reading
    box (that bug is on `main` too).

  - **Before the deploy (2026-12-16):** the database now refuses density to
    students too, while it's Coming soon (it would have let one start an
    attempt by calling the server by hand).

  The one migration is density's. Review: `docs/review/lab-tests.md`.

# Queue, Dec 13, 2026

Nothing pushed or deployed. Branches in order: `date-proof-tests` →
`hand-fit` → `density-lab`; and `skill-status-speed` on its own, from
`main`.

- **`density-lab`** (from `hand-fit`, batch 5): the density lab, built and
  saving. The server chooses the metal and keeps it where no student can
  read it; the page gets only the masses and volumes; the server scores
  at hand-in, then says what the metal was. **Set to Coming soon
  (2026-12-15):** teachers can preview it; students don't see it until
  you've tried it. One migration; the database can go first. Review:
  `docs/review/density-lab.md`.
- **`skill-status-speed`** (from `main`): the skill-status view returns the
  same rows (checked row for row), about 300 times faster for one student
  or one class (2.5–8 s → under 25 ms). One migration; the database can go
  first. Review: `docs/review/skill-status-speed.md`.

- **`date-proof-tests`** (from `labs-0c`, batch A, option (a)): the
  density lab decisions; and the test school calendar has school days
  until June 30, with specs 23 and 26 falling back or skipping with a
  reason on the last days of June. Test files and docs only. Review:
  `docs/review/date-proof-tests.md`.
- **`hand-fit`** (from `date-proof-tests`, batch B): every grip and every
  hand action within half a millimeter (the NaOH bottle was 21 mm into the
  glass). New poses for the bottle, pipette and goggles; the stopcock is
  measured against its real shape; the NaOH bottle goes over in front of
  the burette. Review: `docs/review/hand-fit.md`.

# Fix, Dec 13, 2026: lab-preview-note

- **`lab-preview-note`** (from `main`): in a lab Preview, the note
  "Preview: nothing is saved." no longer covers "← Back to bench"; it
  sits beside the Menu. No migrations. Review:
  `docs/review/lab-preview-note.md`.

# Queue, Dec 12, 2026

Working through `docs/queue.md`. Nothing pushed or deployed.

- **`sheet-insert`** (from `main`, batch 1): click an atomic mass or an
  electronegativity value on a reference sheet to insert it into the
  calculator. No migrations. Review: `docs/review/sheet-insert.md`.
- **`labs-0a`** (from `sheet-insert`, batch 2): titration as a pure
  model, the shared scoring blocks, event aliases and golden runs. No
  behavior or score change, and no migrations. Review:
  `docs/review/labs-0a.md`.
- **`labs-0b`** (from `labs-0a`, batch 3): the equipment library (one
  model per tool, at rest and in hand), grips as data, shared verbs and
  controls, and a measured hand-fit test. One small visual change (the
  dropper in the indicator bottle). Six known fit gaps listed for a
  fitting pass. No migrations. Review: `docs/review/labs-0b.md`.
- **`labs-0c`** (from `labs-0b`, batch 4): shared simulations (liquid,
  mix, instrument) and notebook widgets (DataTable, AnswerBox,
  ChoiceQuestion), with titration unchanged to the last digit. New
  browser spec 34: a guided run to the end through the widgets; its
  score equals the scoring module's. No migrations. Review:
  `docs/review/labs-0c.md`.
- **Date-dependent tests:** Assessment specs 16, 17, 21 and 26 fail
  today (Sunday, Dec 13) on `main` too: a missing quiz link, and the
  school calendar not found. They need a look in their own batch.

# Report, Dec 12, 2026: builder-3 (steps 9, 8 and 10) and fixes-1

Nothing was pushed or deployed, and the hosted database was not touched.

- **`dropper-grip`** (from `main`, 2 commits): the titration dropper sits
  in the hand for the whole indicator action, with a visual check in
  every camera view. Ready for review (told earlier).
- **`fixes-1`** (from `dropper-grip`, 1 commit): `docs/roadmap.md` marks
  builder steps 1–7, the late policy and grade lock, class-wide attempts
  with Average, and the school calendar as live.
- **`builder-3`** (from `fixes-1`, 8 commits, 55392d4…b5ac790). Two new
  migrations, applied to the local database only (no reset):
  - `20261227120000` (step 9, the practice page);
  - `20261228120000` (step 10, printing).

Every migration, decision and test: `docs/review/builder-3.md`.

**Ready to deploy (Dec 12):** `main` merged in. Exactly two migrations
are new (`20261227120000`, `20261228120000`), and the database can go
first. The spot-check SQL and a hand test are at the end of
`docs/review/builder-3.md`. Checks: typecheck, lint and build pass; unit
338/338; DB 311/311; browser, full run plus reruns, all pass (spec 20's
new calculator check and spec 25 needed a wait for focus; specs 13 and 31
passed on a rerun).

Later, also done: a TI-84 style calculator after =, and "Same version
for everyone" printing one copy.

**Update after your questions:** draft questions now print (and stay
drafts); Results says which attempt counts, paper scores included; moving
Due past Grade locks gives a plain message; "It closes" also stops new
questions in a round left open; one reference sheet id check. Both
migrations changed in place (local only). Unit 337/337, DB 311/311, spec
32 passes. Details: the end of `docs/review/builder-3.md`.

## Done

- **Step 9, the practice page:** Skills · Settings · Periods & dates tabs
  in the same frame as the assessment page. Settings: instructions,
  calculator, reference sheets. Periods & dates: quick fill from the
  school calendar (Due next class, Due in 2 classes, Due on…), Grade
  locks with "keep practicing" or "it closes", and blockers before
  Assign. After assigning, Periods & progress comes first. Course
  defaults gain the practice calculator and After the grade locks.
- **Step 8, student tools:** a basic or scientific calculator and the
  reference sheets in windows students can move, resize, minimize and
  close. Under 1280 px they sit side by side with the questions; wider,
  they float. Students can switch between the two, and reset the layout.
  Used in assessments, practice and Preview as student.
- **Step 10, printing:** Print… on an assessment makes blank copies
  (the same paper, or N unique versions), answer keys (one per version
  or one), an optional summary grid, and the reference sheets. Versions
  are saved, so reprints match. A paper score can be typed in a
  student's Manage panel and counts as an attempt.

## Checks

- **Typecheck, lint, build:** pass.
- **Unit:** 333/333. **DB:** 306/306.
- **Browser:** full Chromium run 232 passed, 1 failed, 1 didn't run
  (spec 31, a test bug, fixed; specs 23 and 31 then 20/20). Full WebKit
  run 14/14 on rerun; the first try hit the known "Could not load your
  classes" timeout.

## Needs you

1. **Review `dropper-grip`, then `builder-3`** (it includes `fixes-1`).
2. **To deploy builder-3,** the two migrations go to the hosted database
   in order, after `20261226120000`. Run a `db push --dry-run` first.
3. **Choices to check** (all in `docs/review/builder-3.md`):
   - students' tool windows open below the tool buttons and can be
     dragged anywhere (step 8, decision 14);
   - a paper score is scored at the typed percent and doesn't move
     skill levels (step 10, decision 10);
   - printing is allowed on drafts, and printed questions can no longer
     be edited (step 10, decisions 5 and 6).

# Report, Dec 12, 2026: builder-2 (one-page builder steps 5, 6 and 7)

On a new branch `builder-2` from `main`, 14 commits. Nothing was pushed or
deployed, and the hosted database was not touched. Four new migrations
are applied to the local database only (no reset):

- `20261223120000` (step 5);
- `20261224120000` (step 6);
- `20261225120000` (step 7);
- `20261226120000` (after review: who has seen the right answers).

**Update after review (approved):** "Allow another attempt" now warns
when the student has already seen the right answers. It is still allowed.
Last full browser run, both browsers: 221 passed. Spec 21 failed because
the new warning opened and the test didn't accept it. It now accepts it,
and its chain (specs 15–18, 21) passed 33/33.

Every migration, decision and test: `docs/review/builder-2.md`.

## Done

- **Step 5, after assigning:**
  - Periods & results come first, with each period's stage and a
    next-step button;
  - the header's primary slot (Live now / Assign…);
  - the locked Questions card, with View questions and Duplicate to edit;
  - More ▾ › Duplicate, and Shift all dates.
- **Step 6, late and missing work:**
  - a class policy in Class settings (missing grade; late deduction per
    day or hour, with a lowest grade);
  - "Apply to N grades" with Undo. Nothing changes until you click Apply.
    Without a policy, grades work as today;
  - Waive for one student, on assessment, lab and practice results;
  - the grade lock in grades;
  - a `grade_sync_states` view, ready for Canvas;
  - practice loses points only on what was gained after Due.
- **Step 7, attempts:**
  - an Attempts card: 1, 2, 3 or Unlimited; the wait between attempts
    (none, 1 hour, until the next school day); Highest, Latest or Average;
  - the same choices as course defaults;
  - the student's result offers "Start attempt 2 of 3" or says when the
    wait ends;
  - each attempt asks for the access code again and gets its own late
    deduction;
  - answers show only after the last attempt;
  - after the lock, "Retake for practice": no code, and it never counts.
  - 8c's per-student "Allow another attempt" adds one on top.
- **Two bugs found and fixed during the checks:**
  - Autosave said "Saved" during the 800 ms before a typed change was
    sent, so a quick reload lost it. This predates builder-2. It now says
    "Saving…" until the change is sent.
  - After Shift all dates (step 5), the period rows still showed the old
    dates.

## Checks

- **Typecheck, lint, build:** pass.
- **Unit:** 302/302.
- **DB:** 297/297.
- **Browser, both browsers:**
  - First full run: 202 passed, 3 failed. Those were spec 21 (needed the
    new "Start attempt" step), spec 26 (the autosave bug) and spec 27 (a
    timing assumption, plus hidden-page matches).
  - Second full run, after those fixes: 212 passed, 2 failed, 8 didn't
    run. The failures were spec 12 (lab results, the known flake; it
    passed 15/15 when run alone) and spec 27 (the Shift all dates bug,
    now fixed).
  - After that last fix, specs 23, 26 and 27 together pass 32/32
    (Chromium). The suite hasn't had a third full run.

## Failed

Nothing open.

## Needs you

1. **Answers and 8c's extra attempt.** The design says answers wait for a
   student's last attempt. I hold them back only until the class's last
   attempt. An extra attempt you give one student doesn't hide answers
   they've already seen, which keeps 8c's tested behavior. This is step 7
   decision 2; say if you want it the other way.
2. **After submitting, students see their result first,** then "Start
   attempt 2". This now applies to 8c's extra attempt too: before, the
   start page opened straight away.
3. **Attempts are set as a radio group** (1, 2, 3, Unlimited), not the
   switch the design sketches.
4. **The autosave fix is app-wide.** Every autosaving field now shows
   "Saving…" while a typed change waits to be sent.
5. **To deploy,** the four migrations above go to the hosted database in
   order. Run a `db push --dry-run` first.
6. **Hand-test suggestions:**
   - set a late policy on a real class and look at the Apply count before
     clicking;
   - try "Until the next school day" across a weekend with your calendar
     linked.
7. **The local database has grown** (about 1,200 courses). Under heavy
   machine load, a few views hit the statement timeout ("Could not load
   your classes"), which made some browser runs fail at sign-in. Reruns
   passed. Spec 26's quick-fill test also needs spec 23 to run first (it
   uses that spec's calendar); it does in the full suite.

# Report, Dec 11, 2026 (later): wrong codes refused, not delayed; deploy steps

On `builder`, one more commit. Nothing was pushed or deployed, and the hosted database was not touched.

- **No more 2-second sleep.** With the lock setting off, a try less than 2 seconds after the student's last wrong code gets "Wait a moment and try again." The code isn't checked and the try isn't logged. No function calls `pg_sleep`. The app keeps what the student typed on that refusal.
- **The test timeouts** are `SET` on each test connection only. They don't touch the hosted database, the app or the migrations. The test helper now refuses any database not on this machine.
- **Checks:** typecheck, lint, build pass; unit 288/288; DB 278/278. Full browser suite: 203 passed, 1 failed (spec 12, lab results, Chromium); the tests after it in that file didn't run. The spec passed 15/15 on a rerun.
- **Deploy steps:** `docs/review/deploy-builder.md`.

# Report, Dec 11, 2026: builder pre-deploy checks

On `builder`, one commit after df0172d. Nothing was pushed or deployed, and the hosted database was not touched. `20261222120000` was edited in place and the changed function applied locally.

- **The 2-second wait held other students' locks.** It ran after closing the period's expired attempts, which locks and grades other students' rows. It now runs first, holding only the student's own lock, before anything is written. A new DB test proves it: during A's wait, B starts with the right code, and D saves, each in under a second. The test fails on the old function.
- **"Log, commit, then wait" isn't possible** inside one database call. A wait in the app could be skipped by calling the database directly. So the wait stays in the database, now before any lock.
- **Risk:** each waiting call holds a database connection for 2 seconds; many at once could briefly use up the pool. Recommended later: refuse a wrong try made under 2 seconds after the last one, instead of waiting. Not built.
- **The hung run:** cause unknown. A held lock can't explain it, since every test connection times out a lock wait in 20 s. The likely kinds are a test promise that never settles or a connection never closed. Guards added: a 3-minute limit per test, 30 s for a transaction left open, and 90 s per query.
- **Per-period lock control:** not added (your answer).
- **Checks:** DB 278/278; browser specs 15, 23, 26 (Chromium) 37/37.

Details: `docs/review/builder.md`, section "Pre-deploy checks".

# Report, Dec 11, 2026: builder hand-test rounds 1 and 2

On `builder`, 6 commits (94e08a5 to df0172d). Nothing was pushed or deployed, and the hosted database was not touched. Changes to `20261222120000` were made in place and applied locally as deltas, without a reset.

- **Round 1**
  - Editor keyboard shortcuts, named in each button's tooltip.
  - "Untitled assessment" and "Only on this assessment" (existing hidden skills renamed).
  - Other teacher labels say "assessment".
  - The roadmap lists Average for step 7.
  - Full browser suite after the Close now fix: 206/206.
- **Round 2**
  - The access code box empties and refocuses after a wrong code.
  - Codes keep the teacher's case and need an exact match.
  - "Lock after N wrong codes" replaces the 10-minute limit. It is off by default; when on, the student waits for "Let them try again" in the live view or on Results. When off, each wrong code takes 2 seconds.
  - Safari's underline carryover is fixed.
  - The sanitizer now keeps a space between two inline pieces.
- **Checks:** typecheck, lint and build pass; unit 288/288; DB 277/277; browser (both browsers) 211/211.
- **One DB run hung once.** I stopped it and don't know why; the next full run passed.
- **Your decision:** a period has no control of its own for the lock setting yet. It follows the item unless you decline the copy to periods. Say if you want one.

Details: `docs/review/builder.md`, sections "Hand-test changes" and "Second hand-test round".

# Report, Dec 10, 2026 (late night): builder review changes

Nothing was pushed or deployed. The hosted database was not touched. The local database was not reset; the changed parts of `20261222120000` were applied to it as a delta.

## Done (branch `builder`, 4 commits: 54d13ab, 38950e8, 23f024f, 7bd291b)

1. **Access code guesses.**
   - At most 5 wrong codes per student per period in 10 minutes. After that, even the right code gets "Too many tries. Ask your teacher." until 10 minutes pass.
   - Each wrong try is logged without the code, and the live view's log says "*Name* entered a wrong access code".
   - An empty box doesn't count. Resuming an attempt in progress needs no code.
2. **"Assessment" in teacher-facing database messages.** 13 older functions were re-created with only their messages changed, plus the step 3–4 RPCs. Messages students see were left as they were.
3. **Pacifica browser tests always run.**
   - A frozen browser clock alone can't work: the server, the courses' school year and the database all use real time.
   - Instead, the test moves the calendar file by whole weeks so its Jan 11–15 week is always just ahead. Until Jan 9, 2027 the move is 0, so it uses the real dates.
   - The tests skip only in about the last week of June.
4. **Due is optional for assessments.** With no Due and no lock, an assessment stays open until Close now, and nobody is Missing until then. A grade lock still needs a Due. Graded practice is unchanged.
5. **Rich text was already cleaned when shown**, on the student page and Preview, and in the editor. A new browser test stores a script, onerror= and a javascript: link directly in the table and checks that all three pages show them safely.

## Checks

- Typecheck, lint, build: pass.
- Unit: 286/286.
- DB: 275/275.
- Browser, full run in both browsers: 202 passed, 1 failed.
  - The failure was a real bug: after Close now, a row with no Due kept an empty Due box until a reload.
  - It's fixed, and specs 15–26 then passed 80/80.

## Your decision

- **Other "test" wording.** Some teacher UI labels outside the database still say "test", such as "Only on this test" and "None on this test". I left them because you asked about database messages. Say if you want them changed.

Details: `docs/review/builder.md` on `builder`, section "Review changes".

# Report, Dec 10, 2026 (night): the one-page builder, steps 3 and 4

Nothing was pushed or deployed. The hosted database was not touched. The local database was not reset, stopped or started; one migration was applied to it.

## Done

- **Task 1: merge.** `main` is merged into `builder` (73d52e3).
  - Main's school calendar files were kept: the weekday-times model and calendar links.
  - The only conflict was `supabase/tests/catalog.test.mjs`.
  - The gradebook migration (20261221120000) still applies after main's migrations.
- **Task 2: steps 3 and 4,** on `builder` in 4 commits (e6402fd, 8d6a28d, 148a802, a7488ed).
  - **The assessment page:** Questions · Settings · Periods & dates.
    - "+ Add to unit" makes a draft and opens it. There's no New page, no Publish step and no Quiz/Test switch; teacher screens say "Assessment".
    - The new settings: rich-text instructions, an access code, one question at a time (with go back), the calculator (stored only), and scores right after submitting by default.
    - Item settings are offered to periods that haven't opened.
  - **Periods & dates:**
    - quick fill from the school calendar (In class next meeting, In class on… with the month calendar, Take-home due next class);
    - per-period rows, +1 day and per-period Settings;
    - the blockers, and Assign to N periods;
    - the date-and-time fallback without a calendar.

    It replaces TestAssignForm / TestPeriodEditForm.
  - **The student side:** the access code, the instructions, and one question at a time.
  - **Tested with your school's calendar** (`pacifica-christian.ics`): Day A/B, Day B with its own Thursday times, a Wednesday A day going to the next class, and +1 day.
- **Task 3: notes.** The migration's path and every decision are in `builder.md` (branch `builder`).

| Check (at a7488ed) | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 286/286 |
| DB | 272/272 |
| Browser (Chromium + WebKit) | 201 passed |

The branch is in the worktree `/private/tmp/claude-502/s/673731204950/scratchpad/wt-b`. Your main folder is still on `main`, and your dev server on port 3000 was left alone.

## Failed along the way

- **Build (fixed).** The old New test page's redirect read `params` outside `<Suspense>`.
- **Stale values between tabs (fixed).** Periods & dates kept the page-load time limit and settings after Settings changed them. The short-class warning was wrong as a result.
- **Phone width (fixed).** A hidden table label escaped its scroll box and made the page 500 px too wide.
- **Spec 18 is flaky under heavy load (fixed Dec 21, `live-return`).** Twice, Lena's full screen dropped before her row said "Working", and spec 21 failed after it. Both times specs 15–21 passed on rerun, and the final full run passed.

## Needs you

1. **Review the migration** `supabase/migrations/20261222120000_mastery_lab_assessment_page.sql`.
   - It's additive: the old RPCs still work.
   - It goes on hosted after step 2's `20261221120000`. Neither is on hosted yet.
   - The local database already has it.
2. **No limit on wrong access-code guesses.** Say if you want one now rather than with step 7.
3. **Wording from the database.** After a period opens, moving Due earlier says "The test has opened…". It's a database message, so it says "test" on a teacher screen. It's a small fix if you want "assessment".
4. **The Pacifica browser tests skip themselves after Jan 11, 2027.** The fixture is that year's real calendar, so it will need refreshing for 2027-28.
5. **Decisions to check** (all in `builder.md`):
   - untouched "Untitled quiz" drafts older than a day are cleaned up;
   - new assignments always need a Due ("open until you close it" can't be made anymore);
   - an assigned assessment opens on Periods & dates;
   - leaving the page while a change is saving now asks first, on Class settings too.

---

# Report, Dec 10, 2026 (afternoon)

Nothing was pushed or deployed. The hosted database was not changed. A read-only dry run was tried, but it didn't get through (see Needs you, item 1). The local database was not reset, stopped or started. Migrations were only applied to it.

## Done

- **Task 1: deploy prep.**
  - I merged `main` into `phase-8c` (3d9cda3), then `phase-8c` into `student-home` (387bad9). There were no conflicts.
  - The deploy steps are in `deploy-8c-student-home.md`.
- **Task 2: school calendar.** Branch `school-calendar`, from `student-home`, in 4 commits (5da9c3f, 6a05309, 95c72e4, fcc8c45).
  - It covers Part C (C1 and C2) plus the "This moves N due times" preview and Needs attention.
  - It has one additive migration, `20261220120000`, applied locally.
  - The migration path and all 23 decisions are in `school-calendar.md`.
  - Its branch is checked out in a worktree at `/private/tmp/claude-502/s/673731204950/scratchpad/wt-sc`. Your main folder is still on `student-home`.
- **Task 3: every check passes on all three branches.**

| Check | phase-8c | student-home | school-calendar |
|---|---|---|---|
| Typecheck, lint, build | pass | pass | pass |
| Unit | 240/240 | 250/250 | 258/258 |
| DB | 228/228 | 237/237 | 247/247 |
| Browser (Chromium + WebKit) | 168 passed | 175 passed | 180 passed |

## Failed along the way (all fixed)

- **Spec 23 (school calendar).** In a full run, "Link all as guessed" was clicked before the page had reloaded with Day B's periods. The test now waits for them.
- **Spec 22.** The Home tour's popup could sit off-screen next to a tall Homework section. It now stays on screen.
- **phase-8c's typecheck** failed on stale generated types in `.next-e2e/dev/types`. Deleting that folder fixed it; it wasn't a code problem.

## Needs you

1. **The deploy dry run needs your login.** `npx supabase db push --remote --dry-run` hung after printing the target. The CLI wants `supabase login` or the database password. Run it yourself before deploying; see `deploy-8c-student-home.md`.
2. **Review the migrations.**
   - `student-home`: `my_new_results` is new since you approved it.
   - `school-calendar`: the whole migration.
3. **School calendar on hosted needs secrets** (steps in `school-calendar.md`):
   - `CALENDAR_SYNC_KEY` in Vercel, with its hash in hosted `private.calendar_sync_keys`;
   - `CRON_SECRET` must be set, or the daily sync refuses.
4. **Graded practice can't move earlier** when the calendar changes (Q4). The current deadline rule only lets it move later. Changing that isn't additive, so it's left for Part E. Those rows show as "stays" in the preview.
5. **Not built, by choice:**
   - the pop-up on the teacher's next visit (Needs attention and the page do that job for now);
   - Home's "(Period 3)" / "start of class" wording, which waits for Part D.

   Say if you want either sooner.
6. **The local database now has the school-calendar migration.** The other two branches run fine with it (it's additive), but switching branches doesn't remove it.

**Student Home is ready for you to look at locally.** The main folder is on `student-home`, and your dev server on port 3000 was left alone.

---

# Overnight report (Dec 10, 2026)

Nothing was pushed or deployed, and the hosted database wasn't touched. The local database was never reset, stopped or started; migrations were only applied to it. This file isn't committed, so it shows on any branch.

## Done

- **Task 1, on `phase-8c`.** Optional close time with "Close now", and the alert summary counting different students.
  - Commits: 1543e30, 7ad6f48, 52e94cc, b7e513e.
  - The exact 8c migration diff (against e0c1144) and the SQL applied locally are in `8c-migration-changes.md`.
- **Task 2, on `student-home`.** The student Home from due-days-design §5: the tests card, homework by day, Hide, the calendar feed and class colors.
  - The branch is 6 commits on top of `phase-8c`.
  - The migration is `supabase/migrations/20261219120000_mastery_lab_student_home.sql`, applied locally.
  - Every decision I made is in `student-home.md`.
- **Task 3: every check passes on both branches.**

| Check | phase-8c | student-home |
|---|---|---|
| Typecheck, lint, build | pass | pass |
| Unit | 240/240 | 249/249 |
| DB | 228/228 | 236/236 |
| Browser (Chromium + WebKit) | 168 passed | 173 passed |

## What failed along the way (all fixed)

- **Spec 18, alert summary (my 1543e30).** The test used Riley, but spec 08 removes Riley before the quiz is assigned. It passed alone and failed in a full run. It now uses two Period 2 classmates (52e94cc).
- **Spec 21, Close now (from Task 1).** The test had never run in a full suite, because an earlier failure in the same file skipped it. When it ran, it couldn't find the form, which sits inside the closed "Assign to more periods". Fixed in b7e513e.
- **Slow-machine timeouts.** Docker was using a lot of CPU for a few hours. Several runs failed with timeouts: a click waiting 15 minutes, a server action still "Saving…". These passed on re-run once the load dropped. The final runs above were clean.
- **`closeTour` in the browser tests.** It could stop while the Home tour waited for the homework list to appear. It now waits until the tour stays closed.

## Needs you

1. **Review the 8c migration changes** (`8c-migration-changes.md`) and the new student-home migration. Neither is on hosted.
2. **Class colors are per teacher.** A student with classes from two teachers can see the same color twice (Algebra and Chemistry are both blue in the seed). Options:
   - keep it, since the name is always next to the dot;
   - let students pick their own colors;
   - pick colors per student. Your call.
3. **Submitted and closed tests are no longer on Home.** The design keeps quizzes and tests out of the homework lists. Results stay on the class page. Say if you want a "Recent results" line on Home.
4. **The local database now has the student-home migration.** phase-8c runs fine with it (the new column fills itself in), but switching back to phase-8c doesn't remove it.
5. **To deploy, merge first.** `main` has a local commit, d6a9e0b (the due-days doc), that the branches don't have. So deploying either branch needs a merge with main first. Nothing is pushed.
