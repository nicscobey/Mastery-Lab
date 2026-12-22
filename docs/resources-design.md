# Resources, a full editor, and importing Canvas pages: design

Status: draft 2026-12-18, written with Nic. Roadmap: 2026-12-09 item 7
(Resources) and item 8 (Syllabus tab), and Canvas import phase 2 "pages and
files" (`docs/canvas-course-import-plan.md` §7).
Follows `docs/ux-principles.md` (one page per item, units only, plain words,
defaults, saved state, keyboard, phone width).

## Ground rules (Nic, 2026-12-18)

- **Students will not use Canvas at all.** Everything a teacher brings over
  must work entirely inside STEMwise. Nothing imported may depend on a link
  back to Canvas.
- **Any school, any teacher.** Canvas pages hold everything: embedded videos,
  text, tables, links, pictures, files, instructions. We can't count what
  other teachers' pages use, so the infrastructure must handle all of it,
  and whatever it can't handle must be listed plainly with what to do.
- **Pages need to be very flexible** in STEMwise.

## 1. One editor, much more capable

Today's editor (`app/ui/rich-text-editor.tsx`, `lib/rich-text.ts`) is a small
contentEditable with bold, italic, underline, sub/superscript, lists, links
and pictures by https address. Headings, tables and embeds are flattened or
dropped. It's replaced by one full editor, used for Resources, the Syllabus,
assessment and practice instructions, and anywhere else rich text appears.

**Built on a maintained editor library** (recommended: Tiptap / ProseMirror,
MIT-licensed core and table extensions; confirm the licence of every package
used and that it works with React 19 and Next 16). Stored as HTML that passes
our own server-side allowlist sanitizer, as today; the sanitizer grows to the
new tags, it is not replaced by trusting the editor.

**What it can do** (toolbar groups, keyboard shortcuts for each, a "/" menu
to insert blocks):

| Group | Contents |
|---|---|
| Text | Paragraph, Heading 2 / 3 / 4, bold, italic, underline, strikethrough, sub/superscript, text color and highlight (a small fixed palette that passes contrast in light and dark), alignment |
| Lists | Bulleted, numbered, checklist (display only), indent / outdent |
| Blocks | Quote, highlight box (Note, Tip, Warning, Safety; icon + word, not color alone), divider, collapsible section ("Show answer"), two columns (stack on a phone) |
| Tables | Insert with header row, add/remove rows and columns, merge cells, column widths; scroll sideways on a phone instead of squeezing |
| Math | Equations written in LaTeX, shown with KaTeX, editable by clicking; chemistry (mhchem) supported |
| Media | Picture (upload, paste or drag; alt text asked for; resize; caption), file attachment (shown as a card with name, type, size, "Open" and "Download"), video (upload or link), embed (see §2) |
| Links | Link to a web address, or **to a STEMwise item** (picker: units, practices, assessments, labs, videos, other resources) shown as a button; it follows the item if it's moved or renamed |

- Pasting from Google Docs, Word and web pages keeps headings, lists,
  tables, links and pictures (pictures are re-uploaded to STEMwise), and
  drops everything else.
- Undo/redo, autosave with the usual "✓ Saved automatically" pill, and the
  existing length limits raised for Resources (instructions keep theirs).
- Old saved rich text keeps rendering unchanged; nothing stored is
  rewritten.

## 1a. The standard: rich text everywhere teachers write for students (Nic, 2026-12-18)

**Base standard:** any place a teacher types something students will read
uses the one editor, at the level that fits the spot. No plain textarea for
student-facing text, now or in future features. Added to
`docs/ux-principles.md` and checked in review (see "Keeping it standard").

**Three levels of the same editor** (one component with a `level` setting,
one sanitizer with an allowlist per level):

| Level | What it allows | Where |
|---|---|---|
| **Full** | Everything in §1 and §2: headings, tables, boxes, collapsible sections, columns, math, pictures, files, video, embeds, item links | Resources, Syllabus, pinned class resources; instructions on practice, assessments (quizzes and tests), labs, unit videos and hand-ins; unit overview text (also where Canvas module text lands) |
| **Question** | Everything except columns, collapsible sections, file cards and embeds that leave the page; pictures, tables, math, video clips and sub/superscript stay | Question text, shared passages (Canvas import step 3), answer explanations / "shown after they answer", feedback on a wrong answer, video question text and feedback, hints (roadmap) |
| **Short** | Bold, italic, underline, sub/superscript, math, links, line breaks, bulleted lists | Answer choices (one line: bold, italic, sub/superscript, math, a small picture), skill descriptions, review descriptions, reasons on grade adjustments that students see, grader comments on photo hand-ins, notes on late work or extra credit that students see |

**Stays plain on purpose:** names and titles (class, period, unit, skill,
item titles, calendar kinds of day), because they appear in lists, tabs,
menus, CSV files, the gradebook and Canvas grade sync. The title box gets a
small "x₂ / x²" helper that types Unicode sub/superscript characters
(H₂O, cm³), so chemistry still reads right everywhere.

**Inventory today** (checked in the code 2026-12-18):

| Where | Field | Today | Level |
|---|---|---|---|
| Assessment settings | instructions | basic rich text | Full |
| Practice settings | instructions | basic rich text | Full |
| Question editor | question text (`prompt`) | plain textarea | Question |
| Question editor | explanation ("Shown to students after they answer") | plain textarea | Question |
| Question editor | choices | plain inputs | Short (choice) |
| Skill (objective) form | description | plain textarea | Short |
| Review form | description | plain textarea | Short |
| Gradebook | adjustment reason / note students see | plain input | Short |
| Test sitting, practice overview, printed tests | where the above are shown | renders basic rich text / plain | renders every level |

**Coming in planned work, built at the right level from the start:** unit
video questions and feedback (Question), number-answer and picture
questions (Question), Canvas import shared passages (Question) and fill in the blank
(Question, with the blank as a special node), grader comments (Short), lab
assignment notes (Full), hand-in instructions (Full), hints (Question),
game-mode text teachers write, if any (Short).

**Question pictures, one format** (agreed with the number-and-picture plan,
`docs/number-and-picture-questions-design.md` Part 2, built first in P1):
a picture in a question, choice or explanation is always a
`question_pictures` row (its private bucket, signed links, explanation
pictures only after answering, the freeze rule). Rich text only points at
it: the editor's picture node at Question and Short level stores the row
id, never a URL, and the server turns ids into signed links when it
renders. P1's `[[picture:<id>]]` markers become these nodes when the text
becomes rich. The general file storage in §3 is for everything else
(resources, instructions, syllabus) and reuses P1's upload, shrinking,
dedupe and storage-meter code; the per-teacher meter counts both.

**Moving existing plain text over:** stored plain text is turned into rich
text the first time it's shown or edited, by escaping it and keeping line
breaks; nothing changes how it looks and nothing about scoring changes
(answer checking never reads the rich text). Choices keep their ids and
right answers. Canvas-imported questions, which came in as plain text,
keep working; a re-import can then bring their formatting, pictures and
tables (fewer questions left behind).

**Where rich text has to work besides the page:** printed tests and answer
keys, the student test screen in secure mode (pictures and math load before
the clock starts; nothing opens a new window), phone width, screen readers
(math read aloud, tables with headers), and plain-text versions for CSV,
emails and Canvas sync (formatting dropped, math as its LaTeX).

**Keeping it standard:** a unit test lists every database column holding
teacher-written, student-facing text and fails if one is added without a
level, and the review checklist in `docs/how-we-work.md` asks "does any new
student-facing text use the editor?".

## 2. Embeds: allowlisted, stored as data, never raw HTML

An embed is stored as `{provider, id or url, title, aspect, start/end}`, not
as a pasted `<iframe>`. STEMwise builds the iframe itself, sandboxed, from a
template for that provider. Teachers paste either a link or the embed code;
STEMwise reads which provider it is.

Starting allowlist (each with its own URL pattern and template):
- Video: YouTube (privacy-enhanced domain), Vimeo, Loom, Google Drive video.
- Google: Docs, Slides, Sheets, Forms, Drawings, Drive file preview.
- Microsoft: OneDrive / Office for the web viewers.
- Science and math: PhET, Desmos, GeoGebra.
- Other teaching tools: Padlet, Canva designs, Quizlet sets, Flip,
  Nearpod/Pear Deck student links only if their embed pages allow it.

Anything else (unknown host, or a provider that refuses embedding): shown as
a **link card** ("Opens in a new tab: example.com") instead of an iframe.
Adding a host to the allowlist is a code change with review, never a
teacher setting. Every allowlisted host is added to the app's frame-src
policy. Each embed has a "Can't see it? Open it in a new tab" link under it.

## 3. Files and pictures: stored in STEMwise

- A private Storage bucket per school year's class content, signed links
  that expire, readable only by the class's teachers and enrolled students
  (same checks as the item they belong to).
- Uploads go straight from the browser to Storage with resumable uploads
  (no file through Vercel). Same file uploaded twice is stored once (hash).
- Limits: pictures shrunk in the browser to a sensible size before upload;
  other files up to 100 MB; videos see §5. A per-teacher storage meter on
  class settings ("2.1 GB used").
- Allowed types: pictures, PDF, Office and Google-exported documents, text,
  audio, video, zip. Everything is served as a download or in a viewer,
  never run. PDFs open in the browser's viewer; Office files offer
  download (and a preview where the browser can).
- Copying a class to next school year shares the same stored files; a file
  is deleted only when nothing uses it any more.

## 4. Resources

- **Resource is a kind of item in a unit**, next to Skill, Practice,
  Assessment, Lab and Video, ordered with drag and drop. No grade, no due
  date. The teacher's title says what it is.
- **One page per resource.** Teacher: the editor, full width, with title,
  "Resource · Draft / Visible", saved pill, and who can see it. Draft by
  default; "Show to students" makes it visible to every period (per-period
  timing is a later step). Student: the same content, read-only, with an
  automatic table of contents for long resources (from headings), prints
  cleanly, reads well on a phone.
- **Linked to other items, one copy.** A resource can be attached to a
  practice ("Stuck? Review: Molar mass notes"), an assessment's start screen
  ("Study first: Unit 5 study guide"), a lab, and a video, and shows on
  student Home's "what's due next" beside the item. Editing it once updates
  every place it shows.
- **Class-wide resources** (supply list, lab safety contract) are pinned at
  the top of the class home page.
- **Syllabus tab** on every class. Written in the same editor. Blocks filled
  in by STEMwise, never typed twice: grade categories and weights, the late
  and missing work policy, and optionally the list of units; they update
  when class settings change. Prints / saves as PDF.
- Copy to next school year: resources, links between items, pinned ones and
  the syllabus copy; visibility resets to draft.
- Search inside the class ("Find in this class") covers resource text.
- **Later:** show starting on a date per period, "Mark as read" for students
  and "22 of 30 opened" for the teacher (never graded).
- **Avoid:** a separate Pages area, nested folders, a Canvas-style front
  page, making students search.

## 5. Videos stored in STEMwise

Needed because teachers leaving Canvas will have videos that only live there
(Canvas's own media recordings, which are inside the export, and Canvas
Studio videos, which are not). Also closes the roadmap item "Upload video
files to a unit video".

- A teacher can upload a video wherever a video goes: in a resource, or as a
  unit Video item (which then works with questions like a YouTube one).
- Phone recordings (.mov, HEVC) and large files must play in every school
  browser, so uploads are turned into a standard streaming copy with
  captions. **Decision for Nic before building this part (costs money):**
  a managed video service (for example Mux or Cloudflare Stream; pay per
  minute stored and watched) or our own storage with plain MP4 files
  (cheaper, but some uploads won't play everywhere and long videos load
  slowly on school Wi-Fi). Recommended: a managed service (Mux, basic tier).
- Cost estimate (prices checked 2026-12-18; per teacher: 1,000 min stored,
  150 students watching 15,000 min a month). At 50 teachers (50,000 min
  stored, 750,000 min watched a month): Mux about $640/month at list
  prices, or $500/month on its Scale plan ($1,000 of credit); Cloudflare
  Stream about $1,000/month; plain Supabase storage about $190-510/month if
  files are already compressed, several times that for raw phone videos.
- Captions: generated automatically where the service offers it; the
  teacher can upload a .vtt/.srt file and edit them.

## 6. Importing pages and files from Canvas

Adds to the existing import (Units → + New → Import a Canvas course). Phase 1
uploads only questions and settings; this adds the content the teacher ticks.

**Review step**
- Each module's pages appear as resources in its unit, in module order,
  ticked. Pages not in any module start unticked, under "Not in a module",
  each with "Put in unit…" (or "Pin to the class").
- The Canvas front page becomes a pinned class resource (unticked if it's
  only links to modules). The Canvas syllabus fills the Syllabus tab.
- Files: those any imported page, question or assignment uses are ticked.
  Files nothing uses are listed by their Canvas folder, ticked, and arrive
  in a "Files" resource in the unit their module points to, or a pinned
  "Class files" resource. A "Leave out files nothing uses" switch, and a
  total size ("1.4 GB to upload") before Import.
- Canvas assignments (file upload, text entry) come over as resources
  holding their instructions, marked "Needs a hand-in" in the report, and
  become photo hand-in items once that feature is live.
- Discussions and announcements: listed in the report, with their text
  available to copy into a resource.

**Upload**
- Still from the browser: only ticked pages and the files they use. Each
  file goes straight to Storage (resumable, so a dropped connection
  continues); the progress shows files done, size done, and time left, and
  the teacher can keep the tab open in the background. Page HTML goes
  through the same sanitizer as the editor.

**Converting what's in a page**
- `$IMS-CC-FILEBASE$` file links and pictures → the uploaded STEMwise copy.
- `$WIKI_REFERENCE$`, `$CANVAS_OBJECT_REFERENCE$` and
  `$CANVAS_COURSE_REFERENCE$` links → the STEMwise item made from that
  Canvas item (button link). Links to something not imported → plain text
  plus a report line; never a link to Canvas.
- Iframes and embeds → the matching allowlisted embed (§2); otherwise a link
  card, listed in the report.
- Canvas equation images (equation editor) → editable math (LaTeX in the
  image's data). MathML → math.
- Canvas media recordings in the export (`web_resources/Uploaded Media`,
  media comment links) → uploaded STEMwise videos.
- **Canvas Studio videos** are not in any export: each one becomes a
  "Video needed" placeholder in the page, showing the title Canvas gave it.
  The report lists them with how to download each from Studio (if the
  school allows downloads) and a drop zone that matches dropped files to
  placeholders by name. YouTube-linked Studio videos become YouTube embeds.
- Styles: headings, tables, lists, colors in the palette, alignment kept;
  fonts, sizes and layout tricks dropped.

**Report** adds: pages, files and videos imported; placeholders still
needing a video; embeds turned into links; links that pointed at things not
brought over. Each line links to the STEMwise spot to fix it.

Re-importing finds pages and files already brought over (by Canvas id) and
offers only new or changed ones, as for questions.

## 7. Security and privacy

- Sanitizer stays the gate: allowlisted tags and attributes only; no
  inline styles except the palette classes; no event handlers; links
  http(s)/mailto and STEMwise item links only.
- Embeds only from the allowlist, sandboxed, built from templates.
- Files served with download headers and the right type; SVG and HTML files
  served as downloads only, never inline.
- Every file and picture readable only by people who can see the item it
  belongs to; tests run as another teacher, a student in another class,
  and a signed-out visitor, and fail closed.
- Upload quotas per teacher; zip bomb and size checks unchanged.

## 8. Open questions for Nic

1. Video hosting (§5): managed service (recommended) or plain storage.
   **Deferred (Nic, 2026-12-18):** a decision for school/district leadership,
   not Nic. It is a **blocker before teachers officially move from Canvas**
   to STEMwise. R1-R5 go ahead; R6 waits.
2. Storage limit per teacher, once other schools join (suggest starting at
   10 GB, raised on request).
