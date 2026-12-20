# Review: pictures in questions (P1)

Branch `question-pictures`, from `canvas-number-answers` (N3), which is
from N2 and N1. Design: `docs/number-and-picture-questions-design.md`,
Part 2. Queue item P1.

## What it does

Teachers can put pictures in questions, and students see them everywhere
the question shows.

- **In the question editor** (Skills › a skill › New question, or Edit):
  - "Add picture" under the question and under the explanation. A picture
    can also be pasted or dragged into the text. It goes after the line
    the cursor is on, as its own block.
  - Each picture has "Describe it" (with a quiet "No description yet" tag
    until it has one), Replace, Remove, and Move up/down.
  - Each choice has a small "Picture" button. A choice can be a picture
    with no words.
  - The browser shrinks the picture before uploading: longest side
    1600 px, WebP (JPEG where the browser can't make WebP), aiming under
    300 KB. SVG is refused: "Save it as PNG and try again".
  - While a picture uploads it shows "Uploading…", and the Save buttons
    wait ("Not saved yet: a picture is still uploading…"). A failed upload
    says "Check your connection and try again", with Retry.
- **Where pictures show:**
  - the bank's question list;
  - practice (the card, the explanation after answering, the end-of-run
    list);
  - quizzes and tests (the paper and the review);
  - the student preview of a practice;
  - the teacher's page for one student's attempt;
  - print and its answer key.
- **How they show:**
  - Each picture keeps its shape while it loads, so nothing jumps.
  - It is never wider than the question.
  - A click or tap opens it larger; Esc closes it.
  - Its description is read out. With no description, it reads "Picture
    in the question" (or "in the choice", "in the explanation").
  - A picture that fails to load says "This picture didn't load. Reload
    the page."
  - On paper, pictures are at most half the page wide.
- **Lists that show words only** show "(picture)" where a picture is:
  - the test builder's question picker;
  - the period results page;
  - the answer key's one-line prompt;
  - Activity.

## Migration

`20270120120000_mastery_lab_question_pictures.sql`. It adds a table, a
storage bucket, one function the app calls, and a trigger. Nothing that
exists changes.

- **Bucket `question-pictures`:**
  - private, 2 MB per file, WebP and JPEG only;
  - files go in `<teacher id>/<random id>.webp`.
- **Bucket rules:**
  - Upload: a teacher, into their own folder, while their folder is under
    1 GB.
  - Read: your own folder, or a picture of a question you may see.
  - Remove: your own folder, and only a file no question uses.
  - No one can overwrite a file.
- **Table `question_pictures`:**
  - one row per picture: the question, the picture's id, where it is
    (question, choice or explanation), the file, its width and height, its
    description, and its size;
  - students can't change it; the teacher changes it only through
    `set_question_pictures`.
- **Who can see a picture row:**
  - the question's teacher;
  - a student the question was dealt to (in practice, or on a quiz or
    test paper);
  - for explanation pictures only: a student who has answered that
    question in practice.
- **`set_question_pictures(question, pictures)`**: the editor calls it
  after saving a question's text. It checks:
  - the caller is the question's teacher;
  - the skill isn't archived;
  - at most 20 pictures;
  - each picture's marker is in the text exactly once;
  - a new file is the teacher's own and is already uploaded (its size is
    read from storage, not taken from the browser).

  It then:
  - refuses any change to the pictures of a question that has been
    issued, which freezes them as its text is frozen;
  - returns the files nothing uses any more, so the app can remove them.
- **Trigger:** a revised or copied question (new version, copy to next
  year, duplicate) gets the same picture rows, pointing at the same files.
  No file is copied.

**Can the database go first?** Yes. Nothing today reads the new table or
the bucket, and the trigger only copies rows that don't exist yet.

## Decisions (where the design was silent)

1. **A picture's place comes from its marker.** The design's `choice_id`
   and `position` columns aren't needed. A marker in a choice's text puts
   the picture in that choice; the order of markers is the order shown.
   So a copied question needs no fix-up: its choices have new ids, but
   their text still holds the same markers.
2. **A picture keeps its id in copies.** The row key is the question plus
   the picture id, so a copy shows the same pictures from the same files.
3. **Explanation pictures:** a student gets their link only after
   answering that question in practice. Students see explanations only in
   practice today, so nothing else needs them.
4. **A file uploaded and then abandoned** (the editor closed without
   saving) stays in storage and counts toward the 1 GB. A clean-up of
   such files is a later idea (added to the roadmap).
5. **A student "listing" the bucket** sees only files they're already
   allowed to see. Paths are random ids, so a name reveals nothing.
6. **The editor shows text and pictures as separate boxes,** not one text
   box, because the design says a marker is never shown as text. The
   later rich-text editor (R1b) replaces this with picture nodes using the
   same ids.
7. **The test builder's quick "Write new" form has no picture tools yet.**
   Pictures are added in the bank editor; questions drawn from a skill
   bring their pictures with them.
8. **Unit-video questions are separate** and get no pictures in P1. N4
   covers unit videos.
9. **Once a choice is answered** the choices are locked, so a picture in
   a choice can no longer be opened larger on that card. It can still be
   opened in the end-of-run list.
10. **The 1 GB limit:** an upload refused by it says "Your pictures have
    reached STEMwise's 1 GB limit. Remove pictures from questions you no
    longer use, then add this one again."
11. **The bank filter "Pictures without a description"** from the design
    isn't built yet. The "No description yet" tag is in the editor; the
    filter is in the roadmap.
12. **Saving a question when its pictures can't be saved:**
    - A new question is saved with its text, and the editor reopens with
      "The question was saved, but its pictures weren't". Each picture
      that didn't save says "This picture wasn't saved. Remove it, then
      add it again."
    - An edit says "Saved, but not its pictures: …" with the reason.
13. **Print:** a picture missing at print time shows "Picture missing.
    Reload the page before printing." in its place, so a gap on paper is
    never silent.

## Checks

- Typecheck, lint, build: clean.
- Unit tests: 541 passed (9 new, in `lib/test/question-pictures.test.ts`).
- DB tests: 450 passed. The 6 new tests in
  `supabase/tests/question-pictures.test.mjs` run as the student: they
  can't list other files, can't read another class's pictures, and can't
  get an explanation's picture before answering. Another teacher sees
  nothing, the 1 GB limit holds, and files are removed only when nothing
  uses them.
- Browser, the full suite (Chromium and WebKit): 371 passed, 5 failed,
  with the computer very busy (load average up to 49).
  - **57 (number answers) was a real bug:** the editor's hidden picture
    file input was labelled "Picture file for the question", so a test
    (and a screen reader user looking for "Question") found two fields.
    The hidden inputs now have no name of their own (the visible "Add
    picture" and "Picture" buttons are what people use). Fixed.
  - **16, 17, 21** timed out opening the assessment page while the
    computer was overloaded (17 and 21 build on 16).
  - **Rerun** of 15, 16, 17, 21, 57, 60 and 41: all passed, except
    **41 (lab speed)**, which failed again. It's the titration lab's
    frame-rate check, which this branch doesn't touch, run on a busy
    computer. **Rerun 41 on a quiet computer before deploying.**
- New spec `e2e/60-question-pictures.spec.ts`: the teacher adds pictures
  to the question, a choice and the explanation, and sees them in the
  bank; a student sees them in practice, opens one larger, and gets the
  explanation's picture only after answering.

## Hand test

Use a teacher account and a student account in one of your classes. Have
two or three pictures ready: a photo, a screenshot, and a diagram.

1. Open a skill, then **New question**. Type a question, then click **Add
   picture** and choose the photo. You should see "Uploading…" for a
   moment, then the picture under your text, with "No description yet".
2. Type a description in **Describe it**. The "No description yet" tag
   should go away. Paste a screenshot into the question text (copy it
   first). It should appear after the line your cursor was on.
3. Click **Picture** next to choice B and choose the diagram. Leave the
   choice's words empty. Add an explanation with a picture too. Click
   **Save and activate**. In the skill's list, open the question: all the
   pictures should be there, the right size, with no "[[picture:" text
   anywhere.
4. Edit the question, click **Move up** on a picture, and save. The order
   should change in the list.
5. As the student, practice that skill until the question comes up. The
   pictures should appear without the page jumping. Click one: it should
   open larger; Esc closes it. The explanation's picture shows only after
   you answer.
6. On a phone (or a narrow window), check that the pictures fit the screen
   and the larger view is readable.
7. Put the question on a test and print it (with the answer key). The
   pictures should print at most half the page wide, and look sharp
   enough to read.
8. Try adding an SVG file. You should see "STEMwise can't use SVG
   pictures. Save it as PNG and try again."
