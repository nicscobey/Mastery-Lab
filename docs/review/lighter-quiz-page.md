# A quiz's page without every question of the class (Dec 26, 2026)

**Live since Dec 27, 2026** (`66317962`).

Branch `claude/lighter-quiz-page`, on `claude/live-site-release-3` at `dbd6f16f`.
No migration. No scoring, grade or permission change.

An assessment's page brought every question of the class with it, in case the
teacher opened "Pick from a skill" or "Random from a skill": about 1 MB in a class
with 1,000 questions. Now a skill's questions are read when the teacher chooses
that skill. Both lists look and work the same, after a short "Loading…".

## What still comes with the page

- The questions on the assessment, and the ones written only for it.
- For each random block: which questions it can draw from, not their words.
- What changes kept from a closed browser name.

The page also keeps the words of every question it has shown, so an Undo or a
change that waits for Save changes never says "A question".

If the questions can't be read, the list says so, with **Try again**. They're read
again each time a skill is chosen, since another tab can add or archive some.
Signed out in another tab, choosing a skill says that instead.

## Numbers

On a private copy, before (`dbd6f16f`) and now:

| | Before | Now |
| --- | --- | --- |
| Page sent, class with 1,000 questions | 1,051 KB | 192 KB |
| Whole page read, same class | 180 to 290 ms | 103 to 142 ms |
| Database requests, small class | 61 | 59 |
| Database requests, class with 1,000 questions | 50 | 46 |

Choosing a skill is one more call, for that skill only. It's a read of its own
(`/api/skill-questions`), not a server action: those wait in line, so a slow list would
hold up saving.

## A small older bug, fixed here

After an admin's "Sign out everywhere", the person's next page should say that they've
been signed out. If their old page asked for news at the same moment, that request
ended the sign-in first, and Sign in opened without saying why. The news request no
longer follows that redirect (`app/ui/news/use-news.ts`).

## Checks

- Both versions over the same private database: 138 pages, and "Pick from a skill"
  and "Random from a skill" for up to 13 skills in four classes, all the same. The
  made-up questions had passages, practice results, and ones held for another test.
- New: `e2e/85-pick-questions.spec.ts`. A picked question and a random block wait
  for Save changes, survive a closed browser and are saved; a connection that drops as a
  skill is chosen; saving while a list is slow; and signed out in another tab.
- Every Chromium browser test: 762 passed, one failed (the bug above). Its test now
  makes that moment happen every time; it fails without the fix and passes with it.
  Only its file and the news ones ran again after the fix.
- After the list became its own read, with release 3 (now live) merged in: the 61 tests
  about quiz editing passed.
- Unit tests: 1,386 passed. One can't finish in the cloud ("too big, not found, and
  no answer"), as before.

## Hand test

1. A draft quiz: "+ Add question", "Pick from a skill", choose a skill. Its questions
   show within a second. Add two.
2. "Random from a skill": choose a skill, ask for more than it has. It says how many
   there are.
