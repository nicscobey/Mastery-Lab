# Notes made in STEMwise (Nic, Dec 28, 2026)

For a teacher with no slides or notes pages of their own, or who wants them in one place. The
teacher writes slides. The handout and the answer key make themselves from them. Everything in
`docs/notes-design.md` about showing notes, giving the answer key, videos and copying a class
holds here too: only where the pages come from differs.

## 1. Slides

- "+ New → Notes → Make them here" makes hidden notes with one empty slide, and opens them.
- Three kinds: **Notes** (words, pictures, tables, math), **Question for the class** (its answer is
  covered until Next), and **Activity** (only on the screen unless ticked). 100 slides at most.
- Each has a title, a **section** (a heading on the handout), a tick for **On the handout**, and
  **teaching notes**, which students never get.
- **Make a blank**: click a word, or select a few, and press it (Ctrl+Alt+B). Press it again to undo it.
  Anything in a line can be a blank, math and links too.
- While students can't open the notes, a slide saves as it's typed. Once they can, changes wait for
  **Save changes** (`docs/ux-principles.md` §5), so a word is never seen before it's made a blank.
  Adding, moving and removing slides, and the notes' name, happen at once.
- A page can be behind: the notes were shown in another window, or their unit opened at its time. The
  database refuses a save made as if they were hidden, and that change waits for Save changes too.
- A slide saves only what was changed on it, with what that was before. Two teachers (or two windows) keep
  each other's changes. If both changed the same box, nothing is saved: the slide shows the other one, and
  asks "Keep mine" or "Use the other one".

- **A drawing** (`lib/note-drawings.ts`, pictures in `public/note-drawings/`) has words around it, in fixed
  places. The words are the slide's own, so they can change and be blanks; on the handout a blank is a line
  there. Only the library's slides have them for now: there's no button to add one.
- A numbered list can go on from the slide before (`start`), so step 3 says 3.

### Looking through them (Nic, Dec 29, 2026)

- The notes' page shows **every slide at full size, exactly as the class sees it**, one under another, with small
  pictures of them at the left. One drawing (`app/ui/slide-view.tsx`) is used full screen, here, in the
  library and on paper, so they can't come to differ.
- A bar stays at the top: Slides, Handout, Answer key and Videos; Print; "Show blanks empty"; and two large
  arrows. Scrolling, all four arrow keys, Page Up, Page Down, Home and End go through the same slides.
- **Change this slide**, or a double-click, puts the cursor on the slide itself, with the formatting in the
  bar. The arrow keys then move the cursor. Done, Esc or another slide finishes. On a phone it's a form.
- Under each slide: On the handout, Add after, Move, Remove, and its teaching notes.
- A slide with more on it than a screen holds shows all of it, longer, in the letters Present uses. A line under it
  says it scrolls in Present. On paper it's as wide as every other slide; one
  longer than a sheet goes on several, cut between its lines, each with "3 of 12, page 1 of 2" under it.
- The handout and the answer key show as the letter pages they print on (`lib/paper.ts` works out where
  each ends). A row goes to its slide.
- The library shows the same view, with nothing to change (`app/ui/notes-view.tsx` is all of them).

## 2. The handout and the answer key

- One page: a slide's title at the left, its notes at the right, under their section's heading. A blank
  is a line; a question has lines to write on. The answer key is the same page with the words and answers.
- A line's length goes up in steps of four letters, so it doesn't give the word away.
- Print, on the teacher's page and the student's: handout, answer key, and for teachers the slides, two on a page.
  **Black and white** unless this browser last printed in color: white backgrounds, black lines, and the answer
  key's words bold in a box, so nothing depends on a color. The pages show as they come out.
- **A teacher's own page instead**: either page can be the teacher's own Google file or upload ("Use my own page
  instead"), and one press brings STEMwise's back. The other page and the slides stay as they are. The slides
  themselves are always the ones made here.
  Paper can't scroll, so a table takes the page's width and the lines in its cells get shorter to fit.
- A period added after the others got the answer key starts with the handout only: a key can't be taken back
  once it's been read. The answer key's page says so: "Period 3 doesn't have it yet."

## 3. Presenting

- Present opens the slides in a new tab. Next (or →, space, a clicker) fills in one blank at a time,
  then a question's answer, then goes on. Back undoes it. "Show all the words" does a slide at once.
- The look is the one of Nic's own decks: the section (or the notes' name) in a navy bar with a green line,
  the title under it, opened words in green, an answer in a green box, steps with their numbers in navy
  circles, and a row's name (B, C, A) in a navy block. A slide with only a title, or a title and a drawing, is a title slide.
- The text is as big as fits. A centered line, such as an equation, stays on one line unless that makes everything small. F or the button is full screen.
- Teaching notes stay off until asked for, and say that the class can read them too.
- After the last slide, closing the tab brings up who gets the answer key, as for Google slides.

## 4. Students and observers

- On a computer students see the page itself; on a phone its words are big first ("Fill it in"), and "See the page" shows it.
- Students read the handout on screen and can type on its lines and under its questions. It saves by
  itself, prints with what they typed, and is **only theirs**: no teacher or observer sees it, and it
  isn't graded. Something to collect is a hand-in.
- What they typed is kept by each blank's place on its slide. If the teacher adds or removes a blank before
  it, later words on that slide move over by one.
- Observers read what their student can, without typing.

## 5. Keeping answers in

- `note_slides` has the words, answers and teaching notes. Only the class's teachers can read it.
- Each slide is kept twice: whole, and with the blanks' words taken out by the server (`emptyFills`).
  The database refuses a copy that still has words in its blanks.
- `read_made_notes` is the only way a student or an observer gets a page: the copy without words, or
  the whole one once their period has the answer key. The page a browser gets never holds a word early.
- Pictures on a slide open to students with the handout, those in an answer with the answer key, and those
  on a slide that isn't on the handout never. A picture's description isn't checked for the word.

## 6. When a class is copied

The copy has its own slides, the same ones, and changing one leaves the other year's alone. What students
typed isn't copied.

## 7. Data

Migration `20271214230000_mastery_lab_made_notes.sql`: `note_slides`, `note_writing`, and the provider
`made` on `note_parts`. `20271214235800_mastery_lab_notes_own_pages.sql`: a teacher's own handout or answer key
with slides made here; `read_made_notes` gives nothing for a page that's put away, and pictures on slides open only
with the pages made from them. Tests: `supabase/tests/made-notes.test.mjs`, `lib/test/made-notes.test.ts`,
`e2e/97-made-notes.both.spec.ts`.

## 8. Not built yet

A picture to label, and goals and words at the top of the handout (type them on a first slide for now).
