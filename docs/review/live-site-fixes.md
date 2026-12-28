# Four bugs found on the live site (Dec 26, 2026)

**Live since Dec 26, 2026** (`df565964`).

Branch `claude/live-site-fixes`, from main `6a9d13c4`. No migration, nothing about
scores. Code only, so it can go live by itself.

## What was wrong, and what it does now

1. **Saved words were lost after a preview.** Next.js keeps a page you leave and shows
   it again when you come back, but the editor on it is made anew. It started from the
   text the page first opened with, and typing there saved that old text over the newer.
   - `FullEditor` now starts from what was last in it (`app/ui/editor/full-editor.tsx`).
     Every editor on the site is this one: resources, the syllabus, instructions, unit
     text, passages, questions, notes and rubrics' text.
   - Leaving in the moment before an automatic save now saves it, instead of dropping it
     (`useAutosave`, `app/ui/save-status.tsx`). A tick in "Show it with" was lost this way.
2. **"Close now" said nobody could start after it, but a student with a later date of
   their own could.** That date is meant to win (`docs/redesign-phase-8-plan.md`, D), so
   the rule is unchanged. The pop-up now names each of those students and until when,
   and says to remove their different dates to close it for them too. Students taking it
   on their own date are no longer counted among those whose answers go in now. The live
   view asks the same way (`app/ui/close-now.tsx`).
3. **In student view, the pink bar covered a lesson's sound and replay buttons.** The
   lesson now ends above the bar.
4. **"The assessment student can look, but not join a team."** Now "The Test student".

## Decisions

- Keeping the later date was the project coordinator's pick, not the teacher's answer.
  Closing it for everyone would need a migration.
- The pop-up lists up to seven students, then "and 3 more".
- If their dates can't be read, the pop-up still asks, and says "unless you gave them a
  later date of their own".

## Checks

Run in the cloud, in Chromium:

- Types and lint clean. Unit tests: 1,345 pass. One needs the internet, which the cloud
  doesn't have (`safe-fetch`, known).
- Browser tests on the pages these touch: 91 of 91, and lessons (13) and work for some
  students (15) on their own.
- **On the old code the new tests fail**, so they catch the bugs: the resource, the
  instructions, the tick and the passage in `85-kept-pages`, the bar over a lesson's
  buttons in `99-lessons`. Two pass there too: the syllabus, and typing just before
  leaving. They stay as guards.
- "Close now" was tried on a throwaway database first: the student with a later date
  could still start, and a classmate couldn't.

**At release** (`df565964`, both branches together): GitHub run 52040622137 green, 996
browser tests passed, 0 failed (Safari's engine and the database suite too). Mac-only: 143
passed, 0 failed.

## Hand test

1. Open a draft resource, write a line, press **Preview as student**, then **Back to
   editing**. Your line is there. Write another, reload: both are there.
2. On an open quiz, give one student a later date, then press **Close now**. The pop-up
   names them. Is it clear?
3. In a class with a lesson, press **See as a student** and start the lesson. The sound
   and replay buttons sit above the pink bar.
