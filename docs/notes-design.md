# Notes (Nic, Dec 28, 2026)

Teachers give notes with slides, a page students fill in, and later the same page with the
words filled in. Many already have all three in Google Drive, and nobody should have to build
them again here. On screen the kind is always called **Notes**.

This is the first part: a teacher's own files. Notes from the library and notes made in
STEMwise come next, as more ways to start the same thing.

## 1. What it is

- One row in a unit, with up to three parts: **Slides**, **Student page**, **Finished page**.
  Any one can be left out, but not all three.
- Each part is a Google link or a file uploaded here.
- Not graded, no due date, no hand-in. For a copy to be handed in, make a hand-in.
- Made from "+ New → Notes" or "+ Add to unit → Notes". Starts hidden.

## 2. Who sees what

| | Slides | Student page | Finished page |
|---|---|---|---|
| The class's teachers and helpers | yes | yes | yes |
| Students | never | when the notes are shown | when also given to their period |
| Observers | never | as their student | as their student |

- The eye shows the notes to every period at once, like a resource. The finished page is given a
  period at a time. Giving it also shows hidden notes, and the pop-up says so first.
- Hiding the notes or their unit closes the finished page too.
- Students never get the slides' address, in the page or anywhere else. The database decides this
  (row security on `note_parts`), not the screens.
- Taking the finished page out of the notes takes it back from everyone.

## 3. Google files

- The teacher pastes a link. We keep the file's kind and checked id, never the pasted address, and
  build every address from that (`lib/notes.ts`). Folders, Sheets and other sites are refused with
  what to do instead.
- **The sharing check** (`lib/notes-check.ts`): one request to Google, as someone not signed in,
  following no redirects and reading only the answer's status. It runs when a link is pasted and on
  "Check again". It isn't an account connection, and no one signs in to Google here.
- Private slides are fine, because Present opens Google itself with the teacher's own sign-in.
- A private student page gets a warning, three steps to fix it, "Check again", and uploading a PDF.
- Shared only inside a school looks private to us. The teacher can tick "everyone at my school", and
  is told to try it with a student.
- No answer from Google is never called fine.
- Google files stay in Google. A change there shows the next time someone opens them.

## 4. Presenting

- Present is on the row and on the notes' page. Google Slides open full screen in a new tab; an
  uploaded PDF opens in the browser.
- When the teacher comes back, STEMwise asks which periods get the finished page, unless all have it.

## 5. For students

- The student page is on the screen, with "Make my own copy" (Google Docs and Slides) and "Download
  to print". A copy saves in the student's own Drive, and the page says STEMwise can't see it.
- Once given, "Finished notes" is beside it.

## 6. When a class is copied

The copy has the same notes with the same files, shown or hidden as links and files are, and no period
has the finished page yet. A Google file is the same file in both years, so a change shows in both;
the notes' page says so. To keep a year's notes as they were, upload a PDF.

## 7. Data

- `unit_notes` with kind `notes`, and its row in `activities`, like a link or a file.
- `note_parts`: a part's Google id or stored file, and what the sharing check last found.
- `note_gives`: the periods with the finished page.
- Writes go only through `new_notes`, `rename_notes`, `save_notes_part`, `save_notes_sharing` and
  `give_finished_notes`, for the class's teacher and co-teachers. A closed class takes no changes.
