# Review: the full editor (R1)

Branch `full-editor`, from `main` (4cc078a). Design:
`docs/resources-design.md` §1, §1a, §2. Queue item R1. No migrations.

**What changes on screen:** practice and assessment instructions use the
new editor (at the Full level), and students, previews and the printed test
show them with math, tables, boxes and embeds. Everything else that has
rich text today keeps the old editor until R1b.

## What's built

1. **Embeds, allowlisted and stored as data** (`lib/embeds.ts`). A teacher
   pastes a link or a site's embed code; STEMwise works out the provider
   and keeps only checked pieces (an id, start and end times, a title). The
   frame address is always rebuilt from the provider's template, never
   taken from what was pasted. Providers: YouTube (privacy-enhanced),
   Vimeo, Loom, Google Drive video; Google Docs, Slides, Sheets, Forms,
   Drawings; OneDrive and the Office viewer; PhET, Desmos, GeoGebra;
   Padlet, Canva, Quizlet. Any other web address becomes a link. Frames are
   sandboxed (never top-level navigation) and lazy, with "Can't see it?
   Open it in a new tab" under each.
2. **One sanitizer, three levels** (`lib/rich-text-levels.ts`): Short,
   Question and Full, each with its own allowlist (design §1a). What a
   level doesn't allow keeps its words (a heading becomes a paragraph, an
   embed becomes a link to it).
3. **Drawing stored rich text** (`lib/rich-render.ts`, `app/ui/rich-content.tsx`):
   embeds become the sandboxed frames; math is drawn by KaTeX with mhchem
   (`lib/katex-math.ts`, `trust: false`), or shown as its LaTeX if it
   can't be drawn.
4. **The editor** (`app/ui/editor/full-editor.tsx`, Tiptap 3.35.3, MIT),
   one component with a `level` setting. Its tools match exactly what the
   level's sanitizer keeps, and everything it hands over is sanitized
   again for the level before saving (and again on the server).
   - Text: Normal, Heading, Subheading, Small heading; bold, italic,
     underline, strikethrough, sub/superscript; text color and highlight
     from fixed palettes; alignment.
   - Lists: bulleted, numbered, checklist; Indent and Outdent buttons
     (and Tab / Shift+Tab inside a list).
   - Blocks: quote, Note/Tip/Warning/Safety boxes (icon and word, not
     color alone), divider, two columns (stack on a phone), show/hide
     section ("Show answer").
   - Tables: insert with a header row, add/delete rows and columns, merge
     or split cells, delete table; tables scroll sideways on a phone.
   - Math: LaTeX with a plain message when it can't be drawn; click the
     math, then Math, to change it.
   - Pictures by web address, with a required description.
   - Embeds: paste a link or embed code; the editor shows a card (it
     never loads the other site while editing).
   - A "/" menu on an empty line: arrows, Enter, Esc.
   - Undo and redo, and the existing "✓ Saved automatically" pill.
5. **Item links** (`/go/<kind>/<id>`, `lib/item-links.ts`): a stored item
   link opens the item for whoever clicks it: the teacher's own page, or
   the student's own period's copy (through the student-only views). It
   fails closed, with "This link doesn't open for you" and what to do.
6. **Instructions on Full.** Practice and assessment instructions save
   through the Full sanitizer (`lib/instructions.ts`) and show through
   `RichContent` on the student pages, previews and the printed test.
7. **Old text is safe.** A test proves text saved by today's editor comes
   out of Full exactly as it went in, so existing instructions look the
   same. Nothing stored is rewritten.

## Decisions

1. **The old sanitizer and editor stay** for the places R1b moves over
   (and the dev playground, which spec 25 tests).
2. **No content-security policy exists today**, so there's no frame-src to
   extend. `EMBED_FRAME_HOSTS` lists every host a frame can come from, ready
   for when one is added. A site-wide policy is its own change (it can
   break labs and sign-in).
3. **Flip** shut down in 2024: its links are plain links. Nearpod and Pear
   Deck are plain links too (their pages refuse to be framed).
4. **A Google Form's editing address is refused** with "In the form, use
   Send › link (or embed) and paste that", since students can't open it.
5. **At the Question level only video embeds stay** (YouTube, Vimeo, Loom,
   Drive video).
6. **Instructions keep their 20,000-character limit** (the database
   checks it). Embeds and math are stored as short data, so this is
   plenty. Going over it says "These instructions are too long to save.
   Shorten them, or put the long part in a resource." No migration.
7. **The item-link picker comes with R1b**, where every editor knows its
   class. R1 builds and stores item links (by activity id, or unit id for
   a unit) and the `/go` page that opens them. Resource links open nothing
   until R2 makes resources.
8. **Pictures are by web address for now**, with a description required.
   Uploading, pasting and dragging pictures in is R2 (design §3). A pasted
   picture keeps its web address until then.
9. **Column widths aren't set by dragging yet.** Widths that are already
   stored (from Canvas, later) are kept and shown.
10. **Text color, highlight, alignment and boxes are small menus**, not
    pop-up palettes, so they work by keyboard and screen reader with no
    extra code. Each says its color in words.
11. **"Not a link" is refused the same way in every browser.** Chrome
    accepts addresses with spaces as a host name, so the embed reader now
    checks for spaces and a real host name first (a unit test covers it).
12. **The toolbar is one row of buttons that wraps**, reached by Tab.
    Arrow keys between buttons (a "roving" toolbar) aren't built; every
    button has a name and shows its shortcut on hover.
13. **The review question is in `docs/how-we-work.md`** (self-review:
    "Rich text"). The matching rule for `docs/ux-principles.md` waits for
    you (README, "Waiting for you" 4), since that file isn't mine to edit.

## Checks

- Unit: `embeds.test.ts` (10), `rich-text-levels.test.ts` (11),
  `rich-render.test.ts` (4), and today's `rich-text.test.ts` unchanged.
- Browser while building: spec 63 (new) in Chromium and WebKit, and the
  specs that use instructions (07, 26, 31) all pass.
- Full checks, after the last change (commit ba0a0a8): typecheck, lint
  and build pass; unit 548 passed; DB 426 passed.
- Full browser suite (`npm run test:e2e`, Chromium and WebKit): "382
  passed, 1 failed, 0 flaky, 18 skipped, 1 didn't run". The one failure
  was spec 44 test 2 in Chromium: the student's Home page couldn't load
  because a database read failed while the machine was busy (the server log
  shows a dropped connection). R1 doesn't touch Home. Rerun once: spec 44,
  11 passed in both browsers. (The "didn't run" is that spec's test 3,
  which waits on test 2.) The 18 skipped are specs that run in one browser
  only.
- Earlier full run: two failures, both in spec 42 (page jumps), both
  real and both fixed in ba0a0a8. Practice settings moved 43px because the
  toolbar arrived after the page (now the toolbar and the saved text are
  drawn first). The Overview moved at phone width late in the evening,
  because a date's digits changed width (now same-width digits, and the
  "(due …)" note stays on one line).

## Can the database go first?

There's no migration, so there's nothing to push to the database.

## Hand test

1. Open a practice, then **Settings**. The instructions box has a toolbar
   that wraps neatly. Try it at phone width too.
2. Type a line, then press **/** on a new empty line. A menu of blocks
   appears; arrow down to **Table** and press Enter. You see a 3×3 table
   with a header row.
3. Click **∑ Math**, type `\ce{2H2 + O2 -> 2H2O}` and press Insert. The
   equation is drawn. Click it, then **∑ Math** again: you can change it.
4. Choose **Box → Warning** with the cursor in a paragraph. It gets an
   orange edge and the word "Warning". Is that clear enough at a glance?
5. Click **Embed** and paste a PhET simulation link, then a Google Slides
   link. Each shows as a card in the editor.
6. Open the practice as a student (Try it as a student, or a student
   account). The simulation and slides appear in frames, each with "Can't
   see it? Open it in a new tab" under it, and the equation is drawn.
7. Print a test that has instructions with math: the math prints; frames
   don't.
8. Open an existing practice whose instructions were written before
   today. They look exactly as before.
