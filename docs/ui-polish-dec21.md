# UI polish, Dec 21

Nic's notes after the Dec 21 hand test, and a look across every page for
teachers and students. Each section says what changed, the other options
considered, and why this one. Everything here is looks only: no stored data,
scores or permissions change.

Built on branch `ui-polish` (from `prod-fixes-dec21`, so it carries the bug
fixes too). Review: `docs/review/ui-polish.md`.

## 1. Buttons: one size per group

**Problem.** A primary button was 42 px tall (`py-2.5`, no border) and a
secondary one 34 px (`py-1.5` plus a border), so "Save" beside "Cancel"
never lined up. Pages also wrote their own one-off buttons.

**Change.** `app/ui/form-styles.ts` now has one base for every full-size
button: 38 px tall *including* a border, `px-4`, the same text size and
line height, `whitespace-nowrap`. Primary, secondary and a new danger button
only change colors. A small size (30 px) exists for rows and toolbars:
`smallPrimaryButtonClass`, `smallSecondaryButtonClass`.

- Secondary buttons get a darker border (`slate-400`, was `slate-300`) and
  darker text, so they read as buttons and not as boxes (see §6).
- Alternatives: a `<Button>` component with `variant`/`size` props. Better
  in the long run, but it would touch every form in the app at once; the
  shared class strings fix the mismatch today and a component can wrap them
  later without changing the look.

## 2. Teacher pages use the window

**Problem.** Teacher pages were capped at 768–1152 px wide (`max-w-3xl` …
`max-w-6xl`), so on a laptop a third of the screen was empty and tables and
button rows were squeezed.

**Change.** Every teacher page for a class or an item is `max-w-7xl`
(1280 px), the same as the class header and tabs above it. The question and
passage editors go from `max-w-2xl` to `max-w-4xl`: long enough lines to see
a whole question, short enough to read.

- Kept narrow on purpose: sign-in, sign-up, the student's practice and
  assessment pages (reading width matters more than space there), and
  settings forms (one column of fields).
- Alternatives: full width (`max-w-none`). On a 27-inch screen lines and
  tables stretch too far for the eye; 1280 px matches the header.

## 3. Arrows on buttons that open a menu

**Problem.** "More", "+ New", "+ Add to unit", "On a day" and "Reference"
each drew their arrow differently: a text "▾" glued to the word, the
browser's own triangle on the left of a `<summary>`, or none.

**Change.** `app/ui/caret.tsx`: one chevron, always after the words with the
same gap, turning over when the menu is open (`Caret` for buttons,
`DetailsCaret` for `<details>` menus, which hide the browser's own marker).

## 4. Item types on the units page (the "pills")

**Problem.** Every row had a colored pill (Practice, Assessment, Lab, Video,
File, Link, Page, Hand-in, Text …). With nine kinds and nine colors, a unit
looked like confetti and the color didn't help find anything.

**Options.**

1. **Quiet label (chosen).** A small gray icon and the word, in a fixed-width
   column, no fill. The kind is still there, readable and scannable down the
   column; the item's title is what stands out.
2. Icon only, with the word in a tooltip. The quietest, but teachers would
   have to learn nine icons and phones have no hover.
3. Group rows by kind under small headings. Breaks the teacher's own order
   inside a unit, which is the order students see.
4. Keep pills but in one gray. Still a box on every row.

**How to switch.** `KIND_LOOK` at the top of `app/ui/kind-tag.tsx` (one shared tag for every page that names an item type):
`"quiet"` (now) or `"pill"` (the old colored pills, kept as they were).

## 5. Salty in practice

> **Changed the same evening** (branch `bigger-salty`,
> `docs/review/bigger-salty.md`): at 48–56 px nobody could see his face
> change. He's now up to 240 px beside the question, from larger pictures,
> and he blinks, sways and reacts. What follows is the first version.

**Problem.** Practice showed one 8 KB photo of Salty, always the same face,
and wearing his lab goggles though practice isn't in a lab.

**Options.**

1. **Six faces from his real model, no goggles, matched to the moment
   (chosen).** Stills of the lab model in each mood (happy, confident,
   excited, focused, worried, thinking), about 3 KB each, preloaded, and a
   short pop-in each time he says something new. No 3D on the practice page,
   so phones and Chromebooks stay fast.
2. The live 3D Salty on the practice page. The most alive, but the model,
   fur and lighting are megabytes and a GPU's work, on the page students use
   most, often on school Chromebooks.
3. A short looping video or animated picture per mood. Heavier (hundreds of
   KB), and motion that never stops pulls the eye away from the question.
4. A drawn 2D Salty (SVG). Animates cheaply, but it would be a second,
   different-looking Salty from the one in the labs.

**Which face when** (`lib/quest.ts`): start screen confident (happy if every
skill is already Proficient); right answer happy; comeback, reaching
Proficient or filling the day's goal excited; wrong answer thinking (never
worried: a miss is something to think through); results excited for a
perfect run or a new Proficient, otherwise happy.

**Motion.** Face pops in (0.4 s), bubble slides in after it (0.3 s), only
with `motion-safe:`; reduced motion shows the face and words still.

**Making the pictures again.** `scripts/salty-portraits.mjs` photographs
`/dev-salty?mood=…` (a development-only page; a 404 in production) and
writes `public/practice/salty-<mood>.webp`.

## 6. Contrast

**Problem.** Cards, inputs and buttons all had very light gray borders
(`slate-200`) on a near-white page, so panels melted into the background
and buttons into panels.

**Change.** Card and panel borders go to `slate-300` with a small shadow;
row dividers on the units page to `slate-200`; secondary buttons to a
`slate-400` border and `slate-800` text. Colors stay the same family, so
nothing looks like a new app.

- Alternative: a tinted page background (light gray) with white cards. The
  bigger change; worth trying with Nic watching, not overnight.

## 7. Page-by-page audit

Screenshots of 26 pages (20 teacher, 6 student) at 1280 px and 390 px,
taken from the test accounts. What changed:

- **One kind tag everywhere.** The quiet icon-and-word tag from §4 is now
  `app/ui/kind-tag.tsx`, used by the units page, the class Overview's
  "Coming up", Grades, the teacher's Home, a student's lab results, and
  every student list (Home, class page, links and files). Students still
  read "Quiz" and "Test" and "Read"; teachers read "Assessment".
- **Phone width: icon only.** At phone width the tag shows only its icon
  (the word is still read out and is the tooltip), so a title gets the
  room instead of wrapping to three lines.
- **Students table:** the Student column keeps at least 14 rem, so an email
  no longer breaks in the middle of a word on every row.
- **Assign footer** (practice and assessments): the reason Assign is off
  ("Graded practice needs a due time.") showed twice, once on each side.
  It shows once now, under the button; the left side always says what will
  happen.
- **Back links** all use "←" (three pages used "‹").
- **Class code box:** the example code in the empty box was shown in
  spaced capitals like a real code ("E.G. K7MP3XQ9"); it's plain text now.

Looked at and left alone (fine as they are, or bigger than tonight):

- Teacher Home's three number cards are as tall as the tallest one (the
  one with a bar); a little empty space, but they line up.
- The practice page's period rows are roomy; making them a table is a
  bigger redesign of a page Nic uses daily.
- The overview's "Period race" box uses the students' sky colors on a
  teacher page; it's the same box students see, which is the point.
