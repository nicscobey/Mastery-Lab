# Review: the full editor (R1) — in progress, not ready

Branch `full-editor`, from `main` (36dd6fa, the docs commit that queued
R1–R6). Design: `docs/resources-design.md` §1, §1a, §2. Queue item R1.

**Status:** started in the last hours of the Dec 19 unsupervised run. The
safety pieces (what may be stored and how it's drawn) are built and
tested; the editor itself is not. Nothing on screen has changed yet, and
nothing here should be deployed.

## Built so far

1. **Embeds, allowlisted and stored as data** (`lib/embeds.ts`). A teacher
   pastes a link or a site's embed code; STEMwise works out the provider
   and keeps only checked pieces (an id, start and end times, a title). The
   frame address is always rebuilt from the provider's template, never
   taken from what was pasted. Providers: YouTube (privacy-enhanced),
   Vimeo, Loom, Google Drive video; Google Docs, Slides, Sheets, Forms,
   Drawings (shared and published); OneDrive and the Office viewer; PhET,
   Desmos, GeoGebra; Padlet, Canva, Quizlet. Any other web address becomes
   a link card. Frames are sandboxed (never top-level navigation) and lazy,
   with "Can't see it? Open it in a new tab" under each.
2. **One sanitizer, three levels** (`lib/rich-text-levels.ts`): Short,
   Question and Full, each with its own allowlist, per design §1a. Full
   keeps headings, alignment, the text color and highlight palettes (by
   class, never by style), strikethrough, quotes, dividers, the four
   highlight boxes, collapsible sections, two columns, checklists, tables
   (header cells, merged cells, widths), math (stored as LaTeX), embeds,
   and links to STEMwise items (stored by id). What a level doesn't allow
   keeps its words: a heading becomes a paragraph, a table's rows become
   lines, an embed becomes a link to it.
3. **Drawing stored rich text** (`lib/rich-render.ts`): embed nodes become
   the sandboxed frames; math nodes go through a math renderer (KaTeX, to
   be plugged in), or show their LaTeX where there's none.
4. **Old text is safe.** Today's sanitizer (`lib/rich-text.ts`) is
   untouched, and a test proves text saved by today's editor comes out of
   Full and Question exactly as it went in.

## Still to build (in this order)

- Install Tiptap 3 and KaTeX (all MIT; Tiptap 3.35 supports React 19).
  Checked: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`,
  `@tiptap/extension-table`, `-text-align`, `-text-style`, `-highlight`,
  `-task-list`, `-subscript`, `-superscript`, `@tiptap/extensions`, `katex`.
- The editor component (`level` prop) with the toolbar groups, the "/"
  menu, shortcuts, paste, autosave pill, the embed and item-link pickers;
  custom nodes matching the stored shapes above (box, columns, math,
  embed, colors by class).
- `/go/<kind>/<id>`: an item link opens the item for whoever clicks it
  (the teacher's page, or the student's own period's copy).
- Practice and assessment instructions switch to Full (the editor and
  every place they're shown).
- The base-standard rule in `docs/ux-principles.md` and the review question
  in `docs/how-we-work.md` (see "Waiting for you").
- Accessibility pass, phone width, browser specs.

## Decisions so far

1. **The old sanitizer stays as it is** for text saved today; the new
   levels are a separate sanitizer. Instructions move to Full when the new
   editor replaces the old one. This way nothing stored can change look by
   accident while the editor is being built.
2. **The app has no content-security policy today**, so there's no
   frame-src to extend. `EMBED_FRAME_HOSTS` lists every host a frame can
   come from, ready for when one is added. Adding a site-wide policy is its
   own change (it can break labs and sign-in), so it isn't part of R1.
3. **Flip** (on the design's list) shut down in 2024: its links are link
   cards. Nearpod and Pear Deck are link cards too (their pages refuse to
   be framed).
4. **A Google Form's editing address is refused** with "In the form, use
   Send › link (or embed) and paste that", since students can't open it.
5. **At the Question level only video embeds stay** (YouTube, Vimeo, Loom,
   Drive video): the design keeps "video clips" in questions and drops
   embeds that leave the page.

## Checks

Unit tests so far: `lib/test/embeds.test.ts` (9), `rich-text-levels.test.ts`
(11), `rich-render.test.ts` (4), and today's `rich-text.test.ts` unchanged
(7): all pass. The full checks haven't been run on this branch yet.
