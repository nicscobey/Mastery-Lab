# Small fixes to Notes (`claude/notes-small-fixes`)

On release 10 (`claude/release-10-notes`, 8b8998d8), for the release after it. No database change. Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`).

## What changed

1. **Going to a slide past a long one lands on it.** Slides are drawn as they come near, and a long one is taller than
   the space kept for it. The page now follows its slide until it's there. The wheel, a finger or a press takes over.
2. **"Change this slide" on a long slide** scrolls the slide to the cursor at once.
3. **A slide longer than a sheet prints on several**, as wide as every other slide, cut between its lines
   and a table's rows, never through a drawing or its words. Before, 200
   lines were shrunk onto one sheet. Its letters are the smallest Present uses, about 7.6 points on paper.
4. **Undo isn't lit** on an editor whose words end in a table before anything is typed. Every page's editor.
5. **A student typing on a handout the teacher has swapped** is told once their words are saved, with a button to the new
   handout. Their words come back if the teacher goes back to STEMwise's page.
6. **The print page fits 320 across.**
7. **Hundreds of lines are quick.** One rule in `app/globals.css` (what's below a late section waits for it) looked at
   every line before each line. Written words are left out of it now, on every page. Printing a slide of 1,000 lines went
   from 72 seconds to 1.5 on the test computer.
8. **A student who reloads or closes the page** before their last words on a handout are saved is asked first. Links
   inside STEMwise already saved them.

## By hand, with made-up notes

1. A dozen slides, a few with 40 lines. Open the notes and press End, Home, then a small picture far down. Each lands.
2. On a 40-line slide, press "Change this slide". The cursor shows after the last line.
3. Print a slide with 200 lines, black and white, then color. No line is missing, cut through or printed twice.
   The same with a 60-row table, and with 44 lines and then the "same atoms" drawing.
4. A slide ending in a table: "Change this slide". Undo is gray until you type.
5. Open the handout as a student. As the teacher, use your own handout. Type as the student: the yellow note shows.
6. As a student, type on a handout and reload within a second. The browser asks; after "✓ Saved" it doesn't.

Tests: `e2e/97-made-notes.both.spec.ts` 6b and 18 to 24, `e2e/42-page-jumps.both.spec.ts`, `lib/test/paper.test.ts`.
Not tested: a real printer, real Safari.
