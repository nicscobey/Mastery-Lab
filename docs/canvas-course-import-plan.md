# Importing whole courses from Canvas: plan (draft 2026-12-11, for review)

**Phase 1 is built** (branch `canvas-course-import`, 2026-12-17). What it does
differently from this plan is in §7.1; the answers from a real course are in
§8. Review: `docs/review/canvas-course-import.md`.

Goal: a teacher moves an entire Canvas course into STEMwise in about
**10 minutes of their own time**: pick the course, review what STEMwise
proposes, click Import. Everything that can come over does; everything that
can't is listed with the reason and a link back to it in Canvas.

STEMwise must work for any school's Canvas, not one school.

Related: `docs/canvas-integration-design.md` (LTI 1.3: accounts, rosters,
grade sync). This plan is about **content**, and is separate from it.

---

## 1. Where the content comes from

| Source | What it gives | Setup needed | Role |
|---|---|---|---|
| **Course export file (.imscc, Common Cartridge)** | Modules (order), pages, assignments, files, classic quizzes and question banks, New Quizzes and item banks (as QTI 1.2 XML) | None: any teacher can export their own course from Settings → Export Course Content | **Main path (phase 1)** |
| **Single quiz QTI export (.zip)** | One quiz's questions | None | Fallback when New Quizzes are missing from a course export |
| **Canvas REST API** (teacher token or school OAuth key) | Everything above, plus triggering the export for the teacher, New Quizzes items API, due dates, sections | A token (if the school allows them) or a developer key from the Canvas admin | **Phase 3: "Connect Canvas", no download/upload** |
| **Canvas Studio** (video and video quizzes) | Videos are embedded as LTI links, not inside the course export | Studio access; downloads only for original uploads | **Phase 4, partly manual** |

Notes from Canvas's own documentation (checked 2026-12-11):
- Course exports now include New Quizzes and their item banks as QTI/XML
  files (`non_cc_assessments`), released mid-2024. Some teachers still
  report New Quizzes missing, so the importer must detect "this course has
  New Quizzes but none are in the file" and ask for single-quiz QTI exports.
- QTI exports use QTI 1.2 with Canvas extensions, for both quiz engines.
- The New Quizzes REST API can list quiz items; item-bank items are
  read-only through it.
- Exports never include grades, submissions or student activity. STEMwise
  doesn't import those (privacy, and a new school year starts fresh).

## 2. What maps to what

| Canvas | STEMwise | Notes |
|---|---|---|
| Course | Class | Name, subject guess (roadmap), school year |
| Sections | Periods | Phase 3 (API); rosters come from LTI, not import |
| Modules (in order) | Units (in order) | Module headers/text become unit notes |
| Module items | Items in the unit, same order | |
| Pages | Resources (roadmap item 7) | Rich text cleaned by the sanitizer; Canvas links rewritten (§4) |
| Files | Resource attachments | Images inside pages/questions are re-hosted |
| Classic question banks / New Quizzes item banks | **Skills** (one bank → one skill, teacher can merge/rename) | Easy/Hard banks later (balancing-equations doc §3.4) |
| Classic quizzes / New Quizzes | **Assessments** (drafts) | Questions picked from the skills above; "random N from a bank" → random block |
| Practice-style quizzes (unlimited attempts, ungraded) | **Practice** (teacher confirms) | Heuristic + teacher choice |
| Assignments (upload/text entry) | "Canvas assignment" placeholder resource | STEMwise doesn't take file submissions; listed in the report |
| Discussions | Not imported | Listed in the report |
| Announcements | Drafts of class news, unticked at first | Title, words, pictures and files, for the class's open periods. Never posted by the import. The file has no dates or comments (§2.2) |
| Rubrics | The class's list of rubrics | On a hand-in only when the file links them; otherwise the teacher picks (§2.2) |
| Outcomes | Not imported (later) | Outcomes could seed skill names |
| Due dates | **Not copied**; the import offers "Plan dates later" | A new school year; due-day rules do it in one click (due-days design) |
| Studio video quizzes | Video resource + checkpoints (new feature, phase 4) | §6 |

### 2.1 Question types

| Canvas type | STEMwise | Phase |
|---|---|---|
| Multiple choice, true/false | Multiple choice | 1 |
| Multiple answers | All that apply: designed in `docs/canvas-import-phase-2-design.md` (K2) | 2 |
| Numerical, formula (randomized numbers) | Numeric answer (planned first, assessments decision 7) | 2 |
| Matching, ordering, categorization | Imported as "needs a new type" drafts, held out of practice | 2+ |
| Fill in the blank, multiple dropdowns | Fill in the blanks: designed in `docs/canvas-import-phase-2-design.md` (K3, K4) | 2 |
| Essay, file upload, hot spot | Not auto-graded in STEMwise; listed | — |
| Stimulus (passage + questions) | Shared passage: designed in `docs/canvas-import-phase-2-design.md` (K5, K6) | 2 |
| More than 6 choices | Up to 20 choices: designed in `docs/canvas-import-phase-2-design.md` (K1) | 2 |
Feedback/explanations, images and LaTeX/MathML come over where present.

### 2.2 Rubrics and announcements

Built 2026-12-24 (migration 20270710120000; `lib/canvas-course/rubrics.ts`).

- **Rubrics** come from `course_settings/rubrics.xml`. A criterion is a row, a
  rating is a level, and "range" criteria keep their ranges ("5 to more than 3"
  becomes 4 to 5). Copies that say the same thing come over once.
- What fits another way: written comments or a single rating become a row of
  points; rows with no points that count become a row for comments; a rubric with
  no points at all is for feedback. Past 20 rows or 8 levels, the rest stays
  behind and the review says so.
- **On work:** a hand-in gets the rubric Canvas scored it with. The rubric sets
  the score only when its total is what the hand-in is worth. When they differ,
  it's for feedback and the report asks the teacher to check. When Canvas had no
  points, the rubric's are used. Quizzes, video lessons and resources are listed
  for the teacher instead.
- **Announcements** are a `topicMeta` file and a topic file with the words. Each
  ticked one becomes a class news draft, newest first. Links to things that came
  over open them; links into Canvas keep only their words.
- **Again:** importing the course again makes neither twice, and never changes
  one the teacher edited.

## 3. The teacher's experience

**Class settings → Import from Canvas** (also offered when a class is new
and empty). Three steps on one page:

1. **Get your course.** Two choices:
   - *Upload a course export* (phase 1): short instructions with pictures
     (Canvas → Settings → Export Course Content → Course → Create Export →
     download the .imscc), then drop the file. Up to 500 MB.
   - *Connect Canvas* (phase 3): pick the course from a list; STEMwise
     starts the export and downloads it itself.
2. **Review.** A tree of what was found, by unit, with counts and icons:
   "Unit 3: Stoichiometry — 4 pages, 2 quizzes (24 questions), 1 bank →
   skill 'Mole ratios' (18 questions)". For each item: Import / Skip, and
   for banks: which skill (new, existing, merge). Warnings inline ("3
   matching questions can't be imported yet"). Sensible defaults so most
   teachers just scroll and click Import.
3. **Import.** Runs in the background with progress ("Importing 212
   questions… 140 done"); the teacher can leave the page. Ends with a
   **report**: imported, skipped, needs attention — each with a link to the
   STEMwise item and, for what didn't come over, the Canvas item.

Nothing is assigned to students by the import. Every assessment and
practice arrives as a draft, ready for the Assign step.

Re-importing the same course later finds what already came over (by Canvas
id) and offers only new or changed items.

## 4. How it works (technical)

- **Upload:** straight to a private Supabase Storage bucket with a signed
  upload URL (no file through Vercel), per teacher, deleted 7 days after
  the import ends.
- **Processing:** a background job, not a web request (Vercel functions
  time out). Options: a Supabase Edge Function per step with a jobs table,
  or a small queue (e.g. Inngest/Trigger.dev). Each step is resumable and
  idempotent.
- **Unpacking safely:** zip size and entry-count limits (zip bombs), no
  paths outside the folder, XML parsed with external entities and DTDs
  off (XXE), file-type allowlist, per-teacher storage quota.
- **Parsing:** `imsmanifest.xml` → modules and resources; Canvas's
  `course_settings/*.xml` for module order; QTI 1.2 (+ Canvas extensions)
  for classic and New Quizzes, including `$IMS-CC-FILEBASE$` references.
- **Staging:** `import_jobs` and `import_items` (source type, Canvas id,
  proposed target, status: proposed / skipped / imported / failed / needs
  attention, message). The review screen edits these rows; the final
  Import creates real rows in small transactions, recording the Canvas id
  on each new row for re-imports.
- **HTML:** every page and question passes through the same sanitizer as
  the rich-text editor; images re-hosted in STEMwise storage; links to
  other imported Canvas items rewritten to the STEMwise item; other Canvas
  links kept and marked.
- **Answer keys** go straight into the teacher-only key tables, never into
  anything students can read.
- **Tests:** a set of real (anonymized) course exports — classic only, New
  Quizzes only, mixed, with banks, images, LaTeX — as fixtures; the parser
  and mapper are unit-tested without the database.

## 5. Making it less work: skills

The step that most needs a teacher's judgment is turning Canvas questions
into **skills**. Defaults, in order:
1. A bank becomes a skill.
2. Questions not in a bank group by the quiz they're in, and quizzes by
   module.
3. Optional **"Suggest skills"**: STEMwise proposes groupings from the
   question text (an AI call on question text only, no student data), the
   teacher accepts or edits. Off unless the teacher clicks it.

Every proposed skill shows its question count and whether it reaches the
10 needed for practice.

## 6. Video quizzes (Canvas Studio) — phase 4

**Built 2026-12-23:** each Studio video becomes a video lesson that needs its
video (`docs/review/question-types.md`, part 11). Still open: its questions and
their times. The lesson already takes timed questions (`add_video_question`), so
what's missing is a way to get them out of Studio.

- Studio media sits outside the course export (embedded as LTI links), so
  the importer finds the embeds and lists them.
- Videos the teacher uploaded can be downloaded from Studio (with
  captions); YouTube-linked ones can't, but the YouTube link itself can be
  kept.
- STEMwise needs a **video with checkpoints** feature first (questions at
  timestamps, answered as practice or graded). Then the import brings the
  video (or link), captions, and the quiz's questions at their timestamps,
  if Studio's API gives them; otherwise the teacher re-adds checkpoints
  with the questions already imported.
- To confirm with the school: is Studio's API available to teachers?

## 7. Phases (each ships on its own)

| Phase | What | Depends on |
|---|---|---|
| 1 | Upload .imscc; modules → units; banks → skills; MC/TF questions; quizzes → assessment drafts; practice-style quizzes → practice; report | Resources (roadmap 7) for pages, or pages listed only |
| 2 | Pages and files as resources; images; multiple answers, numeric, stimulus groups; matching/ordering held as drafts | Resources; new question types |
| 3 | Connect Canvas (API export, no file); sections → periods; offer due-day planning after import | Canvas admin key or tokens; LTI work |
| 4 | Studio video quizzes | Video checkpoints feature |

Phase 2's pages and files part is designed in `docs/resources-design.md`
§6 (queued as R5). Nic's rule: students won't use Canvas at all, so nothing
imported may link back to Canvas.

### 7.1 Phase 1 as built (2026-12-17)

- **Less is uploaded.** The browser picks the questions and settings out of
  the export and uploads only those. The teacher's 155 MB file became 1.3 MB.
  Pictures, videos, documents and page text never leave their computer.
- **The upload is deleted as soon as it's read,** not after 7 days. The copy of
  the questions waiting for review is cleared when the import ends.
- **Practice or assessment?** Unlimited tries, no time limit and no access
  code suggests practice. The plan said "ungraded", but every quiz in the
  real course had points.
- **Small banks can be combined** in one click, with Undo (see §8, question 6).
- **The job** runs on the server after the page's request ends, signed in as
  the teacher, and picks up where it stopped if it's cut off. No new service.
- **Pages** are listed in the report with links to Canvas.

### 7.2 What phase 2 should bring first

From the real course, by how many questions each would add. Re-run on
2026-12-19 after number answers (N3, branch `canvas-number-answers`): 1,902
questions came over (1,664 before), 238 of them number questions. Re-run
again after pictures (P2, branch `canvas-question-pictures`): **2,115**
questions come over, 271 of them number questions. 213 of them have
pictures (392 picture files, all in the export, all PNG or JPEG).

Re-run on 2026-12-20 after the K batches (K1–K4 more choices, All that
apply and fill in the blanks; K6 passages, branch `canvas-passages`):
**2,257** different questions come over: 2,115 after P2, 2,142 after K1
and K2, 2,226 after K4, 2,257 after K6.
K6 adds 31 questions in 10 passages. 8 of those passages have some
questions left behind (mostly essays). 6 blocks of text without a question
are counted and stay behind. Reading and planning the file took about
1.3–1.8 s on this computer.

| What | Questions left behind today |
|---|---|
| Number answers | 284 |
| Pictures in multiple choice and true/false | 181 |
| Fill in the blank (designed: `docs/canvas-import-phase-2-design.md`) | 85 |
| Hot spot (click the picture) | 74 |
| Shared passage with multiple choice or true/false (designed: `docs/canvas-import-phase-2-design.md`) | 40 |

| ~~Number answers~~ **Done (N3).** All 284 were read; 271 come over now. The other 13: 9 have a picture that isn't in the export (counted in the next row), and 4 go with a passage. | 0 |
| ~~Pictures in multiple choice, true/false and number questions~~ **Done (P2).** 213 of the 223 come over. 9 have a picture that isn't a file in the export (a link to another website or to Canvas); 1 has two pictures in one choice. | 10 |
| Fill in the blank | 85 |
| Hot spot (click the picture) | 74 |
| ~~Shared passage with multiple choice, true/false or a number question~~ **Done (K6).** 31 come over with their passages (10 passages). The other 14 go with a passage that is only a video, so they stay behind. | 14 |
| Essay | 37 |
| Matching | 27 |
| Multiple answers (designed: `docs/canvas-import-phase-2-design.md`) | 17 |
| More than 6 choices (designed: `docs/canvas-import-phase-2-design.md`) | 10 |

## 8. Open questions

1. **A real export to design against.** The most useful next step: export
   one real course (Settings → Export Course Content → Course) and share
   the .imscc, so the parser is built and tested on real data.
2. ~~Which question types do you actually use in Canvas, and how many
   questions are in banks vs. only inside quizzes?~~ **Answered from the real
   export (2026-12-17).** It's almost all banks: 2,278 questions in 298 banks,
   and 161 typed into quizzes. All 86 quizzes are New Quizzes.

   | Type | In banks | Only in quizzes |
   |---|---|---|
   | Multiple choice | 1,805 | 79 |
   | Number answer | 279 | 5 |
   | Fill in the blank | 80 | 5 |
   | Hot spot | 71 | 3 |
   | Matching | 19 | 8 |
   | Multiple answers | 14 | 3 |
   | True/false | 10 | 1 |
   | Essay | 0 | 37 |
   | Text only (not a question) | 0 | 18 |
   | Ordering, categorization | 0 | 2 |

3. Does your school's Canvas allow teacher access tokens, or would the
   Canvas admin need to add a developer key (for phase 3)?
4. ~~Should pages wait for Resources (roadmap 7)?~~ **Answered (2026-12-17):**
   the report lists them, with links. The real course has 86 pages, 63 of them
   in a module.
5. Is "Suggest skills" (AI on question text) acceptable for your school?
6. **Answered by Nic, 2026-12-17: no, keep combining as a choice, as built.**
   **Should small banks be combined from the start?** (New, 2026-12-17.) Only
   59 of the real course's 298 banks have 10 questions that can come over, so
   only 12 of its 57 practices can be assigned right after the import. With
   "Combine the small skills in each unit" it's 45. Recommended: keep it as a
   choice, as now. Combining is quick to do on the review page, but hard to
   undo once students have practiced, and results then show one broad skill.
7. **Answered by Nic, 2026-12-19:**
   - The import is for any teacher's course, so it handles every form
     Canvas writes, not just one course's.
   - Students don't use Canvas at all: nothing a student sees may link back
     to Canvas.
   - Tests give part points for multi-part questions; practice needs the
     whole question right.
