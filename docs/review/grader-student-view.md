# grader-student-view: what the student sees, and downloads with comments

Queue G2, from `docs/hand-in-grader-calendar-design.md` (Part 2). Branch
`grader-student-view`, **from `grader` (G1)**, which isn't live yet. H1, H2,
G1 and G2 go live together, in that order.

**Stored data:** nothing here changes how existing items, attempts, scores
or grades are read. No migration: the student reads their feedback through
G1's `my_hand_in_feedback`, which only returns a score, note and marks once
scores are shown. Downloads are made in the browser from the stored PDF;
nothing is uploaded and the stored PDF never changes.

## What's built

- **The student, once scores are shown** (on the hand-in page):
  - "✓ Handed in" now says **Score: 9 / 10** in place of "Not scored yet".
  - **Their work, with the teacher's marks**, read only: every page with
    its pins, highlights, lines, boxes, text, ✓ and ✕, as the teacher drew
    them.
  - Beside it (below it on a phone):
    - the **rubric rows** ("Labels 3 / 4");
    - the **note from your teacher**;
    - **Comments on your work (N)**: each numbered comment with its page.
      Clicking (or Enter on) one scrolls to its pin, which is ringed.
    - **Download with comments**.
  - **Hand in again** stays while it's open. A newer version shows "Not
    scored yet … Until then, your score from version 1 counts: 9 / 10".
  - **Handed in before** lists each scored version's score, with
    **Comments (N)** to open that version's marked work and comments.
  - Before scores are shown, nothing of the teacher's reaches the page.
- **Download with comments** (student, and the teacher in the grader under
  "On this work"):
  - a copy of the PDF with every mark drawn in: numbered pins,
    highlights, lines, boxes, text, ✓ and ✕;
  - one last page (more if needed): "Comments on Cell diagram", the
    score, the rubric rows, the note, and each numbered comment with its
    page.
  - Turned pages (a PDF page with its own rotation) get their marks in the
    right place.
- **Results › Download all (zip)**, per period, next to Grade:
  - each student's newest version, with comments, named "Ana Lopez - Cell
    diagram.pdf", in name order;
  - "Preparing 3 of 28…" while it works;
  - students whose PDF is still being made are left out and named ("Left
    out (PDF still being made): …").

## Decisions

1. **Which version a download uses.** The grader's download is the version
   on screen. The zip uses each student's newest version (what the grader
   opens), with that version's marks and score, if it has one.
2. **The teacher's downloads use what's saved,** never what's still being
   typed. The grader waits for "Saved" first (up to 10 seconds); if a
   change won't save, it says "Some changes aren't saved yet. Wait for
   'Saved', then try again." This makes the teacher's copy the same as
   the student's.
3. **Names in the files.** The teacher's copies carry the student's real
   name (file name and comments page) even with Hide names on: the file
   is for the teacher's records and Hide names is about the screen. The
   student's own copy has no name.
4. **Symbols in the downloaded copy.** The PDF's built-in font has
   accented letters, °, ×, ², ³ and µ, but not most science symbols, so
   the copy spells those out: Δ → "Delta", λ → "lambda", → → "->",
   ≤ → "<=", H₂O → "H2O", 10⁻³ → "10^-³", ✓ → "v", ✕ → "x". Anything else
   (emoji) becomes "?". The screen shows everything as typed. Embedding a
   font file would draw them all but adds about 300 KB to every download;
   worth revisiting if teachers type a lot of Greek.
5. **Stamps (✓ ✕) are drawn as lines** in the download, the same shape as
   on screen.
6. **Comments page size**: US Letter, whatever the pages' size.
7. **Phone layout**: the work first, then the rubric, note, comments and
   download. Tapping a comment scrolls up to its pin. Side by side from
   1024 px wide, the comments staying in view.
8. **If the scores can't be loaded** (a connection problem), the receipt
   says "Your score couldn't be loaded just now. Reload the page to try
   again." instead of "Not scored yet".
9. **The zip stores the PDFs as they are** (no compression; they're
   already compressed), three made at a time.

## Checks (Dec 19, 2026)

- Typecheck, lint, build: no errors.
- Unit tests: 547 passed. Database suite (its own fresh database): 444
  passed, 0 failed. No migration in this batch.
- New browser spec `56-grader-student` (Chromium and WebKit): 15 of 15.
- Browser suite, full (`npm run test:e2e`), Chromium and WebKit, on a busy
  computer: 388 passed, 8 failed, 18 skipped, 13 didn't run, in 35 min.
  - **One real bug, fixed:** `54-grader` test 2 failed in both browsers.
    The new "Download with comments" button had the same React key as the
    score panel next to it, so after J the old student's score panel
    stayed on screen under the new one. The button now has its own key.
  - Rerun once, each failed file (after that fix): `15-test-builder`,
    `18-tests-live`, `21-tests-controls`, `23-school-calendar`,
    `28-late-policy` and `54-grader` all passed (56 passed in all).
  - `41-lab-speed`, titration: failed again (30 frames a second needed,
    22 measured with the load average near 10). **To rerun on a quiet
    computer before deploying**, with G1's density note; nothing here
    touches the labs.

## Hand test

1. As a teacher, grade one student in the grader: two comments on
   different pages, a box, a ✓, a highlight, a line, a note. In "When do
   students see scores?" choose "When I show them".
2. As that student, open the hand-in. **See** "Not scored yet", and no
   marks.
3. As the teacher, Results › **Show scores now**. As the student, reload.
   **See** "Score: …", the rubric rows, your note, and "Comments on your
   work (2)". The marks sit exactly where you put them.
4. Click comment 2. **See** the page scroll to pin 2, which is ringed.
5. **Download with comments.** Open the file. **See** every mark where it
   was, the pins numbered, and a last page with the score, rubric, note
   and both comments. Does it read clearly?
6. Turn a phone sideways and back (or open on a phone). **See** the work
   first, then the comments; tapping one jumps to its pin. Nothing runs
   off the side.
7. As the teacher, in the grader, **Download with comments** under "On
   this work": the same marks, with the student's name.
8. Results › **Download all (zip)**. **See** one file per student who
   handed in, named by student, each with its comments page.
9. As the student, **Hand in again**. **See** version 1's score under
   "Handed in before", and **Comments (2)** opens it.
