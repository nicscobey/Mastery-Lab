# Review: a bigger, livelier Salty and bigger practice questions (Dec 21, 2026)

Branch `bigger-salty`, from `main` (`90e5971`). **No migration**, so nothing
to push to the database. Not pushed: waits for "deploy".

From Nic's hand test: Salty's face changed, but he was so small nobody could
tell; he should be much larger and slightly animated; students should be able
to zoom in on a practice question; questions feel a little small.

## What changed

1. **Salty is about five times wider.** He was 48 px beside the answer. Now he
   has his own column beside the question, up to 240 px wide, from the moment
   a question appears. On the start and results screens he's 160 px (was 56).
2. **He moves.** New pictures from his lab model, each mood in three frames:
   as he is, eyes shut, and mid-word.
   - While a question waits he only blinks.
   - When an answer is checked he reacts once: a nod (right), a hop (a
     comeback, a day's goal or reaching Proficient) or a tilt of the head
     (not quite). His mouth moves for a moment, then he sways slowly.
   - With "reduce motion" on he's a still picture.
3. **Questions are bigger by default.** Question text 22 px, choices 18 px,
   explanations 16 px. Questions made in the rich-text editor were drawn at
   16 px, and fill-in-the-blanks at 14 px, whatever size the page asked for;
   that was a bug, and is likely most of why they felt small.
4. **Zoom.** Pinch on the trackpad, hold Ctrl and scroll a mouse wheel, or use
   the new A− / A+ buttons at the top: 80% to 240%. The words wrap again at
   the new size, so nothing slides off the side. Clicking the percentage goes
   back to 100%. The start screen says so in one line.

## Decisions to look at

- **Only a blink while a student reads.** Movement that never stops beside a
  question pulls the eye from it. More is a one-word change
  (`app/ui/salty-face.tsx`).
- **Narrow screens** (phones, a split window, or the calculator docked at the
  side): there's no room for a column, so Salty comes with the answer, 112 to
  160 px, instead of beside the question.
- **The size is kept on the computer, not with the student**, since the right
  size depends on the screen. It works in the Plain look too.
- **Plain scrolling never zooms**, or a student scrolling down a long question
  would change its size by accident.
- **Practice only.** Assessments keep their size for now.
- Still pictures moved with CSS, not the live 3D Salty, which is megabytes and
  slow on Chromebooks.

## Stored data

Nothing stored changes. Zooming never counts as leaving a question.

## Making the pictures again

`scripts/salty-portraits.mjs` (its first lines say how). The lab's Salty got
one optional setting, `held`, used only by that script.
