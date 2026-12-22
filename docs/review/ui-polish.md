# Review: UI/UX polish for teachers and students (Dec 21, 2026)

Branch `ui-polish`, from `prod-fixes-dec21` (it needs those fixes' files:
the grader and units board changed in both), with `prod-fixes-dec21` merged
in again at the end. **No migration.** Not pushed: waits for "deploy".
The design and every choice with its alternatives: `docs/ui-polish-dec21.md`.

Can the database go first? Nothing to push: no migration.

## What changed

1. **Buttons, one size per group.** Every primary, secondary and danger
   button is 38 px tall with the same padding and a border (the borderless
   primary was 2 px shorter than the secondary beside it). Small buttons
   have their own pair of classes. `app/ui/form-styles.ts`.
2. **Teacher pages use the window.** About 28 teacher pages went from a
   narrow column (max 3xl–5xl) to `max-w-7xl`; editors that are really
   one column of text (the question and passage editors) are `max-w-4xl`.
3. **Arrows on menu buttons.** One `Caret` (`app/ui/caret.tsx`), always
   right after the word, turning when open: "+ New", "+ Add to unit",
   "More", the on-day buttons on practice and assessment periods, and the
   student's Reference button.
4. **Item types: a quiet icon and word** instead of colored pills, one
   shared `KindTag` (`app/ui/kind-tag.tsx`) on every page that names an
   item's type. Icon only at phone width (the word is the tooltip and is
   read out). The old pills are one switch away (`KIND_LOOK = "pill"`).
5. **Contrast.** Card and panel borders slate-200 → slate-300 with a small
   shadow, secondary buttons with a darker border, about 90 places.
6. **Salty in practice: six faces, no goggles.** Stills drawn from the 3D
   Salty without goggles (happy, confident, excited, focused, worried,
   thinking; 3 KB each, `public/practice/`), chosen by the moment: a
   confident start, thinking after a wrong answer, happy after a right one,
   excited on a comeback or reaching Proficient. Each change pops in (and
   doesn't move with "reduce motion"). `lib/quest.ts` (moods),
   `app/ui/quest.tsx`. Regenerate the stills with
   `node scripts/salty-portraits.mjs` (needs `next dev` on port 3001).
7. **The page-by-page audit** (`docs/ui-polish-dec21.md` §7): the students
   table keeps emails whole, the Assign footer says why it's off only once,
   back links all use "←", the class-code example reads as an example.

## Decisions to look at

All in `docs/ui-polish-dec21.md` with alternatives:

- **Item types: quiet tag** (§4). Alternatives: icon only; group rows by
  kind; gray pills. One constant switches back to the old pills.
- **Salty: stills with moods** (§5). Alternatives: the live 3D Salty in
  practice (heavy on school laptops), short video loops (big files), a
  hand-drawn 2D Salty (an artist's job). The stills come from the 3D model,
  so they match the labs.
- **Widths:** `max-w-7xl` for lists and tables, `max-w-4xl` for editors
  (§2). Very wide screens still get margins.

## Stored data

Nothing stored changes, and nothing reads stored data differently.

## Checks

- Typecheck, lint, build: pass.
- Unit tests: 750 pass (the quest mood test is new).
- DB suite: 596 pass (no migration on this branch).
- **Full browser suite** (Chromium and WebKit, Dec 21 ~3:00–3:37 AM, load
  up to 53): 510 passed, 12 failed. Five specs failed because they still
  expected the old back arrow "‹" where the audit made every back link "←"
  (73, 75, and a comment in 80): I updated those expectations to the new
  arrow; that's the intended change, not a loosened test. The others
  (22, 33, 44, 45, 47, 65) hit "Could not load…" from the database under
  load (9 such errors in the server log).
- **Rerun once** of 22, 33, 44, 45, 47, 65, 73, 75, 80: **62 passed, 0
  failed.**
- 41-lab-speed (frames a second) failed in the full run as it did on
  `main` tonight with the screen asleep. Rerun with the display kept awake
  (`caffeinate -u -d`): **7 passed** (density 37 fps, longest freeze 262
  ms). This branch has `prod-fixes-dec21` merged, so the same holds there.

## Hand test

Sign in as the TEST teacher, then as the TEST student.

1. **Teacher Home and a class's Units page** on a laptop: the page uses
   the width of the window; no narrow column with wide empty sides.
2. On the Units page, each item has a small gray icon and a word
   ("Practice", "Assessment", "Lab"…) instead of a colored pill. Does it
   read calmer, and can you still tell items apart at a glance?
3. Open "+ New" and "+ Add to unit": the arrow sits right after the word
   and turns when the menu opens.
4. Look at a row of buttons (an item's page footer, the Assign footer):
   every button in the row is the same height.
5. Cards and panels: their edges are visible without squinting, on the
   projector too if you can try it.
6. Make the window phone-narrow (or use a phone): on the Units page and the
   student's Home, item types show as icons only and titles don't wrap to
   three lines.
7. **As the student, start practice:** Salty has no goggles and looks
   confident. Answer one wrong (he looks thoughtful), then one right (he
   smiles). Does the change feel lively without being distracting?
8. Students table (a class's Students): long emails stay on one line or
   wrap at a sensible place, not mid-word on every row.
