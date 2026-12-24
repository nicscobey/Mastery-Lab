# Help, and problems and ideas

Status: **built 2026-12-24** on `claude/help-button`. Nic approved the drawings on
2026-12-24. Email is left out until there's an email sender (roadmap, stage 1).

## 1. Who it's for

| Someone wants to say | Where it goes |
| --- | --- |
| Something's broken, something's confusing, or an idea | Admin › **Problems and ideas** |
| This question is wrong (a student, while they work) | their teacher, under **Needs attention** |
| A question about their work or a grade | nowhere: Help says to ask their teacher |

On screen these are "problems and ideas", never "reports": Reports are about classes and
grades.

## 2. The panel

- **Help** is at the bottom of the menu on computers, and a **?** beside the bell on phones.
  It's also in the phone's menu, which is the only way to it when a phone is held sideways.
- It opens beside the page, never over all of it, so what went wrong can still be looked at.
  A message being written stays open while they look around, and is kept if they close it.
- The page, browser, screen size and time go with the message, and the panel says so before
  it's sent.
- **What you've sent** has each message with New, Planned, Fixed or Won't do, and any
  message back. News says when one changes. Observers and the school office have no News list, so Help tells them
  to look there.
- A page that doesn't load has **Tell us what happened**, which opens the same panel.
- Messages are plain text, not the editor: they go to the people who run STEMwise, not to
  students.
- 20 messages a day for each person.

## 3. Pictures

- Off until it's ticked. The picture is drawn from the page itself, so nothing asks for
  permission to share the screen, and other windows can't be in it. A page that can't be
  drawn offers **Choose a picture** (a screenshot).
- **Cover part of it** puts solid boxes over names and grades, by dragging or with the
  keyboard. What's under a box is gone from the picture that's sent. A teacher is reminded
  that names may show.
- Kept in a private place that only the sender and admins can open, with a link that lasts
  ten minutes. Not on ideas, and never during a quiz, test or practice.

## 4. Help while a student works

- One **Help** button in quizzes, tests, practice and "Practice what you missed". The panel
  says where each choice goes: the question to the teacher, STEMwise not working to the
  list.
- In a quiz or test, the clock keeps running and Help never counts as leaving. It works in
  full screen.
- Each student can have the questions in their own order. The teacher is told the number on
  the quiz itself, or the question's first words when it has no number.
- The teacher sees one row for a question, however many students said something, with
  **Open the question** and **Dismiss**. It comes back when someone else says something
  about it. News has it too.
- 30 of these a day for each student. A Test student's never reach the list.

## 5. Problems and ideas

- One of Admin's tabs, so admins only. Buttons for New, Planned, Fixed and Won't do, and
  lists for the kind and who it's from.
- Changing what happens next can carry a message. **Won't do** needs one. The button says
  who is told, and Undo puts everything back, also in their News.
- **Same as another one?** puts two together. Everyone who said it hears what happens, and
  **Not the same** takes one out again.
- **Copy for Claude** copies the message, page and browser, without who sent it, the
  picture, or the ids in the page's address. A name typed in the message itself is still
  there, and the page says to check.
- News tells admins how many are new, on one line.

## 6. In the database

`help_notes`, `question_notes` and the private `help-pictures` bucket. Nobody reads or
writes the tables directly: each person gets their own through `my_help`, admins get the
list through `help_inbox`, and teachers get their own classes' through
`teacher_question_notes`. Every function checks who is asking.

Messages sent in student view are kept as the teacher's own, marked "in student view".

## Later

- Teachers seeing and voting for ideas (roadmap).
- Taking away old pictures by themselves.
