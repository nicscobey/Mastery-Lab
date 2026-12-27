# Lighter pages, third batch (Dec 26, 2026)

**Live since Dec 26, 2026** (`36a1a272`).

Branch `claude/lighter-pages-3`, on `main` at `d5c979df`. No migration. No
scoring, grade or permission change: every page shows what it showed before.

## What changed

- **The text editor's code comes when a page shows an editor**, not with every
  page that might. It and the math it draws are about 250 KB. If the connection
  drops just then, it tries again for about 10 seconds; after that a note takes the
  editor's place and the rest of the page stays (`app/ui/editor/full-editor-later.tsx`).
- **One student's page** reads that student's work. Of the others it reads only what
  puts Previous and Next in order: their names, and who needs attention.
- **An assessment's page** reads the assessment, its questions, periods, access code
  and print sets in one request, not ten, and starts it with the class. What comes
  after is read side by side, not one after another.
- **A practice's pages** count questions only for the skills they show.
- **The class's Home** reads the watch list of that class, not of all of them.

## Numbers

Requests to the database, opened fresh, on a private copy. "Before" is `main`.

| Page | Before | Now |
|---|---|---|
| One student | 66 | 52 |
| An assessment | 71 | 61 |
| A practice | 85 | 77 |
| A practice in one period | 67 | 62 |
| Class Home, imported-size class | 43 | 37 |

JavaScript sent, the first time (KB):

| Page | Before | Now |
|---|---|---|
| Grades | 655 | 488 |
| Units | 620 | 457 |
| Materials | 614 | 451 |
| Class settings | 598 | 347 |
| One student | 593 | 331 |

## Checks

- Old `main` and the new code over the same private database, page by page, as
  teachers and students: 290 pages, all the same. After the last change, to the
  assessment page, the teachers' 148 again: the same.
- Typecheck and lint: no errors. Unit tests: 1,380 pass; "too big, not found, and
  no answer" can't finish on the cloud computer's Node 22, on `main` either.
- New browser check: the editor opens after a dropped connection, and one that
  can't be fetched leaves the rest of the page (`e2e/85-lost-connection.spec.ts`).
- Browser checks (Chromium, in the cloud, without the 3D labs): 751 passed, 0
  failed. Still to run: GitHub's checks and the Mac-only ones.

## Hand test

1. Units: a unit's ⋯ menu, "Write an overview". The editor opens within a second,
   and what you type is still there after a reload.
2. An assessment's Settings: change the instructions, then open Preview.
3. A student's page: Previous and Next go through the class in order.

## Next

An assessment's page still reads every question of the class for "Pick from a
skill": about 1 MB in a class with 1,000 questions. Reading them when that list
opens is the biggest saving left there.
