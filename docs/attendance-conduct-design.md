# Attendance and conduct for observers (Dec 28, 2026)

An observer's Home shows, for the student on screen, two separate boxes: **Attendance**
(absent, tardy, left class) and **Conduct**. Each has totals, a count for each class, its
own This week / This semester switch, and a page with every date.

**Decided by Nic:** the records come from Blackbaud, so nobody types them in STEMwise.
Conduct shows once home has been contacted. Attendance never includes the current day.
Conduct is for parents and guardians, never tutors. Tutors do see attendance, to know what
was missed. Attendance and conduct are two boxes. Trips out of class use made-up data for now.

## 1. Who sees what

| | Parent or guardian | Tutor or someone else | The student | Anyone else |
|---|---|---|---|---|
| Absent, tardy, left class: day and class, excused or not | Yes | Yes | Yes | No |
| The reason, and where they went (nurse, bathroom, locker) | Yes | No | Yes | No |
| What the class did on a missed day | Yes | Yes | Yes | No |
| Conduct | Yes | No | Yes | No |

- `parent_links.relation` says which one an observer is, for each student. **Until someone
  says, an observer is treated as a tutor.**
- The office says it on the invitation, in the Relationship column of a list, or later under
  the person's name on the Observers page. A word a list uses that isn't clearly one or the
  other ("Aunt") is a line to fix, never a guess.
- **The office's newest answer counts**, wherever it was given: about the account, or on any
  invitation that person used. `observer_answers` keeps it, so it also holds after a student is
  taken off and put back. At a tie it's "tutor". A trigger on `parent_links` applies it however
  a link is made.
- Teachers, the office and admins see none of it here. They have Blackbaud.

The database decides. `student_record(student)` leaves out what the caller may not have, so a
tutor's page never receives it, and the tables can't be read directly by anyone.

## 2. The days

- "Today" is the day at school (the class's time zone, else Los Angeles). With classes in more
  than one zone, the earliest day counts, so a day that isn't over is never in a total.
- "This semester" starts at the class's semester dates. Without any, it's the school year.
- Only classes the student is in now. A class they left takes its records off the page.

## 3. Home and the pages of dates

- The boxes come after the classes. The student's own Home has the same two, at the end.
- In the strip of students, someone without the page on screen (no records, or conduct for a
  tutor) opens on their Home, never on "not found".
- **No records means no box**, never zeros that look like real attendance.
- Needs a look adds unexcused absences and conduct of the last seven days. Tardies and trips
  out of class never go there. The line in the strip of students counts unexcused absences and
  never says conduct.
- Classes missed on one day for the same reason are one entry ("Absent all day").
- "What Kim missed" is what the teacher dated or assigned for that day, else the current unit.
  It only names what the student can see.
- A tutor's conduct page is "not found", like one that doesn't exist.

## 4. The records

- `student_records`: one row for each student whose records are here, where they're from, the
  last whole day that's in, and when the last try failed (the box then says so).
- `attendance_records`, `conduct_reports`. There's no column for a confidential comment, so one
  can't be brought in.
- **Made-up records:** `private.make_up_records(student id, exact name)` fills in one student,
  on the database by hand. Nobody in the app can call it. It refuses a wrong name, a name
  without the word "Test", and a student with real records. The boxes say "These are made-up records, for testing."

## 5. When Blackbaud's data comes

Still to build: the reading itself, matching students and classes, and matching a conduct
report's time to a class (Blackbaud's has none). Ask the school how trips out of class are
recorded, and use "visible to parents" for "home has been contacted" unless a better sign is
found. Real records replace a student's made-up ones; delete those first.

## 6. Copying a class to next year

Nothing to copy. Records belong to a student in a class.
