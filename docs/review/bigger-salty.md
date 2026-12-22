# Review: a bigger, livelier Salty and bigger practice questions (Dec 21, 2026)

Branch `bigger-salty`, from `main` (`90e5971`). **No migration**, so nothing
to push to the database. Nic said to deploy it once its checks pass (Dec 21).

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

- **He blinks and talks in clean switches, not fades.** A fade showed two
  faces through each other for a moment.

## Stored data

Nothing stored changes. Zooming never counts as leaving a question.

## Making the pictures again

`scripts/salty-portraits.mjs` (its first lines say how). The lab's Salty got
one optional setting, `held`, used only by that script.

## Checks

- Browser spec `47-quest-look` (Chromium): all passed, before the last two
  small changes (clean frame switches, and a slow pinch adding up).
- Typecheck: clean, before those same two changes.
- Unit tests for the zoom sizes: 4 pass, on the final code.
- The full checks (typecheck, lint, build, all unit tests, DB suite, full
  browser suite) run once on the shared release branch for Dec 21, not here.

## Hand test

On a computer with a trackpad, as the TEST student, in any practice.

1. Open a practice. Salty is large beside his speech bubble, and one line
   near the bottom says how to make a question bigger.
2. Click **Start run**. He sits left of the question, only blinking. Is he
   the right size, and is the question easy to read?
3. Answer one right. He nods, his mouth moves, and his words appear under him.
4. Answer one wrong. He tilts his head. Does it feel kind rather than silly?
5. Pinch on the trackpad over the question. It grows and the words wrap; you
   never have to scroll sideways. The run stays in full screen.
6. Click **A−**, **A+**, then the percentage. It goes back to 100%.
7. Set 140%, end the session, and start again. It's still 140%.
8. Tick **Plain look**. Salty goes; the bigger text and zoom stay.
9. On a phone, answer a question. Salty comes with the answer, beside his words.
