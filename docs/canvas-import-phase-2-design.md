# Canvas import phase 2: more question kinds (design)

Status: 2026-12-19. Part points decided by Nic; the rest uses the
recommended defaults. Covers steps 1 to 3 of the
phase 2 order: **(1) multiple answers and more than 6 choices, (2) fill in
the blank, (3) shared passages.** Follows `docs/ux-principles.md` and
`docs/how-we-work.md`. Never "master"/"mastery" on screen.

Builds on two other plans and needs both built first:
- `docs/number-and-picture-questions-design.md` (batches N1–N3, P1–P2):
  the "answer type" switch, the typed-answer box and the server-side
  number check.
- `docs/resources-design.md` §1a (batches R1, R1b): **the base standard
  that any text a teacher writes for students uses the one rich-text
  editor**, at the Full, Question or Short level.

## Rich text in these question kinds (the base standard)

| What | Level |
|---|---|
| Question text, including the sentence with blanks | Question |
| Explanations and feedback | Question |
| Shared passages and text blocks | Question (tables, pictures, math, sub/superscript) |
| Answer choices, including All that apply | Short, one line |
| Dropdown options inside a blank | Plain text with the "x₂ / x²" helper (see below) |
| What a student types in a blank | Plain text (it's an answer, not formatting) |

- **A blank is a special piece of the question's rich text** (an editor
  node), not a text marker. It carries only its number; its answers live
  in the teacher-only key, never in the question text students receive.
- **Dropdown options stay plain** so the dropdown can be the phone's own
  picker, which is the easiest to use on a phone and with a screen reader.
  The "x₂ / x²" helper types real sub/superscript characters, so H₂O and
  cm³ still read right.
- Answer checking never reads rich text, as in R1b.
- **Pictures** anywhere in these kinds (question text with blanks,
  choices, explanations, passages) are always `question_pictures` rows
  (the pictures plan's storage, signed links and freeze rule), and the
  text points at them by id: `[[picture:<id>]]`, which the editor shows as
  its picture node with the same id. A passage's pictures are rows with
  place `passage` and the passage's id, readable by whoever can read the
  passage.

**Built for any teacher's course (Nic, Dec 19).** The counts below come
from Nic's Honors Chemistry export and are examples only. The import must
handle every form Canvas can write for these kinds (classic quizzes and New
Quizzes, banks and quizzes), not just the ones in that file.

**Ground rule from Nic (Dec 19): students don't use Canvas at all.**
Everything a student needs must be inside STEMwise. Nothing a student sees
may link back to Canvas. (The teacher's import report may still name the
Canvas item, so the teacher knows what to rebuild by hand.)

## What this brings over, from the real Honors Chemistry export

Counted from the actual file (2,439 question entries), Dec 19:

| Kind | In the file | What's special about it |
|---|---|---|
| Multiple answers ("select all that apply") | 17 | 3 to 6 choices each. Canvas gave part credit on every one. |
| Multiple choice with more than 6 choices | 14 entries (10 after repeats and pictures) | **All have exactly 7 choices.** |
| Fill in the blank | 85 | 80 in banks, 5 in quizzes. 41 have one blank, the rest 2 to 9 (one has 9). **16 are dropdowns** (pick from a list inside the sentence), 69 are typed. Of the 69 typed ones, **44 have only number answers** (mostly balancing coefficients like 4, 3, 2). Canvas gave part credit per blank. |
| Questions about a shared passage | 64 in 12 passages, all inside quizzes (none in banks) | 40 multiple choice, 4 number, 1 fill in the blank, 16 essay, 2 hot spot, 1 ordering. Two passages contain a table. No passage has a picture. |
| Text blocks that aren't a passage | 6 | Instructions between questions in a quiz. |

How Canvas checks typed blanks in this file:

| Canvas rule | Blanks | Meaning |
|---|---|---|
| Exact match | 133 | The answer must match exactly. Canvas treats capitals as different here. |
| Close enough | 19 | One typo allowed, capitals ignored ("hydroxide" accepts "hydroxid"). |
| Contains | 6 | Right if the student's answer contains the key word anywhere. |
| Dropdown | 16 questions | One right option in each list. |

Only 3 typed blanks accept more than one answer.

---

## Step 1. More choices, and "select all that apply"

### Up to 20 choices

Today a question has 2 to 6 choices, enforced in the editor, the test
builder, the database and the importers. Raise the limit to **20** everywhere
(Canvas has no small limit and other teachers' courses may use more than
Nic's 7; a list of 20 still works on a phone because choices stack). The
editor shows a quiet note past 10 ("Long lists are harder to read; most
questions use 4 or 5"). Choice letters go A to T. Nothing else changes:
existing questions read exactly as before.

### Multiple answers: what the teacher sees

The answer type switch from the number plan gets a third option:

**Answer type: One answer | All that apply | Number | Fill in the blanks**

("One answer" is today's multiple choice and stays the default.)

With **All that apply**, each choice has a tick box instead of a dot, and the
teacher ticks every right choice (at least one; leaving every box unticked
is not allowed, because "none of these" should be its own choice). Up to 20
choices, same as One answer. The bank list shows a small "All that apply"
tag.

### Multiple answers: what the student sees

- The question says **"Select all that apply."** in small text under the
  prompt (STEMwise adds it, so a teacher never has to remember to write it).
- Tick boxes instead of round buttons. "Check answer" works once at least
  one box is ticked.
- **Practice:** right only if exactly the right boxes are ticked.
  - Wrong: "Not quite." plus how far off: "You found 2 of the 3 right
    answers, and ticked 1 that isn't right." Then the right answers are
    shown the same way multiple choice shows its answer today ("The answers:
    A and C").
  - Skill status counts it like any other question: fully right or wrong.
- **Assessments:** see "Part points on tests" below.
- **Print:** square boxes instead of circles, and "Select all that apply."

### Part points on tests (Nic decided, Dec 19)

Canvas gave part credit on every multiple-answer and fill-in question in the
export. **Nic's choice: part points on tests, whole question in practice.**

- **Tests and quizzes (assessments):** part points.
  - All that apply: (right boxes ticked − wrong boxes ticked) ÷ number of
    right answers, never below 0, times the question's points. Ticking every
    box can't earn points.
  - Fill in the blanks: right blanks ÷ number of blanks, times the points.
- **Practice:** the whole question must be right. Skill status stays simple.
- Number answers keep their own rule (right or wrong; sig figs and units
  partial credit stays a later roadmap idea).


---

## Step 2. Fill in the blank

One question type covers typed blanks and dropdowns, so a single sentence can
mix them (Canvas allows that too).

### Teacher: writing one

Pick **Fill in the blanks** in the answer type switch. The question box gets
a button **"Add a blank"** (also: type two underscores `__` and STEMwise
offers to turn them into a blank). A blank shows in the question as a small
chip, `[ blank 1 ]`, in the place the student will type. Below the question,
one row per blank:

```
Blank 1   ( Typed ▾ )   Right answer [ hydroxide ]   + Also accept
          Checking: ( Spelling must be exact ▾ )   [ ] Capitals must match
Blank 2   ( Dropdown ▾ )  Options: [ ionic ✓ ] [ covalent ] [ metallic ]  + Add option
Try it    The correct name for Fe(OH)₂ is iron(II) [ hydroxid ].   → ✓ Right
```

- **Typed blank** settings:
  - Right answer, plus "+ Also accept" for other answers.
  - **Checking:** *Spelling must be exact* (default) · *Allow one typo* ·
    *Answer contains the word*. These are Canvas's three rules, in plain words.
  - **Capitals must match:** off by default, but STEMwise turns it on by
    itself when the right answer has a capital letter after the first letter
    (NaCl, CO₂, mL), because in chemistry `Co` and `CO` are different
    answers. The teacher can change it.
  - **Number blanks:** when every accepted answer is a plain number,
    STEMwise checks it as a number with the number plan's checker (so `4`,
    `4.0` and ` 4 ` are all right, exactly equal, no window). The row says
    "Checked as a number". 44 of the 69 typed Canvas questions are this kind.
- **Dropdown blank:** 2 to 20 options, one ticked as right. Options are
  shuffled for students unless the teacher turns shuffling off (same rule as
  choices: "All of the above" style options keep their order).
- Spaces at the start and end never matter, and two spaces count as one.
- **Try it** shows the question exactly as a student sees it and runs the
  same check the server runs.
- Up to 20 blanks per question.
- The bank list shows a "Fill in the blanks" tag.

### Student: answering one

- The blanks sit **inside the sentence**, as small text boxes (typed) or
  small menus (dropdown), each wide enough for its right answer plus a
  little (so the width doesn't give the answer away exactly: rounded up to
  a few set sizes).
- On a phone, a long sentence wraps normally with the boxes in place. Each
  box has a hidden label ("Blank 2 of 3") for screen readers. Tab moves
  between blanks; Enter checks.
- A number blank uses the number keyboard on phones.
- "Check answer" works once every blank has something in it.
- **Practice feedback:** "Not quite. 2 of 3 blanks are right." Each wrong
  blank gets a red outline, each right one a green tick. Then the right
  answers are shown inside the sentence. Skill status: right only if every
  blank is right.
- **Assessments:** saved as typed, with the usual "✓ Saved". Part points as
  above. The review after scores are shown marks each blank.
- **Teacher views:** what the student typed in each blank, ✓/✗ per blank.
  "Most common wrong answer" is shown per blank (typed answers grouped
  ignoring capitals and spaces).
- **Print:** each blank prints as a line (typed) or "(ionic / covalent /
  metallic)" (dropdown). The answer key prints the right answers in place.

### Checking (server, never the browser)

- The browser sends one text per blank. The database checks each blank
  itself against the teacher-only key, in one SQL function, so calling the
  database directly can't fake a right answer.
- "Allow one typo" uses Postgres's `levenshtein` (the `fuzzystrmatch`
  extension, available on Supabase), ignoring capitals as Canvas did.
- Number blanks call the number plan's `private.check_number_answer` logic
  (exact equality on `numeric`).
- Keys never reach a student before answering. After a wrong practice
  answer, only the shown right answers are revealed, as for multiple choice.

---

## Step 3. Shared passages

A **passage** is a reading, data table or scenario that several questions
use. It is written once and shown above (or beside) each of its questions.

### Where passages live

- A passage belongs to a **skill** (question bank), like questions do. Each
  question can point to one passage. Several questions can share it.
- A passage has a title (plain, for the teacher only, e.g. "Acetic acid")
  and a body written in the editor at the **Question level**: paragraphs,
  bold/italic, lists, **tables**, math, sub/superscripts, links, pictures
  and video clips.
- In an assessment, a passage can also stand by itself between questions
  as a **text block** (instructions, a scenario, "Part 2: Gases"). That's
  just a passage with no questions.

### Teacher

- In a skill's question list: **"+ New passage"**, then "+ Add a question
  about this passage". Questions with a passage are listed under it,
  indented, with the passage title as a header. An existing question can be
  moved under a passage, or out of it.
- In the test builder, picking a question that has a passage brings the
  passage in automatically, right before it, and keeps its questions
  together. Removing the last question of a passage asks whether to keep the
  passage as a text block.
- "+ Text block" in the test builder adds a passage with no questions.

### Student

- **Assessments:** the passage shows once, then its questions. On wide
  screens, when a passage is long (more than about a screenful), it sits in
  a left column that scrolls on its own while the questions are on the right,
  so students can see both. On phones it's above the questions, with a
  "Back to the passage" link on each of its questions.
  - Shuffling questions keeps a passage's questions together, right after
    their passage, in their own order (they often build on each other).
  - One-question-at-a-time tests show the passage on every one of its
    questions.
- **Practice:** a question with a passage shows the passage above it,
  every time (practice draws questions one at a time, so the passage is
  never assumed). Long passages are folded to a few lines with "Show the
  whole passage".
- **Print:** the passage prints once, followed by its questions.
- Tables in passages scroll sideways on a phone rather than squeeze.

### Safety and data

- Passages are stored and cleaned with the Question level's allowlist from
  R1 (one sanitizer for every level). No scripts, no Canvas links (see the
  import below).
- Students can read a passage only when they can read one of its questions
  (RLS follows the questions).
- The freeze rule (I6) covers passages: once any of its questions has been
  answered by a student, editing the passage makes a revised copy, so old
  answers keep showing the passage they were given.
- Copying a skill, a class or an assessment to next year copies its passages.

---

## Canvas import of all three

| Canvas | STEMwise |
|---|---|
| Multiple choice / true-false with 7 to 20 choices | One answer, all choices kept |
| More than 20 choices | Stays behind: "Has more than 20 answer choices" |
| Multiple answers | All that apply, with Canvas's right choices |
| Fill in multiple blanks, typed (Exact match) | Typed blank, exact spelling, **capitals must match** (as in Canvas). Number-only answers become number blanks. |
| Fill in multiple blanks, typed (Close enough) | Typed blank, allow one typo, capitals don't matter |
| Fill in multiple blanks, typed (Contains) | Typed blank, answer contains the word |
| Fill in multiple blanks, dropdown | Dropdown blank, Canvas's options and right option |
| Short answer (classic quizzes, one blank) | Same as a one-blank typed question |
| Multiple dropdowns (classic quizzes) | Dropdown blanks |
| Stimulus (New Quizzes) | A passage in the same skill as its questions, and placed in the assessment before its questions |
| Text-only question that isn't a stimulus | A text block in the assessment |

Details:

- **Where the blanks are.** New Quizzes writes each blank in the question
  text as `[blank id]` (for example `iron(II) [8e82c434-…]`) and lists the
  blanks' answers separately. The import replaces each `[id]` with a
  STEMwise blank, in place. A question where a blank id isn't found in the
  text (or the text has an id with no answer) stays behind: "Its blanks
  couldn't be read".
- **Underscore hints.** Some Canvas questions also show "_____ Al + _____
  O₂" in the text above the real blanks (the balancing questions do). Those
  are kept as text; the teacher can tidy them.
- **Passages in banks too.** Nic's passages are all inside quizzes, but New
  Quizzes item banks can hold stimuli as well; those become passages in
  the bank's skill the same way.
- **Passages and their questions.** A passage comes over if at least one of
  its questions does. Questions that can't come over yet (essay, hot spot,
  ordering) are listed as today, and the passage's note says "2 of its 8
  questions came over". The passage's Canvas title becomes its title.
- **No Canvas links for students.** Links inside a passage that point to
  Canvas (pages, files, quizzes) are turned into plain text, with a note in
  the report ("A link to a Canvas page was removed from the passage *Acetic
  acid*"). Links to other websites stay.
- **Formatting comes with them.** Question text, choices, explanations and
  passages keep their Canvas formatting (bold, sub/superscript, tables,
  math), cleaned to their level, instead of being flattened to plain text
  as phase 1 did. Canvas equation pictures become math.
- **Tables** in passages are kept (two passages have one). Pictures in
  passages come over once the pictures plan (P2) is built; until then a
  passage with a picture keeps its text and the report says the picture was
  left out. (The real course has none.)
- **Points and part credit.** Canvas points carry over. Part points as
  above.
- **Re-importing** finds passages by their Canvas id, like everything else.

## Not in this plan (roadmap)

Hot spot (74, after pictures), matching (27), essays into the grader (37),
ordering and categorization (2), pages as Resources (86), partial credit for
number answers' sig figs and units, "random N from a skill" that pulls a
whole passage group at once.
