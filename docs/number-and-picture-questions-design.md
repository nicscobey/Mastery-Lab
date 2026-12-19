# Number answers and pictures in questions: design

Status: draft 2026-12-18, for Nic's review. Follows `docs/ux-principles.md`
(plain words, defaults, saved state, keyboard, phone width) and
`docs/how-we-work.md`. Never "master"/"mastery" on screen.

## Why

The Honors Chemistry export left 757 questions in Canvas. The two biggest
groups are **number answers (284)** and **questions with a picture (181)**:
about 465 more questions that could come over. Number answers are also the
first new type the assessments design promised (decision 7), and unit-video
questions need them too. Pictures are also what hot-spot questions (74)
will need later.

Today every STEMwise question is multiple choice: `question_responses.
selected_choice_id` is required, `question_answer_keys.correct_choice_id` is
required, and prompts and choices are plain text.

---

## Part 1. Number answers

### What a number answer is

A question where the student types a number. The teacher sets:

| Setting | Default | Options |
|---|---|---|
| Right answer | (required) | Any number, written plainly or in scientific notation (`6.02e23`, `6.02 × 10^23`) |
| How close counts | **Within 1%** | Exactly · Within ± an amount · Within a % · Between two numbers |
| Other right answers | none | "+ Also accept another answer" (Canvas allows several) |
| Significant figures | **Don't check** | "Must have N" (N prefilled from how the teacher wrote the right answer) |
| Units | **Not asked** | "Students type units": the unit (e.g. `g`) plus other spellings to accept (`grams`, `gram`), case rules from the unit itself (`mL` ≠ `ML`) |
| Explanation | none | Same as multiple choice |

"How close counts" is checked first, on the number. Sig figs and units are
only judged once the number is right (the titration lab's rule).

**Right or wrong, never partial (v1).** Number right but sig figs or units
off = wrong, with a specific hint. This matches multiple choice, keeps skill
status simple, and keeps grading in one place. Partial credit is a later
roadmap idea.

### Teacher: writing one

In the question editor, above the choices: **Answer type: Multiple choice |
Number** (a two-button switch; Multiple choice stays the default). Picking
Number swaps the choices area for:

```
Right answer   [ 0.250        ]  ✓ reads as 0.250 (3 significant figures)
How close      ( Within 1% ▾ )   accepts 0.2475 to 0.2525
               + Also accept another answer
Sig figs       ( Don't check ▾ )   [Must have 3]
Units          ( Not asked ▾ )     [Students type units: M   also accept: mol/L, M  ]
Try it         [ 0.25 M     ]  → ✓ Right   (a live check box, nothing saved)
```

- The "accepts … to …" line always shows the real window, so a teacher sees
  what "1%" means for their number.
- **Try it** runs the exact same check students get, so the teacher can try
  `0.25`, `2.5e-1`, `.250 m` and see ✓ or the hint a student would see.
- Switching type on a question that has choices asks first ("This removes
  the 4 choices"), and is impossible once the question has been answered by
  a student (same freeze rule as choices, I6: make a revised copy instead).
- Question bank lists show a small "Number" tag next to the prompt.

### Student: answering one

```
What is the molarity of the solution?

[ 0.250      ] × 10^ [   ]   [ M    ]      ← units box only when asked
You entered: 0.250 M
[ Check answer ]
```

- One answer box (`inputmode="decimal"`), an optional "× 10^" exponent box
  (both shown always; the exponent box can stay empty), and a units box only
  when the teacher asked for units. On a phone they stack.
- STEMwise also reads `6.02e23`, `6.02E23`, `6.02x10^23`, `6.02*10^23`,
  `6.02 × 10²³`, a leading `.5`, a minus sign, and commas only as thousands
  groups (`1,250`). Units typed into the number box (`0.250 M`) are split off.
- **"You entered: 6.02 × 10²³ g"** under the boxes shows how STEMwise read
  it, before checking. If it can't read it: "STEMwise can't read that as a
  number. Try 0.025 or 2.5 × 10^-2." This is never counted as a try.
- The student calculator (already built) stays available as now.
- **Feedback in practice** (one hint, the first thing that's off):
  - Number off: "Not quite." (+ explanation, as multiple choice does now)
  - Number right, sig figs off: "Your number is right. Check your
    significant figures." Counts as wrong.
  - Number and sig figs right, units missing or wrong: "Your number is
    right. Check your units." Counts as wrong.
  - After a wrong answer the right answer is shown the same way multiple
    choice shows it today: "The answer: 0.250 M".
- **Assessments:** answers save as they're typed (as choices do now), with
  the same "✓ Saved" state. No hints until scores are shown; then the
  review shows the student's answer, the right answer and which part was off.
- **Teacher views of student answers** (attempt detail, results): show what
  the student typed, ✓/✗, and the part that was off. "Most common wrong
  answer" groups answers by value (so `0.25` and `2.5e-1` are one group).
- **Print:** an answer line ("Answer: ________ units ____"). The answer key
  print shows the right answer and window.

### Checking (server, never the browser)

- The browser turns what the student typed into one plain form
  (`-?digits[.digits]e±digits` plus a unit string) and sends that. The
  database reads only that form (a strict pattern; anything else is
  refused), works out the value and sig figs itself, and compares with the
  key. A student who calls the database directly gets exactly the same
  result as one who uses the page, so nothing can be faked.
- Sig figs from the written number: leading zeros don't count; trailing
  zeros after a decimal point do; `1200` counts as 2 (write `1.200e3` or
  `1200.` for 4, which the hint says).
- Comparisons use exact decimals (Postgres `numeric`), not floating point,
  so `0.1 + 0.2` style errors can't make a right answer wrong.
- Answer keys live in a teacher-only table like `question_answer_keys`;
  students can't read them before or after answering except as the shown
  "The answer: …" text.

### Data (for Claude Code; names can change)

- `questions.answer_type text not null default 'choice' check in
  ('choice','number')`: every existing question stays `choice`.
- `question_number_keys` (one row per accepted answer): `question_id`,
  `position`, `value numeric`, `tolerance_kind` ('exact','absolute',
  'percent','range'), `tolerance numeric`, `low numeric`, `high numeric`
  (range), plus on the question's first row or a sibling table: `sig_figs
  int null`, `unit text null`, `unit_aliases text[]`. RLS exactly like
  `question_answer_keys`.
- `question_responses`: `selected_choice_id` becomes nullable; add
  `typed_answer text`, `typed_unit text`, `off_part text` ('number',
  'sig_figs','units', null); a check that exactly one of choice / typed is
  set, matching the question's type. `assessment_answers` gets the same
  columns (its `choice_id` is already nullable). Existing rows are read
  exactly as before.
- One SQL function `private.check_number_answer(question_id, typed, unit)`
  returns (is_correct, off_part); `submit_response`,
  `save_assessment_answer`, grading and (later) video answers all call it.
- Issued-question freeze (I6) covers the answer type and number key.

### Canvas import of number answers

Canvas "Numerical" questions (classic and New Quizzes) come over as Number
questions:

| Canvas | STEMwise |
|---|---|
| Exact answer (± margin) | Right answer, Within ± that amount (Exactly when margin is 0) |
| Margin as a percent (New Quizzes) | Within that % |
| Answer in a range | Between two numbers |
| Precision answer (N decimals or N significant digits) | Right answer, window = half of the last place ("rounds to"); **sig figs check stays off**, because Canvas didn't require students to write them |
| Several right answers | Several accepted answers |
| Formula (changing numbers) | Still stays in Canvas, listed (not in this plan) |

- Units and sig figs are never turned on by the import (Canvas has no such
  setting), so imported questions grade the way they did in Canvas.
- The exact XML each kind writes must be checked against the real export:
  the build first tallies the 284 number questions in Nic's file by answer
  form, and every form found is handled or listed with its reason.
- A number question whose answer can't be read stays behind with "Its right
  answer couldn't be read".

---

## Part 2. Pictures in questions

### What can have a picture

- The **question** (one or more pictures, where Canvas put them in the text).
- Each **answer choice** (a picture, with or without words).
- The **explanation**.

### Teacher

- In the question editor: **"Add picture"** (button, or paste/drag an image
  into the question box). The picture appears where the cursor was, as a
  block between paragraphs. Each picture shows a small toolbar: Describe it
  (alt text), Replace, Remove, Move up/down.
- Choices get a small picture button; a choice can be a picture with no
  words.
- **Alt text** ("Describe the picture for students who can't see it"):
  optional but nudged: a quiet "No description yet" tag in the editor and
  in the bank list filter "Pictures without a description".
- Accepted: PNG, JPEG, GIF (first frame), WebP, up to 10 MB in. STEMwise
  shrinks it in the browser before uploading: longest side 1600 px, WebP
  (JPEG on old Safari), aiming under 300 KB. SVG is refused (it can carry
  scripts) with "Save it as PNG and try again".
- While a picture uploads: a grey box the picture's size with "Uploading…";
  the question shows "Not saved yet" until it's done. Failure: "That
  picture didn't upload. Check your connection and try again", with Retry.

### Student

- Pictures show at their real proportions (width and height are stored, so
  the page doesn't jump while they load), full width of the question area
  at most, with a tap/click to see it larger (Esc closes).
- Alt text is read by screen readers; if none, "Picture in the question".
- Loading: grey box with the picture's shape, then the picture. If it fails:
  "This picture didn't load. Reload the page." (and the teacher's Needs
  attention gets nothing; it's a connection issue).
- Print: pictures print at up to half a page wide.

### Storage and safety

- A **private** Supabase Storage bucket `question-pictures`, path
  `<teacher_id>/<random uuid>.webp`. Teachers write only their own folder.
- Students and teachers get **signed links** made on the server when a page
  shows the question (valid for a few hours, long enough for a homework
  session). The picture file name is random, so a link reveals nothing.
- Explanation pictures get their link only once the explanation is shown
  (after answering), so they can't give away the answer.
- `question_pictures` table: `question_id`, `place` ('prompt','choice',
  'explanation'), `choice_id null`, `position`, `path`, `width`, `height`,
  `alt text`, `bytes`. RLS: whoever can read the question can read its
  picture rows, except explanation rows (teacher, or after answering).
- In the prompt text, a picture's spot is a marker line holding the
  picture row's id (`[[picture:<id>]]`) that the editor and the student view
  draw as the picture, never as text. **This is the one picture format for
  questions:** the picture is always a `question_pictures` row (storage,
  signed links, explanation gating, freeze), and the text only points at it
  by id. When question text becomes rich text (`docs/resources-design.md`
  §1a, batch R1b), each marker becomes the editor's picture node with the
  same id; no file moves and no row changes.
- Pictures join the issued-question freeze (I6). Copying a question or a
  class to the next year reuses the same file (no copy); a file is deleted
  only when no question row points at it any more.
- Per-teacher storage limit (e.g. 1 GB) with a plain message when reached.

### Canvas import of pictures

- The browser already keeps the whole export on the teacher's computer and
  uploads only the questions. Now, after the server reads the questions,
  it tells the review page which picture files the importable questions
  use. **During the review step**, the browser takes just those pictures
  out of the export, shrinks them as above and uploads them, with its own
  line: "Pictures: 212 of 240 ready". The Import button waits for them
  ("Getting pictures ready…"), and nothing else waits.
- Canvas equation pictures keep turning into text as today; only real
  pictures are uploaded.
- Canvas `alt` text becomes the alt text. A picture whose file is missing
  from the export, or is too big or not an image: the question stays
  behind with "Its picture isn't in the export" / "Its picture couldn't be
  used", and the rest come over.
- Pictures in explanations now come over too (today the explanation is
  dropped with a note).
- If the teacher closes the page before the pictures are uploaded, the
  import doesn't start; when they come back it asks for the file again
  ("Choose the same Canvas file to finish getting the pictures").
- Pictures in **number** questions come over too, so the two parts together
  bring over number questions with pictures.

---

## Part 3. Unit videos

Video questions (V2, local branch `unit-video-questions` on Nic's Mac) get
the Number answer type with the same editor, the same student boxes and the
same server check. Tries, "Not quite", rewatch and scoring work exactly as
for multiple choice; the "Most common wrong answer" on Results groups
number answers by value. Pictures in video questions come for free if the
video editor reuses the question editor (it should).

## Not in this plan (listed in the roadmap)

Partial credit for sig figs/units; formula questions with changing numbers;
fill in the blank (85), hot spot (74, needs pictures first), shared passages
(40); uploading pictures to pages/resources.
