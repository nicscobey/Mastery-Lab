# Lessons: the first two (Dec 26, 2026)

**Live since Dec 26, 2026** (`a4140368`), for Nic to try with made-up classes only.
Settle the list below ("To settle before students use them") before real students get one.

Branch `claude/lessons`, with `main` (`d84ecd5e`, the eight new
labs) and two small fixes merged in, neither with a migration:
`docs/review/canceled-changes.md` and `docs/review/admin-search-click.md`.

A new kind of assignment that teaches, practices and then checks. The first two
are **Introduction to Stoichiometry** and **Balancing equations**. How it's built:
`docs/lessons-design.md`.

- **Teachers** add one with "+ New", then Lesson, or "Lesson here" in a unit.
  They can play it first, choose how it's graded, and see results: who
  finished, which skills were hardest and the usual mistake, every student's
  explanation, and one student's tries.
- **Students** get a start page, the lesson, and a score page. They can stop any
  time and pick up on another device. They can redo it with new questions, or
  practice only what they missed.
- **Materials, Find, Grades, Home and observers** all say "Lesson".

## Migration: database first

`20271210120000_mastery_lab_lessons.sql`. The app that's live before works with it.
It adds one table (`lesson_answers`) and lets the two lessons be started. It
changes no stored score and deletes nothing.

Spot check (true, true, 0):

```sql
select private.lab_is_available('lesson-mole-ratios');
select private.lab_is_available('titration');
select count(*) from public.lesson_answers;
```

Two things to watch when branches join:
- It replaces `private.lab_is_available`, `private.lab_attempt_payload` and
  `public.start_lab_attempt`. A later branch that changes one starts from here.
- The schools branch's migrations are dated earlier (December 1 to 3, 2027). If
  lessons go first, those need "include all" when they're applied.

## Decisions to look at

1. **Finishing gives full points** unless the teacher picks Score. This is Nic's.
2. **With Score, only the six end questions count**, and the best try by the due
   date is the grade. Practice, hints, time and the explanation never count.
3. **Grades shows both**: the points, and "Got 4 of 6" under them.
4. **A lesson counts as finished at the sixth answer.** A student who skips the
   explanation still gets credit, and the teacher sees it's missing.
5. **Skill levels don't change** from a lesson.
6. **Canvas import's "Video lesson" now says "Video"**, so "Lesson" means one thing.

## To settle before students use them

- **Balancing has two shortcuts:** treating water as H and OH, and counting the
  oxygen a fuel already has. Do they match what's taught in class?
- **Does balancing's order match?** Start with an element that's in the fewest
  substances, and leave hydrogen and oxygen for last.
- **The voice** hasn't been listened to by a person.

## Not in this version

Changing a student's score from their lesson page (Grades does it), a note to
students, printing, a question on Home a few days later, and searching in the
lesson list.

## Checks

- **Typecheck, lint, build:** clean.
- **Unit tests:** pass, except one in `safe-fetch.test.ts`, which this branch
  doesn't touch and which can't finish on the cloud computer used here.
- **Database tests:** all 999 pass, with `main` merged in.
- **Browser tests in Chromium,** everything the cloud can run, before merging
  `main`: 712 passed, 1 failed. The one was a lessons test pressing a button
  once when a student would press twice; fixed. After merging (a density scoring
  change and notes), the lessons tests and the files nearest to them: 116 passed.
- **After merging the canceled changes fix:** the files that use the Save changes
  bar, 176 passed, 1 failed. The failure was a real lessons bug: a routine save
  arriving just as the sixth answer handed the lesson in showed "This lesson has
  ended" in place of the explanation (the answers were kept). Fixed, with a test
  that fails on the old code; all the lessons tests pass.
- **Both lessons played from start to end** signed in, right and wrong answers,
  on a computer and at a phone's width, with leaving, reloading, a second tab,
  redo and practice.
- **On the Mac** (`f1b5e4c2`): Mac-only 100 passed, 0 failed; the lessons tests in
  Chromium and WebKit, 14 of 14; `81-save-changes` in WebKit, 14 of 14.
- **GitHub's first run** (`f1b5e4c2`) had two failures: a lessons test typed an
  answer that's right for a few versions of the questions (fixed, a test-only
  change), and `91-semesters` in WebKit, the Admin, Classes bug fixed since.

- **At release** (`a4140368`): GitHub run 51962840705 green, 978 browser tests
  passed, 0 failed. Mac-only 100 passed, 0 failed; titration drew 36 frames a
  second on Low (the limit is 30), with one 879 ms freeze after Start.
- **On the live database:** the migration was the only one waiting. Stored
  scores, grades and lab attempts were the same before and after. Its functions,
  rules and permissions match the tested database.

**Not checked:** the lessons signed in on the live site (the hand test below), a real phone, Safari itself (only its engine), a Chromebook, the voice by ear, real students.

## Hand test

About 25 minutes, with a made-up class. Use one window as the teacher and a
private window as a student.

1. **Add one.** In Units, open "+ Add to unit" and pick "Lesson here". Press
   "Play it" on Introduction to Stoichiometry and look at the first few steps. Nothing is saved.
2. Go back, tick "Assign now", pick a period and a due date, and add it.
   "Completion" should already be chosen.
3. **As the student,** open Introduction to Stoichiometry from Home and press Start. Do the first
   two parts, with the sound on.
4. Close the window halfway through. Open it again: the button says "Pick up
   where you left off", it welcomes you back, and it goes on from the same step.
5. Finish it, and miss at least one of the six on purpose. The score page says
   "Finished! 10 of 10 points" and lists what you missed.
6. Press the practice button for the skill you missed, then "Try six new
   questions". They should be different questions.
7. **As the teacher,** open the lesson and its Results tab. Check the hardest
   skill, the explanation, and the student's page.
8. Open Grades. The cell shows full points with "Got _ of 6" under it.
9. **Add Balancing equations, graded by score.** As the student, do the whole
   lesson. Is each step in the order you teach it?
10. In Find, type "lesson". Both come up.
