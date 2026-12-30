# Notes (Nic, Dec 28, 2026)

Teachers give notes with slides, a page students fill in, and later the same page with the
words filled in. Many already have all three in Google Drive, and nobody should have to build
them again here. On screen the kind is always called **Notes**.

This is the first part: a teacher's own files. Notes made in STEMwise are in
`docs/made-notes-design.md`. Notes from the library: `docs/library-design.md` §9.

## 1. What it is

- One row in a unit, with up to three parts: **Slides**, **Handout**, **Answer key**, and
  any number of **Videos**. Any of them can be left out, but not all. Nic chose the names on Dec 28, 2026.
- Slides, handout and answer key are each a Google link or a file uploaded here. Videos are links only.
- Not graded, no due date, no hand-in. For a copy to be handed in, make a hand-in.
- Made from "+ New → Notes" or "+ Add to unit → Notes". Starts hidden.

## 2. Who sees what

| | Slides | Handout, and videos with it | Answer key, and videos with it |
|---|---|---|---|
| The class's teachers and helpers | yes | yes | yes |
| Students | never | when the notes are shown, unless their period waits | when also given to their period |
| Observers | never | as their student | as their student |

- **Every period together is the usual way** (Nic, Dec 28, 2026). Showing the notes gives every period the
  handout. One press on "Give to every period" gives every period the answer key. It stays hidden until then.
- **"Set by period…" is the option**, in the header of the notes' page and in the row's menu, only in a class
  with two or more periods. It's one table with a tick for the handout and one for the answer key in each
  period. The answer key brings the handout, and without the handout there's no answer key.
- A period without the handout **waits**: its students and their observers get nothing of these notes, by list,
  link, search or video.
- A period added to the class later has the handout, and not the answer key. **Once any period waits, a new one
  waits too**, and so does one that was put away before that and is brought back. The same goes for two classes
  made into one. The notes' page and their row say which periods can see them.
- Hiding the notes keeps who waits, so the eye brings them back as they were. The button then says
  "Show to Period 2". Unticking the last period hides them the same way: whoever waited before still does.
- Giving the answer key asks first when it would also show hidden notes, or give a waiting period the handout.
- If someone else changed the periods meanwhile, saving is refused and says so.
- Hiding the notes or their unit closes the answer key too. While the unit is hidden, the notes' page and
  the pop-up say so.
- Undo puts every period back as it was, and hides notes that giving the key had shown. For a co-teacher with
  only some periods, the others go back too, unless their own teacher had them wait.
- A link to an uploaded file that a student has already opened keeps working for up to 4 hours after
  that. No new one is made.
- Students never get the slides' address, in the page or anywhere else. The database decides this
  (row security on `note_parts`), not the screens.
- Once nothing in the notes comes with the answer key, no period has it any more.

## 3. Google files

- The teacher pastes a link. We keep the file's kind and checked id, never the pasted address, and
  build every address from that (`lib/notes.ts`). Folders, Sheets and other sites are refused with
  what to do instead.
- **The sharing check** (`lib/notes-check.ts`): one request to Google, as someone not signed in,
  following no redirects and reading only the answer's status. It runs when a link is pasted and on
  "Check again". It isn't an account connection, and no one signs in to Google here.
  Checked with real files on Dec 28, 2026: shared answers 200, private 401, gone 404.
- Private slides are fine, because Present opens Google itself with the teacher's own sign-in.
- A private handout gets a warning, three steps to fix it, "Check again", and uploading a PDF.
- Shared only inside a school looks private to us. The teacher can tick "everyone at my school", and
  is told to try it with a student.
- No answer from Google is never called fine.
- Google files stay in Google. A change there shows the next time someone opens them.

## 4. Presenting

- Present is on the row and on the notes' page. Google Slides open full screen in a new tab; an
  uploaded PDF opens in the browser.
- When the teacher comes back, STEMwise asks whether to give every period the
  answer key, with "Set by period…" beside it, unless all have it.

## 5. Videos

- A teacher's own recordings, or anyone's, by link from Google Drive, YouTube, Vimeo or Loom. They're
  never uploaded here, because the free database's storage is small.
- Each has a title, and opens **with the handout** (as soon as the notes are shown) or **with the answer
  key** (when a period is given it). A video that gives the answers doesn't open early.
- Added on the notes' own page, one at a time, and put in order there. 100 at most.
- The link is checked when it's pasted, saved, and on "Check again": Google Drive as any file there, and
  the other three by their public "oEmbed" answers, which also give the title. A video students can't
  watch says how to share it on that site. YouTube, Vimeo and Loom's answers haven't been tried with real
  links, because the computer this was built on can't reach them.
- Notes with an answers video and no answer key file still have "Give to every period", under Answer key.
- Slides, Handout, Answer key and Videos are one switch in a bar that stays put, as for notes made here. Each file
  shows as big as there's room for, in Google's own viewer or the browser's, and "!" marks one with something to fix.
- Something new that comes with the answer key opens at once to periods that already have it. The pop-up
  says which.
- Students see the videos beside the page, above it on a phone. One plays; the rest are listed. One that
  isn't shared says so, and to tell the teacher. Nothing is recorded about who watched.

## 6. For students

- The handout is on the screen, with "Make my own copy" (Google Docs and Slides) and "Download
  to print". A copy saves in the student's own Drive, and the page says STEMwise can't see it.
- Once given, "Answer key" is beside it.

## 7. When a class is copied

The copy has the same notes with the same files and videos, shown or hidden as links and files are, and no period
has the answer key or waits. A Google file is the same file in both years, so a change shows in both;
the notes' page says so. To keep a year's notes as they were, upload a PDF.

## 8. Data

- `unit_notes` with kind `notes`, and its row in `activities`, like a link or a file.
- `note_parts`: a part's Google id or stored file, and what the sharing check last found.
- `note_videos`: a video's site and checked id, its title and place, what it comes with, and its last check.
- `note_gives`: the periods with the answer key. `note_waits`: the periods without the handout.
- In the code and database the handout is still `student` and the answer key `finished`.
- Writes go only through `new_notes`, `rename_notes`, `save_notes_part`, `save_notes_sharing`,
  `set_notes_periods`, `save_notes_video`, `remove_notes_video`, `order_notes_videos` and
  `save_notes_video_sharing`, for the class's teacher and co-teachers. A closed class takes no changes.
