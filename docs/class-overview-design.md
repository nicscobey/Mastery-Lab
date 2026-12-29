# The class Overview for students and parents (Dec 23, 2026)

Nic's school asks every course to have a "home" page. The class's Overview was
the teacher's alone, so students and parents had none. **Decided by Nic:**
students and parents get an **Overview** as the first page of a class; the
teacher's own first tab is renamed **Dashboard**.

## 1. What's on it

| Panel | Where it comes from |
|---|---|
| The current unit, with its description and days | Units (the days are its week headings) |
| Key dates: quizzes, tests, labs | The student's own period, by themselves. A student's names are links to each one's page (a lab's once it's open); an observer's are plain |
| Key dates: anything else ("Field trip") | The teacher adds a date for each period |
| Up next (a parent: "Kim's work") | The student's work: missing first, then what's due |
| Learning objectives | The unit's skills, with the student's own level |
| Study and practice | The unit's ungraded practice, and its shown readings, links and files |
| The teacher | Contact details the teacher types; their name is their account's |
| Class resources | The syllabus once it's shown, and pinned resources |

- **No Day A and Day B to read.** Dates are kept per period, so each student and
  parent sees one date: theirs.
- An added date stays on the page through its day, then drops off. Quizzes, tests
  and labs do the same, by their closing or due time.
- **A hidden current unit isn't named** to students or parents, and neither are its
  dates or skills. The teacher's tab says so. With no current unit, the page shows
  the whole class's coming quizzes, tests, labs and work.
- On a phone the panels are one column: a student has the unit, dates and work
  first; a parent has the unit, then the teacher.

## 2. The student's tabs

Overview, Unit work, My skills, Grades, Syllabus. Unit work moved from
`/classes/[id]` to `/classes/[id]/work`; an old link that opened a unit there
(`?unit=`, `?view=`) goes to the new address, and an old period link goes to its class.

## 3. The teacher's tab

`/classes/[id]/overview`, beside Dashboard: the same panels, each saying where it
comes from, and three things to change:

- **Contact details:** email, room, office hours, a link to book a time, a short
  note. Until something is typed, the email is the account's. An empty email shows
  none. "Use these in all my classes" is on to start with; one class can have its
  own. They belong to the teacher, so next year's classes have them too.
- **Add a date:** a title, a short note, and a day for each period. Picking the
  first fills in the others from the school calendar (the next day each one meets),
  or the same day without one. A period left empty doesn't show it. Added dates
  belong to the unit and are deleted with it.
- **The unit's description,** the same one as on Units, in the same editor.

Students see all three at once, so nothing saves until a button is pressed.

## 4. Parents

A student's page starts with **Classes** (with "1 missing"). A class opens
`/family/[student]/classes/[class]`: the same Overview, its syllabus, and the
readings and files the student can open. Nothing to start or change, and no
scores: those are on the Grades tab beside it (docs/grades-page-design.md).

## 5. How it's kept safe (migration `20270510120000`)

- `teacher_contacts`, `course_dates`, `course_date_periods`: only the teacher
  reads them; everything is written by functions that check the class is theirs.
- A student's page is `my_class_overview`; it answers nothing unless they're in an
  open period of the class. A parent's functions (`family_class_overview`,
  `family_syllabus`, `family_reading`) check the link and the class first, and
  answer nothing otherwise. Parents still can't read any table of students' or
  class content.
- `private.can_see_content_item` now also lets a linked parent open the files
  inside a reading, file or syllabus their student can open. Not questions,
  assessments or hand-ins.
- Links are checked on the server (`cleanLinkUrl`), and the note is cleaned like
  every short text.
