# What students can hand in: photos, PDF files, Word files

Asked for by Nic on Dec 23, 2026: Word files as an option, with the teacher
setting which file types each hand-in takes, and a default for the class.

## The setting

- Three types, any mix, at least one: **Photos**, **PDF files**, **Word files**
  (`photo`, `pdf`, `word`; `FILE_TYPES` in `lib/hand-in/settings.ts` is the one
  list, also for file questions on assessments).
- **On a hand-in:** Settings, "What students can hand in". A draft saves it at
  once; on work students can open it waits for Save changes.
- **For the class:** Settings, "Hand-ins". New hand-ins start with it. Changing
  it never changes a hand-in that exists.
- Every class and hand-in starts with photos and PDF files, as before.
- The database refuses a type that isn't ticked. Pages already added, or handed
  in, stay. With photos off, the camera and phone buttons and the photo check
  aren't shown.

## A Word file

The student's browser lays the file out and draws each page as a picture
(`lib/hand-in/word.ts`). From there it is a page like any photo: the student
checks and orders it, it goes in the PDF, and the teacher marks it in the
grader. The Word file is kept too: its pages point to it
(`hand_in_pages.original_path`), and the grader has a Download button.

Why this way:

- The student sees what the teacher will see before handing in.
- No outside service opens student work, and no server has to run Word.
- Marking, comments, the PDF and "Hand in again" work as they did.

What it can't do: a font the student's computer doesn't have looks different, a
page can break in a slightly different place than in Word, and text in the
pages can't be selected. The original is there for all three. When the file has
no page breaks of its own (Google Docs), its header is on the first page and its
footer on the last, not on every page.

Only `.docx`. The older `.doc` can't be opened in a browser; the student is told
how to save it as `.docx`.

A Word file can carry another web page inside it; that part is never opened.

## Canvas import

An assignment that took uploads keeps its list: `doc` and `docx` are Word,
`pdf` is PDF, picture endings are photos. No list in Canvas means any file, so
all three. Other endings are named in the review ("Canvas also took .pptx").
Anything else starts with the class default.
