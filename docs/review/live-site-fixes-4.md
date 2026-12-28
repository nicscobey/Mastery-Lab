# Two tabs on one open quiz, and a small label (Dec 26, 2026)

**Live since Dec 27, 2026** (`66317962`). Branch `claude/live-site-fixes-4`, on main (15eeea66) with
`claude/lighter-quiz-page` merged in, so both are tested together. No migration, no
scoring change.

## What was wrong, and what it does now

1. **An open quiz in two tabs, or with two teachers, lost the first one's questions.**
   The second to press Save changes is told that the quiz was changed somewhere else and
   that "Everything else stays". It didn't: the second tab's whole list of questions
   replaced the first tab's. Now the questions and random blocks added in the other
   window stay, what was taken off there stays off, and the page shows both once it has
   saved. The live site has had this since Save changes began.
2. **The same loss in two more lists:** a practice's skills, and what a resource is shown
   with. In drafts too, where they save by themselves and nothing asks first. Fixed the
   same way. Attempts and the wait between them are now two separate things as well.
3. **A practice score in a student's Work list says "now"** ("80% now"). It's the score at
   this moment. Grades keeps the best one by the due date, so the two can differ.

If both changed the same thing (the same question's points), the second one's replaces it,
as the pop-up says. If only one of them moved questions, that order is kept.

## Good to know

Changes that were waiting in a closed browser from before this is live are still saved the
old way: the whole list. It's only for that one save.

How it works: a waiting change to a list also carries the list it was made on
(`was`, `lib/open-work.ts`). `saveOpenWork` reads the work's version, then its lists, puts
the two together (`lib/keep-newer.ts`), and saves only if the work is still that version;
otherwise it reads again. So a save that lands in between is never lost.

## Checked

- `e2e/85-open-lists.both.spec.ts`: a quiz, a practice and a resource, each in two tabs,
  with a reload while changes wait. All three fail without the fixes. In Chromium and
  in Safari's engine.
- `lib/test/keep-newer.test.ts`: adding, taking off and moving in either window.

## Hand test

1. Open a quiz that's open to students in two tabs, both on Questions.
2. In the first tab add a question and press Save changes.
3. In the second tab, without reloading, add a different question and press Save changes,
   then "Save my 1 change". Both questions are in the list.
4. Open a student's page: each started practice under Work says "now" after its score.
