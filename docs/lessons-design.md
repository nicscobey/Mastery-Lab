# Lessons: how they're built

A lesson teaches one topic, practices it, and then asks six questions with no
hints. The first two are **Mole ratios** and **Balancing equations**. What
changed, the decisions and the hand test are in `docs/review/lessons.md`.

## A lesson is kept as a lab

In the database a lesson is an `activities` row of kind `lab` whose `lab_id`
starts with `lesson-`. On screen it is always "Lesson".

- Due dates, extensions, excused and late work, grades, missing work, the
  calendar, copying a class, semesters, observers, co-teachers and the Test
  student all work for labs already. They work for lessons with no change.
- The app never reads a lab's name from the database. `getLab(lab_id)`
  (`lib/labs/registry.ts`) finds lessons too.
- `lib/lessons/kind.ts` answers "is this a lesson?" and "what do we call it?"
  (`isLesson`, `labWord`, `shownKind`, `lessonMark`). **Any new screen that
  prints a kind goes through it.**

## Where things are

| What | Where |
| --- | --- |
| Every lesson: name, minutes, goals, parts, skills, words, common mistakes | `lib/lessons/catalog.ts` |
| The six questions: versions, and how each is marked | `lib/lessons/<lesson>/questions.ts`, `lib/lessons/final.ts` |
| Answers, scores and saved place (server) | `lib/lesson-actions.ts`, `lib/lessons/attempt.ts` |
| What the student plays | `lib/lessons/play/` |
| The box it plays in | `app/ui/lessons/lesson-player.tsx` |
| Student's start and score pages | `app/ui/lessons/lesson-start.tsx`, `lesson-score.tsx` |
| Teacher's page and results | `app/ui/lessons/lesson-info.tsx`, `class-lesson-results.tsx`, `lib/lessons/report.ts` |
| Voice | `public/lessons/`, one MP3 for each line, loaded when it's needed |

`lib/lessons/play/steps/` is the shared engine for lessons made of steps
(balancing now, most of the others later). `play/shell.js` is the frame every
lesson uses: the parts along the top, the voice, saving. They're plain modules
drawn in a shadow root, so a lesson's styles and the site's never mix. They
load only when a lesson opens.

## The six questions

- The **server** picks the versions, checks each answer, and works out the
  score. The browser never gets an answer before the student has given theirs.
- Which versions a student gets depends on how many times they've done the
  lesson, so a redo asks new ones. **Write at least four versions of each.**
- `answer_lesson_question` keeps the first answer to each question. Asked again
  (a lost reply, a second tab) it gives back the one it has.
- The sixth answer hands the lesson in. The explanation comes after, so a
  student who skips it has still finished.
- The score is signed the way lab scores are (`lib/labs/signing.ts`).

## A student's way through

- The place is saved to the account by the step's name, not its number, so
  editing a lesson doesn't move anyone.
- A student can go back to any part they've reached, but not during the six.
- A reload while explaining comes back to the explanation (`?attempt=`).
- "Try six new questions" (`?new=1`) starts a new attempt at the six.
  `&from=start` does the whole lesson again. The first attempt never changes.
- Practice from the score page isn't scored: `?attempt=&practice=<skill>`. Any `?attempt=` must be
  the student's own at that lesson, or it goes to the lesson's page.
- Time is the gaps between saves, leaving out any over five minutes.

## Grades

The same three choices as a lab, but **Completion** comes first and is already
picked: finish and get full points, whatever the score. With **Score**, the
best try by the due date counts. Only the six questions are ever scored.

## Adding a lesson

1. An entry in `catalog.ts`, and its id in `private.lab_is_available` (a
   migration).
2. Its questions, four or more versions each, and its parts under `play/`.
3. Its voice lines in `public/lessons/<lesson>/`.
4. Its id in the tests: `lib/lessons/test/questions.test.ts` marks every
   version of every question; `voice.test.ts` checks each line has a sound.
5. If it's a new branch, dates after the migrations that are waiting.
