# STEMwise roadmap

Ideas for future work. Nothing here is approved for building yet, except the
pieces marked **Live** in the build order; each item gets its own design doc (like the others in `docs/`) before any code.

## High priority

- **Accounts and sign-in: required before real students** (Nic, 2026-12-23).
  Going live waits for this. The plan is single sign-on through the school, so
  nobody needs a STEMwise password. It can't be built until the school is
  involved, so no separate "Forgot password" is being built now. To settle:
  - [ ] **Which sign-in:** the school's email accounts, or a school system such
    as Blackbaud. Needs a talk with the school.
  - [x] **Observers** (parents, guardians, tutors): built Dec 24, 2026
    (`docs/observers-design.md`). Email and password, and Google or Microsoft once
    they're set up. The school office makes a sign-in link for anyone who can't get in.
  - [ ] **Existing accounts:** what happens to today's passwords and accounts, and
    how a person's work stays with them when they switch to school sign-in.
  - [ ] **Help getting in:** who a student, parent or teacher asks when they can't
    sign in, and what that person can do about it in STEMwise.
- **The Mac app for locked tests** (Nic, 2026-12-23): see "Secure test mode"
  under New ideas (added 2026-12-07), with its to-do list. The first steps
  (Apple account, Apple's form, questions for IT) can start now. They don't
  wait for the build order below.

## Decided from the full review (Nic, 2026-12-23)

A review of the whole app and this roadmap, for teachers, students, parents and
admins. Nic answered its four questions and agreed with its other
recommendations, which are all in the build order below. Except for the pieces
marked **Live**, each still needs its own design and Nic's OK before any
code.

1. **Practice earns part credit** on the way to Proficient ("yes, definitely").
   This replaces the rule of 2026-12-06, where a practice grade was only the
   share of skills at Proficient. Details: "Designed as one" › 5.
2. **Full screen for practice is the teacher's choice,** for each practice, with
   a course default. Details: "Full screen for practice" below.
3. **Late work:** setting up a class asks the teacher to choose a late policy.
   Full credit, marked Late, is already selected. Today late work gets 0 until
   the teacher sets a policy.
4. **Class comparison:** one sentence and a simple bar come first. The box plot
   is one tap away. Details: "Designed as one" › 5.

### Full screen for practice

Today practice always needs full screen, so it can't be done on an iPhone, and
students only find out after they press Continue practice.

- **The setting:** "Full screen: Not required / Required", on each practice and
  in Class settings › Course defaults. As with other defaults, changing it only
  affects new practice.
- **Starting value (suggested): Not required.** Practice is homework, and some
  students only have a phone. There are no real students yet, so existing
  practice can start there too.
- **Next to "Required",** the teacher reads: "Students can't do this practice on
  an iPhone."
- **When it's required,** an iPhone says so before the student starts, wherever
  the practice is listed and on its page: "Your teacher requires full screen for
  this practice, and iPhones can't do that. Use a laptop, Chromebook or iPad."
  There is no Start button that leads nowhere.
- **When it isn't required** (suggested), switching tabs swaps in a new question,
  with no penalty and no alert to the teacher. The other checks in
  `docs/practice-integrity-design.md` stay.
- **Quizzes and tests don't change:** they stay strict.
- Replaces design rule 8 in `docs/practice-integrity-design.md` (practice blocked
  without full screen). Update that doc when this is designed.

## Build order (agreed 2026-12-23)

Finish each stage before starting the next one. Fixes to things that are broken
can go first at any time. Dates in brackets point to the entries further down.
Small entries that no stage names come after stage 5.

### Next, in this order (Nic, 2026-12-23)

This comes before the stages below. Drawings go to Nic before anything is built.

1. **The grades page,** for students, then parents ("Designed as one" › 5).
2. **After a score:** built 2026-12-24 (`docs/after-score-design.md`), live the
   same day.
3. **Home for teachers and students, class news and notifications:** built 2026-12-24
   (`docs/home-news-design.md`), live the same day. Announcements from a Canvas course: built the same day.
   Anything sent by email waits for the email sender (stage 1).
4. **Full rubrics:** built 2026-12-24 (`docs/rubrics-design.md`), live the same day.
   Rubrics from a Canvas course: built the same day.
   Overriding a rubric's score: live the same day (`docs/review/rubric-override.md`).

**Waiting until later:** a parent's own way in and first screen (stage 2), and
less clutter (stage 4). Accounts and sign-in, and the first steps for the Mac app,
still go ahead with the school in the meantime. After these four, go back to the
stages in order.

### Stage 0. Already under way

- **Live (Dec 23, 2026):** typing grades in the gradebook, and tabs with white page tops.
- **Saving,** one rule in every editor: drafts save by themselves; work students
  can already open has **Save changes** and **Cancel changes**. Dates and
  category weights ask first. Also settle these with it:
  - "Changes reach students right away" and "Students see nothing until you
    Assign" can both show on assigned work, and they contradict each other;
  - Extra time and Profile have their own Save buttons, while other pages say
    there isn't one.

### Stage 1. Safe to open the doors

- [ ] **Accounts and sign-in** (High priority, above). Waiting on the school.
- [ ] **Email sender** with STEMwise's or the school's own address. Class news,
  notifications and parent invitations wait for it too.
- [x] **Live (Dec 23, 2026): full screen for practice** as a setting (above;
  `docs/review/student-ready.md`).
- [x] **Practice shows progress and earns part credit** ("Designed as one" › 5). Part
  credit is **live (Dec 23, 2026**; `docs/part-credit-design.md`), and
  so is every "so far" number showing that same score (`docs/review/practice-quiz-finish.md`).
  Hints join the rule when they're built (2026-12-05, item 1).
- [x] **Live (Dec 23, 2026): late policy** chosen when setting up a class (above).
- [x] **Live (Dec 23, 2026;** `docs/safer-assign-design.md`**): a safety step on Assign:** no period is ticked in advance, the button
  says what will happen ("Open to Periods 3 and 5 now"), a missing due date is
  pointed out, and Undo works until a student starts.
- [x] **Quiz clock** (all **live, Dec 23, 2026**; the "Previous" link:
  `docs/review/practice-quiz-finish.md`): it starts with the first question, not before the "Enter
  full screen" step. Show one total time everywhere (45 min, not "30 min (+15
  extra)" in one place and 45 in another). Take the "Previous" link off that
  screen.
- [x] **After a score:** the skills that cost points, and "Practice what you
  missed" when it's on. **Live (Dec 24, 2026;** `docs/after-score-design.md`**).**
- [ ] **Try it for real:** practice and a quiz on a real iPhone, a screen reader,
  and 20 minutes each with about three students, two teachers and two parents.
- [ ] **Quiz answers that arrive out of order:** if the connection holds up one answer until after
  a newer one to the same question is saved, the older one replaces it, and the page still shows
  the newer. Very rare: the page stops waiting for an answer after 20 seconds. Keep whichever was
  given last. Needs a database change (found Dec 29, 2026, while testing release 9).
- [ ] **Points whose reply is lost while you're several pages away:** the points are saved, but back on
  Grade answers it shows the old ones and "Couldn't save", and the next click asks to "Save over
  the newer score", as if someone else had given it. Nothing is lost, and either answer works.
  Look at what's saved before saying it failed (found Dec 30, 2026, testing `claude/points-stay-2`).
- [ ] **Time added at 0:00 on a very slow connection** (same day): with live messages off and every
  reply taking a minute, it may not be heard before the quiz is handed in. The server would have
  to check, which needs a database change.
- [ ] **Quizzes on Home only on their days: four small leftovers** (found Dec 29, 2026, in the
  recheck; `docs/review/tests-on-their-days.md`). Nothing is lost or closed by mistake in any.
  - [ ] Live view: Close now can still be pressed while it asks who is working. Two presses on a slow
    connection leave a second "Close this quiz?" box after the quiz has closed. The other two
    pages turn the button off meanwhile.
  - [ ] Another attempt with no new dates, inside a make-up's dates the student has already used
    once, isn't on Home until they begin.
  - [ ] A make-up whose due day has passed, but whose grade locks later, isn't on Home or in the ones
    still open until they begin.
  - [ ] Signed out in another tab, Close now says "Check your connection". It should say to sign in.
- [x] **Notes and the editor: small leftovers** (built Dec 30, 2026, `claude/notes-small-fixes`, live since Dec 30): Undo lit too
  soon, a student told that the handout was swapped, the print page on the narrowest phones, jumps past long slides, the
  cursor on a long slide, and long slides on several sheets (`docs/review/notes-small-fixes.md`).

### More than one school

Built, not live: `docs/many-schools-design.md`. Before a second real school starts:

- [ ] **Look inside a school:** staff ask, an admin says yes, for a few hours, to look and not
  change anything, with every page on the school's record.
- [ ] **Everything that's theirs:** when a school leaves, one file with its classes, work and
  grades, for its admins.
- [ ] **A paid plan.** The free one holds about a week of photos from 150 students.
- [ ] **A district admin** who sees several schools. Only when a district asks.

### Stage 2. Families and grades

- [x] **Built Dec 24, 2026: an observer's own way in and first screen**
  (`docs/observers-design.md`). Only the school office invites (Nic, 2026-12-23), one
  person or many from a list; students no longer make codes. Home shows one student
  at a time. Left: setting up Google and Microsoft sign-in, and invitations STEMwise
  sends by email itself (needs an email sender).
- [x] **Live (Dec 24, 2026): the grades view** for students and observers ("Designed as one" › 5).
- [x] **Built Dec 24, 2026: a graph of grades over time** for students and observers, every
  class on one graph (`docs/grades-page-design.md` §4a). Live since Dec 24 (release 16).
- [ ] **Attendance and conduct from Blackbaud:** read the school's own records in place of the
  made-up ones (`docs/attendance-conduct-design.md` §5).
- [ ] **Languages:** decide how other languages will work before the parent pages
  grow.

### Stage 3. One good Home for each person

- [x] **Home** for teachers and students. Live 2026-12-24
  (`docs/home-news-design.md`).
- [ ] **Home for admins** ("Designed as one" › 1).
- [x] **Notifications and class news.** Live 2026-12-24, without email
  (`docs/home-news-design.md`).
- [ ] **Email for class news and notifications,** once there's an email sender
  ("Designed as one" › 2).
- [x] **Admin: people first.** Built 2026-12-24 (`docs/admin-pages-design.md`).
- [x] **Admin: move a class to another teacher.** Live since Dec 24, 2026: `docs/review/admin-classes.md`.
- [ ] **Google sign-in, and putting two accounts together.** Approved drawings,
  waiting for the school's IT.

### Stage 4. Less clutter

Later (Nic, 2026-12-23). Ask Nic then which pages feel the most crowded.

- [ ] **Grades page:** the class grade explanation, letter cutoffs, filters and
  typing tips fold into one slim row, so students start near the top. Today only
  two students of 150 show on a laptop. "See as a student" shouldn't push the
  header onto a second line.
- [ ] **Units rows:** show the drag handle and menu; the arrows, "Move to" and the
  eye appear when a row is selected or reached by keyboard. "No unit" shouldn't
  look like a current unit. The "+ New" menu shouldn't cover the left menu.
- [ ] **One list of periods** on each practice and assessment page, with dates,
  settings and progress together, and one way to assign more periods.
- [ ] **One "See as a student" button,** in place of three with different names.
- [ ] **Settings:** a list of sections, no "Coming later" switches, and the
  missing course default for one question at a time (2026-12-22, item 9).
- [ ] **Students tab:** join codes fold away once students have joined; a large
  "Show code to class" view for the first day. The note on a student's page that
  tests will show "once they're added" is out of date.
- [ ] **New teachers:** "Bring in a Canvas course" is offered first, before
  writing ten questions.
- [ ] **Starting practice:** the first question comes before the tour; stars are
  explained when the student earns one.
- [ ] **Remove "Reports"** from the menu until it opens something.
- [ ] **Live view:** the help about notifications moves into the test's setup.
- [ ] **Small fixes:** skill bars vanish on phones on the class Dashboard; the
  orange "Open" label is hard to read; the "×" that clears a date is too small to
  tap; a few buttons need better names for screen readers; Salty's resting face
  looks a little stiff; and the hand test list (2026-12-21).
- [ ] **One set of words** across the app:

| Use | In place of |
| --- | --- |
| Due | Deadline ("Closes" only for when work stops being accepted) |
| Quiz or Test | Assessment, wherever people see one item |
| Start, then Continue | Resume, Keep going, Continue practice, Start run |
| Needs attention | Students on watch, watch list |
| Not graded | "Practice" as a label for ungraded work |

Leave the year out of dates in the current school year.

### Stage 5. Run a real school year

- [ ] **The Mac app for locked tests** (2026-12-07): **high priority**. Its first
  steps start now. It also needs a short practice test before the first real one.
- [ ] **Support profile** for each student ("Designed as one" › 6).
- [ ] **Rosters** from the school's system, and **grades sent back** to it, so
  nothing is typed twice ("Leaving Canvas", 2026-12-18).
- [ ] **Canvas import:** old quizzes and essays, matching, ordering, sorting, hot
  spot and file upload questions are built (`docs/review/question-types.md`, part
  8), and feedback for each answer (part 10), and Canvas Studio videos as video lessons
  (part 11). Left: the questions inside Studio videos, which the export doesn't
  have, text between questions, and formula questions. Later: rubrics, with
  full rubrics (2026-12-23, item 2), and announcements, with class news
  ("Designed as one" › 2).
- [ ] **Grading:** essays and typed or file hand-ins (2026-12-18, items 1 and 2),
  full rubrics (2026-12-23, item 2; **fourth in Nic's order**), part credit for
  units and sig figs (2026-12-18, item 5), and what's left of changing grades (Canvas course
  features, item 4; 2026-12-09, item 1).
- [x] **Give work to only some students,** and student groups ("Designed as one" ›
  4): built 2026-12-24 (`docs/some-students-design.md`).
- [x] **Co-teachers and private notes** (Canvas course features, item 6). Built
  2026-12-24, live the same day: `docs/review/co-teachers.md`.
- [x] **School years, new classes and past classes.** Built 2026-12-24, live the same day:
  `docs/review/school-years.md`.
- [x] **Help** ("Designed as one" › 7). Built 2026-12-24, live the same day:
  `docs/review/help-button.md`.
- [ ] The rest of the admin pages and class settings (2026-12-22, items 7 and 8).
- [ ] Private school calendars, timed events, and copying dates (2026-12-10,
  items 2 and 3; 2026-12-08, item 2).
- [ ] Video hosting (2026-12-17, item 2).

### Stage 6. Delight and depth

- [ ] **Class conversation** ("Designed as one" › 3).
- [ ] **Next steps** by score, and Finish in order ("Designed as one" › 4).
- [ ] **Arrange your own Home** ("Designed as one" › 1).
- [ ] Skills grading ("Designed as one" › 5).
- [ ] The rest of game mode: power-ups, choosing a path and cards (2026-12-15).
- [ ] Hints, with Salty giving them (2026-12-05).
- [ ] Labs: density, molecule building and the builder tools (2026-12-18 and
  Earlier ideas).
- [ ] Questions with changing numbers (2026-12-18, item 6, and 2026-12-03,
  item 1), and balancing equations (2026-12-10).
- [ ] Peer review, comments shared across a department, comparing school years,
  the message picker, and portfolios.
- [ ] Standards tags on skills, with Canvas outcomes (2026-12-23, item 3). Low
  priority.

## Designed as one (merged 2026-12-23)

Several ideas landed on the same page or did nearly the same job. Each group gets
**one design**, covering all of its parts, even when the parts are built at
different times. Nothing was dropped: each part keeps the date Nic asked for it.

### 1. Home

Needs grading, class news, questions, the calendar and arranging blocks all want
the same page. Get the standard Home right first (stage 3), then let people
rearrange it (stage 6).

**Built 2026-12-24** for teachers and students (`docs/home-news-design.md`). Left:
Admins' Home, arranging your own Home, and class questions.

- **Teachers, in this order** (Nic, 2026-12-23: fine for now): tests happening
  now; today, period by period; needs grading; needs attention; coming up. It covers every kind of work, not
  only practice, with one row per item instead of one per period.
- **Needs attention** is one list with one name, on Home and the class Dashboard.
  Struggling students and possible cheating are clearly separate reasons.
- **Students, in this order:** open quizzes and tests; past due and due next; new
  scores and feedback; class news; continue practice. Start and Continue are real
  buttons on phones.
- **Parents:** see stage 2. **Admins** land on the school page, not a student's
  Home.
- What student Home does today: 2026-12-09, item 2.

**Arrange your own Home** (Nic, 2026-12-22, was item 10)

Teachers and students choose what their Home shows and in what order, by
treating each part of the page as a block (a widget) that can be moved.

- **Teacher blocks today:** tests happening now, needs grading (once live),
  practice in progress, labs in progress and class progress. **Student
  blocks:** upcoming quizzes and tests, my work, new results and my classes.
  New ideas can be new blocks: class news, calendar, stars, quick links.
- An **Arrange Home** button turns on arranging: drag a block, or use Move up
  and Move down (keyboard and phone), hide it, or add it back from a list.
  Done saves it; **Back to the standard layout** undoes everything.
- The standard layout stays good enough that nobody has to arrange anything.
  Saved to the person's account, so it's the same on every device. On a phone
  the blocks stack in one column, in the same order.
- Suggested: tests happening now (teachers), and quizzes, tests and past-due
  work (students), can be moved but not hidden, so nobody misses them.
- Later (suggested): two block widths side by side on a computer, and teachers
  arranging a class's own page for their students.

### 2. Notifications and class news

One notification list and one page of choices for everything that can tell
someone something: class news, new scores, feedback, discussions, needs
attention, and Help replies. No feature adds its own badge or its own email
switch.

**Built 2026-12-24,** without email (`docs/home-news-design.md`): class news, the News
list, and choosing what it tells you. Left: everything sent by email (choices per kind,
"Also send by email" on a post, a daily summary for teachers and for students), the weekly
summary for observers, announcements from Canvas, and copying posts to next year.

- **Later: emails to parents.** One weekly summary, plus missing work, and they can
  turn on more. Nic likes the idea, but Canvas doesn't do this for the school
  today, so it isn't part of the first build (2026-12-23).
- Class news is one feature: it shows on Home, and email is one more way to send
  the same post.

**Choices in Profile** (Nic, 2026-12-22, was part of item 2; "item 6" there is
Class news by email, below)

- **Notifications:** what to be told about (new work, scores released, class
  news, work to grade), and how: in STEMwise, by email, or not at all. Email
  choices wait for a real email sender (item 6).

**Class news** (agreed with Nic 2026-12-21, was Canvas course features, item 5)

- Post to class from Overview, in the one editor (Full level); periods
  (all by default), when it appears, and when it stops (default 7 days).
- Students see the newest unread post as a card on Home and the class
  page, with Got it; older ones under "Class news (N)".
- Teacher sees "24 of 30 have seen it" and can message the rest.
- No comments or replies on posts, for now (Nic, 2026-12-23). Copied to next year as
  unscheduled drafts. Email option later, once email sending exists: see 2026-12-22, item 6.

**Class news by email** (Nic, 2026-12-22, was item 6)

Extends Class news (Canvas course features, item 5), which already says
"Email option later".

- An **Also send by email** checkbox on each post, to students and,
  if ticked, linked parents.
- Each person can turn these emails off in their notifications (item 2).
- **Needs first:** a real email sender with the school's or STEMwise's own
  address. It isn't set up yet.
- Until then (suggested): "Open in Gmail" with the class in Bcc, as Message
  students does now.
- From Canvas's course settings: how many recent posts show on the class page.
  Posts keep having no comments, as agreed Dec 21.

**Announcements from a Canvas course** (Nic, 2026-12-23): built 2026-12-24, see
`docs/canvas-course-import-plan.md` §2.2.

### 3. Class conversation

"Ask about this", Class question and discussion boards are one tool that grows in
that order, with one set of rules for hiding, reporting and who can post. Class
news has no comments: to hear back, the teacher adds a Class question.
Messaging one person stays in Gmail (2026-12-09, item 6).

**"Ask about this", then Class question** (agreed with Nic 2026-12-21, was Canvas
course features, item 7)

- "Ask about this" on a practice question, video, resource or test
  review: the question is pinned to that spot, lands in Needs attention,
  and the teacher can Show answer to everyone.
- Class question, a new kind of unit item: post before seeing others',
  pictures and equations (Question level), graded on completion by
  default, Star good answers, Show on board (names hidden). Period-only,
  teacher can hide posts, students can report, no student-to-student
  messages. Grows into discussion boards, below.

**Discussion boards** (Nic, 2026-12-22, was item 4)

Nic asked for full boards on Dec 22, so this goes further than the Class
question above. Build that first and grow it into boards, not two separate
tools.

- A board per class or per period, with topics, replies and pictures, in the
  one editor (Question level).
- Class settings, from Canvas's list: students can start topics; students can
  edit or delete their own replies; students can attach files.
- Graded or not. Teachers can hide posts, close a topic and pin one; students
  can report a post. Still no private student-to-student messages.
- The Canvas import can then bring over discussion topics (today they're only
  listed in the report).

### 4. Who gets this, and when

One panel on Assign, with one set of rules for who sees an item and when it
opens. Built separately, these could contradict each other.

- **If two rules disagree** (suggested): the teacher's choice for one student
  comes first, then Next steps, then Finish in order.
- Work a student wasn't given never counts as Missing, whichever rule left them
  out. Parents and the gradebook follow the same rule.
- "Practice what you missed" is built (2026-12-24). The rest is stages 5 and 6.

**Only some students, practice what you missed, and groups** (agreed with Nic
2026-12-21; groups students make, Nic 2026-12-22)

- Give work to only some students (make-up tests, other versions), with different
  dates for some: **built 2026-12-24** (`docs/some-students-design.md`).
- "Practice what you missed" after a quiz or test: **built 2026-12-24**
  (`docs/after-score-design.md`). The teacher chooses on each one, with a course
  default, whether it's on and whether it earns points back. Later: the same after
  practice, labs and typed-in scores, if teachers ask.
- Student groups (lab tables, teams students pick, lists only the teacher sees),
  with one hand-in for a group: **built 2026-12-24** (same design). Later, if teachers
  ask: one 3D lab for a group.

**Next steps: different next work depending on the score** (Nic, 2026-12-22, was
item 5; Canvas calls it "Mastery Paths")

After a quiz, test or practice, each student gets the next work that fits how
they did: for example, below 60% the review set, 60–85% more practice, above
85% a challenge.

- The teacher sets the score ranges and picks the work for each; a range can
  also offer the student a choice.
- It can go by skill level instead of score: "not yet Proficient in Moles"
  gets Moles practice.
- **On-screen name:** never Canvas's name (see CLAUDE.md, wording). Suggested:
  **Next steps**. Not "paths" either, which is game mode's Choose your path.
- Builds on "Give work to only some students" and "Practice what you missed"
  (Canvas course features, "Also agreed"), and goes with "Finish in order"
  locks (2026-12-19). Work a student wasn't given must never count as Missing.

**Finish in order** (Nic, 2026-12-19)

Canvas-style module prerequisites and requirements: a unit setting so
students must finish its items in order. Decided later (Nic, 2026-12-19).

### 5. Grades people can follow

Part credit, letter grades, By skill, extra credit for stars, hints and Hard cards
all change a grade or a skill level. They share one page and one explanation,
"How your grade is worked out", short enough for a parent to follow in a minute.
A new rule isn't ready until it fits there in a sentence.

**Part credit in practice** (Nic, 2026-12-23)

- Reaching Proficient stays the only way to get 100% for a skill.
- Suggested rule, to check with worked examples in the design: until Proficient, a
  skill earns the number right in the last 10, out of 10, up to 90%. Someone with
  8 of the last 10 right has 80%, not 0%. The practice grade is the average of its
  skills.
- The best result by the due date still counts, so more practice never lowers a
  grade.
- The progress bar and every "so far" number show the same thing.
- One rule together with hints (2026-12-05, item 1), and Easy and Hard cards
  (2026-12-15). Extra credit for stars stays off by default, and stars always look
  separate from the grade.

**The page, in this order** (agreed 2026-12-23)

1. The grade, the letter and the recent change.
2. What to do next: missing work, then the fastest wins, each with a button.
3. "What do I need?" and "Try a score".
4. Every score, split into Missing, Waiting for a score, and Scored, with all the
   feedback one tap away.
5. How it's worked out, folded.

**Class comparison** (decided 2026-12-23): the sentence and a simple bar first,
then "See the box plot". The teacher can turn it off for each class (Nic,
2026-12-23), and it's hidden when only a few students have scores (suggested:
fewer than 10). Also suggested: a way for the student to hide it, and never on the
overall class grade.

**Observers** (parents, guardians, tutors) see the same page, read only, "What if"
included (Nic, 2026-12-23).

**A better grades view for students and observers** (Nic, 2026-12-23, was item 1):
built Dec 24, 2026, live the same day. `docs/grades-page-design.md`,
hand test in `docs/review/grades-page.md`. It has the page above, "What if", the
class comparison with its box plot and the teacher's switch, sort and filter, when
work was handed in, New on new scores, Print or save as PDF, and the same page for
observers of one or several students.

**"What do I need?"** (agreed with Nic 2026-12-21, was Canvas course features,
item 2)

- **Done, live Dec 22, 2026** (`docs/class-grade-design.md`): a Grades tab for
  students on each class, with the letter. **The three points below: built Dec 24, 2026**
  (`docs/grades-page-design.md`).
- "What do I need?": student picks a goal (A, B, 85%) and sees what it
  takes on the work still to come, or the best possible grade.
- Fastest wins first: "2 more skills to Proficient in Moles practice:
  +3% overall", with a Practice button.
- Try a score: pretend scores on any item, live overall grade, "Pretend
  scores, not saved" bar, Reset. Never stored; unreleased scores stay out.

**Skills grading** (Nic, 2026-12-21, was Canvas course features, item 8)

Nic: needed (Dec 21). Class setting "How are grades worked out?": Points
and percents (default) or By skill. Each skill gets a level from all its
evidence (practice, tagged test questions, lab objectives), newest
counting most. Grades gets an Items | Skills switch; a pre-filled table
turns skill levels into the report-card grade. Never "mastery" on screen.

### 6. Support profile

One place per student for everything that helps them work. It applies to practice,
quizzes, labs, videos and the Mac app for locked tests, without setting it twice.

- **The teacher sets** accommodations. **The student sets** reading and display,
  in Profile. A student's own settings never remove an accommodation.
- The locked Mac app must allow what the profile allows (2026-12-07, item 1).

**Accommodations** (agreed with Nic 2026-12-21, was in Canvas course features,
item 6)

- Accommodations per student, class-wide: extra time (today per test),
  calculator always on, reference sheet always on, read-aloud. New tests
  pick them up; the roster shows an "Accommodations" tag.

**Reading, display and calm mode** (Nic, 2026-12-22, was in item 2)

- **Reading and display** (from Canvas's feature options): captions on by
  default, a dyslexia-friendly font, higher contrast, underlined links,
  read aloud (Canvas has Microsoft Immersive Reader), and keep messages on
  screen until they're closed.
- **Calm mode:** turn off celebration animations, whatever the device's own
  reduce-motion setting says.

### 7. Help

One **Help** button for getting help, reporting a problem and sending an idea.
The word **Reports** is kept for information about classes and grades, so these
are called "problems and ideas" on screen. An admin sees them with the other admin
pages.

**Built 2026-12-24** (`docs/help-design.md`), live the same day. What's left is under "Later".

**Something's broken, something's confusing, I have an idea** (Nic, 2026-12-22,
was item 3; first agreed 2026-12-21)

Extends the planned feedback button (`docs/ux-principles.md`, "How we keep
checking").

- One **Help** button on every page: "Something's broken", "Something's
  confusing" or "I have an idea".
- The page, browser and time are filled in; a picture of the screen is
  optional. A student's report never includes other students' names or grades.
- Reports land in one list for Nic, with New, Planned, Fixed and Won't do.
  The person sees when theirs changes.
- Later: teachers can see ideas others sent and vote for them.
- Later: old pictures are taken away by themselves.
- The planned feedback button, built with the student Grades tab (bugs and
  feature requests: see 2026-12-22, item 3).
- **Reports** sent through Help (item 3).

### Save changes on work students can open (approved by Nic 2026-12-23)

Drafts save by themselves. Once students can open something, edits wait for
**Save changes**. The rule, for every feature, is the table in
`docs/ux-principles.md` §5.

- **Live (Dec 23, 2026):** dates and category weights wait for a click
  (`docs/review/confirm-dates-and-weights.md`).
- **Live (Dec 23, 2026):** the bar along the bottom, what changed, cancel,
  asking on leaving, and what a student sees partway through
  (`docs/review/save-changes.md`).

## Live recently (updated 2026-12-12)

- **School calendar** (live 2026-12-10): a Google Calendar or a school
  website calendar link, kinds of day, and bell times by weekday. Design:
  `docs/review/school-calendar.md`, `docs/review/calendar-weekday-times.md`,
  `docs/review/hotfix-calendar-source.md`.
- **One-page builder, steps 1–7** (`docs/one-page-builder-design.md` §16):
  steps 1–4 live 2026-12-11, steps 5–7 live 2026-12-12. Notes:
  `docs/review/builder.md`, `docs/review/builder-2.md`. This includes:
  - **the late and missing work policy and the grade lock** (step 6;
    item 9 of 2026-12-09 below);
  - **class-wide attempts, with Average** (step 7; item 3 of 2026-12-09
    below).
- **One-page builder, steps 8–10** (live 2026-12-12; notes:
  `docs/review/builder-3.md`): the student calculator and movable
  reference-sheet windows (item 4 of 2026-12-09 below), the practice page,
  and printing assessments.

## Titration lab: fix before it's ready (MVP, found 2026-12-09)

**Done: items 1–7 live 2026-12-09** (lab MVP; design and what was built in
`docs/lab-mvp-plan.md`, scoring in `docs/titration-lab.md`). Kept here for
the record.

Found in a full guided run of an assigned lab (items 1–4), plus grading
changes decided the same day (items 5–7). The lab isn't considered ready
for students until these are done.

### 1. Running out of NaOH

**Done, live 2026-12-09.**

- **Early NaOH isn't stopped.** In guided mode a student could run lots of
  NaOH out of the burette before the step that calls for it. Opening the
  stopcock before that step should get a Salty reply ("Not yet…", new
  wording on repeats), and it should count as a technique mistake (first
  one free, repeats cost points).
- **Empty burette mid-trial goes unnoticed.** When the burette ran out
  during a trial, Salty said nothing and the student was stuck. Detect it,
  have Salty tell them to refill and start the trial over (with the usual
  "Your turn" highlight), and never score that trial.
- **Prevention:** before a trial starts, if the initial reading leaves too
  little NaOH to reach the expected endpoint (estimate from the attempt's
  unknown, with a margin), Salty suggests refilling first.
- Free play: the same situations get a short note (no Salty).

### 2. Stale "no indicator" reminder

**Done, live 2026-12-09.**

- If the student starts titrating without indicator, Salty says so and
  that reminder becomes the task (with "Your turn" on the stopcock). After
  the student adds the indicator, the reminder and highlight stay.
- Fix: when the problem a reminder is about is solved, clear it, add a
  short acknowledgment ("That's better: now we'll be able to see the
  endpoint."), and restore the step's own task and highlight. Check every
  reminder that becomes the task (no indicator, keep swirling, stop
  swirling, any others).

### 3. "New trial" during an unfinished trial

**Done, live 2026-12-09.**

- It should start **that same trial over**: ask first ("Start Trial 1
  over? Its readings will be cleared."), clear that trial's readings on
  the computer, give a fresh 25.00 mL sample and a refilled burette, keep
  the same trial number, and log it (for example `trial_restarted`).
  Restarting doesn't cost points by itself. Finished trials never change.
  Same in free play.

### 4. Negative titres (safety net)

**Done, live 2026-12-09.**

- A full run produced Initial 35.50, Final 26.70, Titre −8.80: the burette
  was refilled mid-trial but the old initial reading stayed.
- Refilling during an unfinished trial should only happen by restarting
  the trial (clicking the NaOH bottle mid-trial asks "Start Trial N
  over?").
- A final reading lower than or equal to the initial reading is refused
  (Salty explains in guided mode; a short note in free play) and never
  recorded.
- "Calculate titre" never gives a zero or negative titre, and scoring
  ignores any such trial.

### 5. Completion-only credit (teacher setting)

**Done, live 2026-12-09.** As built, work handed in only after the deadline
shows **Late** (not Missing) for every kind of work, at 0 until the teacher
acts; "Accept late work" counts a late lab as on time.

- When assigning a lab to a period, the teacher can choose how it's
  graded: **Score** (the rubric), **Completion** (full points for
  finishing), or **Not graded**.
- **Completion:** any **guided attempt handed in by the due date** gets
  100%. Handed in after the due date shows as Late, as for scored labs.
- The student still gets the full score report, so they can learn from
  it; only the grade is completion.
- Shown in Grades as "Complete" (or the %), and the CSV as 100.
- Decided 2026-12-09.

### 6. Check and retry calculations before handing in

**Done, live 2026-12-09.**

- On the results sheet, a **"Check my answers"** button marks each
  calculation ✓ or "Not quite", **without showing the correct value**.
- "Not quite" says which part is off (the number, the units, or the
  significant figures), so the student knows what to look at.
- **Up to 3 checks per answer. Right on any of the 3 tries = full points**
  for that answer. After the 3rd miss the box locks.
- The true concentration and correct values are only shown after Hand in,
  as today.
- Each check is logged, so the teacher's report shows how many tries each
  answer took.
- Decided 2026-12-09.

### 7. Gentler scoring: fewer points for Results, more for Technique

**Done, live 2026-12-09** as rubric 2.0.0. As built, Technique is **6
checks × 5** (the sixth: opening the stopcock too early), not 5 × 6.

A virtual burette is hard to control precisely, so students shouldn't
lose many points for it. They should earn more "free" points just for
working through the lab properly.

| Area | Now | New |
|---|---|---|
| Technique | 15 (5 checks × 3) | **30** (5 checks × 6) |
| Burette readings | 30 | 30 |
| Results | 30 | **15**, with looser limits |
| Calculations and questions | 25 | 25 (with retries, item 6) |

New Results limits (15 points):
- **Endpoint (5):** a trial overshoots only if more than **0.20 mL** went
  in past the endpoint; −2 per overshot trial (minimum 0).
- **Precision (5):** best two trials within **0.20 mL** = 5, within
  **0.40 mL** = 3, otherwise 0.
- **Accuracy (5):** within **5%** of the true concentration = 5, within
  **10%** = 3, otherwise 0.

The corrections rule stays: the first time Salty corrects a mistake is
free; repeats cost points. Update the "Scoring rubric" section of
`docs/titration-lab.md` and the scoring module together. Decided
2026-12-09.

## Density lab: fix before it opens (found 2026-12-18)

Found in Nic's hand test of `density-balance`. Parked: Nic wants to get back
to the course side first. Density stays Coming soon until these are done.
**Items 1 and 2 done** (built 2026-12-21,
`docs/review/density-fixes.md`); item 3 still needs Nic's list.

### 1. The cylinder glows too early

Picking up sample 1 in guided mode makes both the balance and the cylinder
glow as places it can go. At that step only the balance is right (the
sample has to be weighed first), so in guided mode only the balance should
glow. Free play can keep both.

### 2. The meniscus looks flat

The water in the graduated cylinder has a flat top. It should curve like the
meniscus in titration's burette, so students practice reading the bottom of
the curve at eye level.

### 3. Other errors Nic saw

Nic noticed more problems in this hand test but didn't list them yet.
**Built and live in Preview 2026-12-24** (`docs/review/density-bar.md`): the lab was
played beside titration and what fell short was fixed. Still open: Nic's
own list, if the hand test there doesn't cover it. Density stays Coming
soon until Nic says otherwise.

### 4. The labs' speed test has no room to spare (found 2026-12-24)

Both labs can draw about 40 pictures a second on this Mac at low graphics,
but its screen then shows exactly 30, and the test's limit is also 30. One
late picture fails it. Better: measure without the screen's limit, and
separately make both labs lighter.

## Canvas course features, done better (agreed with Nic 2026-12-21)

Nic said yes to all of these (Claude Doc "Canvas course features STEMwise
is missing", https://claude.ai/artifact/9rUsiswDw8N5YYyGnudabm). Each gets
its own design doc before any code. Build in this order:

### 1. Overall grade, letter grades and quarters (first: the rest needs it)

- **Live** (`docs/class-grade-design.md`):
  the overall grade per student, on Grades and on the student's Grades page.
- **Done, live Dec 22, 2026** (`docs/letter-grades-semesters-design.md`, which replaces the three points
  below): excused work, letter grades, drop the lowest, semester dates, closing
  a semester, and quarters with the other choices.
- Letter grades: a scale in Class settings, default 90/80/70/60 with no
  plus/minus, editable.
- Quarters or semesters filled in from the school calendar, never typed
  twice. Grades opens on the current one. A closed quarter's grade locks.
- Drop the lowest N in a category, told to the student in words.

### 2. Student Grades tab with "What do I need?" (replaces Canvas What-if)

**Merged 2026-12-23** into "Designed as one" › 5. Grades people can follow.

### 3. Test student and Student view (one feature)

- **Done, live Dec 22, 2026** (see
  `docs/student-view-design.md`, `docs/review/student-view.md`).
- Later: "Pretend it's…" a date; Reset for a single item.

### 4. Change any grade from the Grades tab, and Grades view options

- Click any cell: a panel right there with Change grade (reason only the
  teacher sees, note to the student), Excuse (**built**, see 1), Extend due date, Open work,
  and the cell's history in words. Same for every kind of item.
- Type scores down a column like a spreadsheet (paper work); arrow keys
  move, Enter opens the panel.
- Overall grade override per student, with a reason.
- **Live** (Dec 23, 2026; `docs/review/score-changes.md`), in each
  item's menu on Grades: Fill in empty scores, Curve scores (both with a
  preview and Undo) and Hide scores from students.
- **Live** (Dec 23, 2026; `docs/gradebook-typing-design.md`): type grades
  and statuses in the cells, with a note to the student and each grade's history.
- Download everyone's hand-ins for one item at once.
- **Live** (branch `claude/project-thread-g6ai23`,
  `docs/review/gradebook-feedback.md`): filters (Missing, Late and more),
  points or percent, and names and period labels that stay put.
- One View menu, remembered per teacher: sort (last name, first name,
  grade), show (everything / only Missing and Late / below a grade),
  columns by (unit order, category, due date), scores as (percent, points,
  words), compact rows, names and header stay put while scrolling.
- **Live** (Dec 22, 2026; `docs/review/gradebook-column-widths.md`): column widths,
  and a menu on each item's heading: due dates by period, sort, message students
  who are missing it or scored under X%, grade, share.
- The grader says "Scores hidden from students · 22 of 28 graded ·
  Release 22 scores". Labs and videos keep showing scores right away (no
  new setting).

### 5. Class news (announcements done better)

**Merged 2026-12-23** into "Designed as one" › 2. Notifications and class news.

### 6. Accommodations once per student, co-teachers, private notes

- Accommodations: see "Designed as one" › 6. Support profile.
- **Co-teachers, helpers and private notes: built 2026-12-24**
  (`docs/co-teachers-design.md`).
- Class settings › Teachers: invite a Co-teacher (everything) or a Helper
  (see and grade, can't change settings or delete).
- A private note per student on their page, teachers only.

### 7. "Ask about this", then a Class question item (discussions done better)

**Merged 2026-12-23** into "Designed as one" › 3. Class conversation.

### 8. Skills grading (a class option)

**Merged 2026-12-23** into "Designed as one" › 5. Grades people can follow.

### Also agreed (smaller)

- Moved to "Designed as one" (2026-12-23): give work to only some students,
  "Practice what you missed" and student groups (4); the feedback button (7).
- Accessibility check in the one editor ("2 things to fix").

Skipped on purpose: Canvas Inbox, Attendance, Conferences, Collaborations,
separate Pages/Files/Outcomes areas, Blueprint courses, analytics charts.

## New ideas (2026-12-29): STEMwise on phones

Nic wants a phone app here for eventually. In this order:

- [ ] **Before real students: an icon and notifications, from the website.** A person can add
  STEMwise to their phone's home screen, and choose to be told there about things like a score or
  something due tomorrow. It uses the one list and the one page of choices in "Designed as one" › 2.
- [ ] **Later: an iPhone and Android app,** if families or students still want one after that. It has
  to be approved by the app stores and kept up to date for both, and Apple's developer account costs money.

## New ideas (2026-12-28): Anatomy for a whole college course

- [ ] **Bones, with the key parts of each** (Nic, 2026-12-28) on the dissection table. The shoulder
  and arm, the hip and leg, the spine and chest, and the skull are built (`docs/labs/dissection-lab.md`,
  live since 2026-12-29).

- [ ] **Every major part of a college human anatomy course** (Nic, 2026-12-28) on the dissection
  table. Order, free models and gaps: https://claude.ai/artifact/5gwWkescSG8sQXLGjAMeEg

## New ideas (2026-12-27): Virtual anatomy lab

- [ ] **A virtual human anatomy lab** (Nic, 2026-12-27) at the hologram table: explore a body in
  layers, name the lit part, a beating heart, put the organs back. A demo for review is in
  `demo/anatomy` (not part of the app). Still to choose: which activities come first, and whether
  a credit for the free 3D models can sit in the lab's Menu. Later: breathing, muscles in pairs,
  digestion, body detective. Needs its own design and Nic's OK before any code.
  Nic's direction (2026-12-27): it should feel like a dissection table. Zoom in on one region
  (abs, upper arm, forearm, legs), peel its muscles back layer by layer, and practice each one's
  name, action, origin and insertion. The demo now does this for the abs.
  **Built 2026-12-28, live since 2026-12-29:** the dissection table with the abs, upper arm, forearm,
  thigh and lower leg (`docs/labs/dissection-lab.md`).

## New ideas (2026-12-24)

- [x] **Two teachers with the same name.** "Add a teacher" and sharing a rubric show the email under
  a name more than one teacher has. Built and live 2026-12-24 (`docs/review/co-teacher-fixes.md`).

## New ideas (2026-12-24): Materials and Find

- [ ] **Recently deleted:** a list in Materials of what was removed from a class in the
  last 30 days, each with "Bring back". Some removals are permanent today
  (`docs/materials-design.md`).

## New ideas (2026-12-23)

### 1. A better grades view for students and observers

**Merged 2026-12-23** into "Designed as one" › 5. Grades people can follow.

### 2. Full rubrics

**Built 2026-12-24** (`docs/rubrics-design.md`). Left:
linking a row to a skill (below).

Nic asked for rubrics on Dec 23. A simple kind is already live, so this makes
it complete instead of starting over. Nic has no rubric of their own to copy:
**build what Canvas's rubrics can do** (2026-12-23). Extras marked "beyond Canvas"
come after that.

**Live today, on hand-ins only:** up to 20 rows, each with a name and points,
that add up to the hand-in's points. Students can open "How it's scored" on the
hand-in's page. The grader has point buttons for each row, and students see
their points per row once scores are shown.

**New**

- **Levels in each row:** for example Complete 4, Partly 2, Missing 0, each with
  a short description of what that work looks like. Click a level to score the
  row, or type any points in between. A row can still be points only.
- **A level can cover a range of points,** such as 3 to 4.
- **A comment on a row,** next to its score. A rubric can also be comments only,
  with no levels.
- **No points:** a rubric can be for feedback only and not set the score. Then the
  teacher can also hide the rubric's total from students.
- **Building one:** copy a row or a whole rubric, drag rows and levels into order,
  and show levels high to low or low to high.
- **Rubrics belong to a class,** and can be shared with other classes (Nic,
  2026-12-23). Each class has its list, showing where each rubric is used. An old
  one can be put away without changing work that uses it.
- **Sharing makes a copy,** so changing it in one class never changes another, or
  work already set up (suggested). Suggested: at first, only between a teacher's
  own classes. Other teachers' classes go with shared comments (2026-12-18, item
  4).
- **Students score themselves** with the rubric after handing in, if the teacher
  turns it on. The teacher sees it while grading, and it never changes the grade.
- **Import a rubric from a spreadsheet,** and download one.
- **On more kinds of work:** written answers on quizzes and tests, and typed or
  file hand-ins, as each is built. Labs keep their own scoring.
- **For students:** the whole rubric before they start, and the level they
  reached, its description and the comment once scores are shared. A parent sees
  what the student sees. On a phone, each row stacks instead of scrolling
  sideways.
- **For the teacher:** how the class did on each row, so it's clear what to
  reteach (suggested, beyond Canvas).
- **Link a row to a skill,** so it counts as evidence in skills grading
  (suggested; "Designed as one" › 5). Canvas does this with outcomes (item 3).
- **Changing a rubric after grading started** never changes scores already given.
  STEMwise says how many students were graded with the old one.

**Rubrics from a Canvas course:** built 2026-12-24, see
`docs/canvas-course-import-plan.md` §2.2.

**Order:** levels, comments and the class's list on hand-ins first, then the rest
of what Canvas has, then the Canvas import, then the other kinds of work.

### 3. Standards on skills, and Canvas outcomes (later, low priority)

Nic asked on Dec 23 whether Canvas outcomes need a match in STEMwise. A Canvas
outcome is a learning goal, such as "Can balance chemical equations". Teachers
attach outcomes to questions or rubric rows, and Canvas shows how each student
is doing on each one, apart from the grade.

- **Skills already do most of this:** every bank question belongs to a skill, and
  each student has a level in it. So no second system, and no separate Outcomes
  area.
- **What's missing is official standards,** such as NGSS, where one standard
  often covers several skills. A teacher or admin could tag a skill with one or
  more standards. Optional, and out of the way for anyone who doesn't use it.
- **Later still:** progress by standard, for a class or the whole school, worked
  out from the skill levels.
- **Canvas import:** a course's outcomes come over as these tags, matched to
  skills in the review step. Rubric rows tied to an outcome keep the link (item
  2). Today the import only counts outcomes and lists them as left behind.

**Before building:** find out whether the school reports on standards (Nic
thinks not, but isn't sure), and get a Canvas export that has outcomes. The
course tested so far has none.

## New ideas (2026-12-22): more from Canvas, settings and admin

Nic's list, with screenshots of Canvas's account menu, feature options and
course settings. Not in build order. Items marked "suggested" are proposals
for Nic to keep or drop when each design doc is written.

### 1. Canvas import: old quizzes too, not just New Quizzes

**Required.** Both imports (the whole course, and one quiz on its own) must
bring over Canvas's old quizzes (Classic Quizzes) and their question banks as
well as New Quizzes do.

- Today the reader is written for both kinds, but old quizzes were only
  tested with made-up files: Nic's own course has only New Quizzes
  (`docs/review/canvas-course-import.md`, "Not tested").
- **Needs first:** a real course export, and a single-quiz export, from a
  teacher who still uses old quizzes. Compare every question with Canvas:
  type, wording, pictures, points, right answers and "pick N from a bank".
- Done (2026-12-23): compared with a real older course, and the one-quiz import
  gives the steps for both kinds. Left: formula questions.
- Anything an old quiz has that STEMwise can't hold is listed in the import
  report, never dropped silently.

### 2. Profile and personal settings

The Profile page today has the name, account, school calendar, test alerts,
family access and tutorials. Add, for teachers and students:

- **Notifications:** see "Designed as one" › 2.
- **Profile:** a picture and pronouns, both optional (suggested).
- **Reading and display,** and **calm mode:** see "Designed as one" › 6.
- **Keyboard shortcuts** on or off.
- **My files:** everything the person has uploaded, with the space it uses
  (suggested).
- **Sign in on my phone:** a QR code that signs the person in on their phone.
  Needs a security review: one use, expires in minutes.
- **Portfolio:** a student collects their best work across classes. Later.

Skip (suggested): spreadsheet separator options, and opening to-dos in a new
tab. Links the school adds to the menu are in item 7.

### 3. Report a bug, ask for a feature

**Merged 2026-12-23** into "Designed as one" › 7. Help.

### 4. Discussion boards

**Merged 2026-12-23** into "Designed as one" › 3. Class conversation.

### 5. Different next work depending on the score (Canvas "Mastery Paths")

**Merged 2026-12-23** into "Designed as one" › 4. Who gets this, and when.

### 6. Class news by email

**Merged 2026-12-23** into "Designed as one" › 2. Notifications and class news.

### 7. More class settings

From Canvas's course settings page:

- **Check links:** find broken links in the class's resources, instructions
  and syllabus, with a link to fix each one.
- **Export a class:** download its content as a file, as a backup or to give
  to another teacher.
- **People in this class:** counts of students, teachers, helpers and linked
  parents at a glance.
- **Hide from students:** the class box plot (2026-12-23, item 1), and which
  period classmates are in.
- **Hide totals** isn't planned: Nic decided students always see the class
  grade once their first score is released.

### 8. More admin pages

The Admin page today has teachers and invitations, family links, grading
settings, semesters and closing a semester. Nic asked for more without a list,
so these are all suggested:

- ~~**People:** search everyone in the school; fix a name, turn off an account,
  make someone an admin.~~ Built (`docs/admin-pages-design.md`).
- **Classes:** every class with its teacher and size; move a class to another
  teacher when one leaves; archive a school year.
- **School news:** one post to every class or every teacher (Canvas "Global
  Announcements").
- **School defaults:** which features are on, and links the school adds to the
  menu.
- **Storage and usage:** space used by teacher, and how many people are active.
- **Activity log:** who changed what in admin settings.
- Problems and ideas sent through Help: see "Designed as one" › 7.

Admins still don't see students' work in other teachers' classes
(`docs/roles-design.md`).

### 9. One question at a time: the course default

- **Already live** for each assessment: Settings › During the assessment ›
  "Show one question at a time", with "Students can go back to earlier
  questions" (`docs/one-page-builder-design.md` §9–10).
- **Missing:** the same two switches in Class settings › Course defaults ›
  Assessments, so new assessments start that way. The database already stores
  both defaults (off, and going back allowed); only the page doesn't show them.
- As with the other defaults, changing it affects new assessments only, and
  each assessment can still be set differently. Small batch.

### 10. Arrange your own Home

**Merged 2026-12-23** into "Designed as one" › 1. Home.

## New ideas (2026-12-22): more contrast on Grades and Units

**Done (Dec 2026):** the new look for the whole site ("look 15"), on
`claude/project-thread-gg6uio`; see `docs/ux-principles.md` §11 and
`docs/review/new-look.md`. From Nic's gradebook feedback:

- **Grades:** rows, period groups, averages and the header are all nearly the
  same white and gray, so it's hard to tell them apart. Period rows, average
  rows and the student column need to stand out, and so does the edge where
  columns slide under the names.
- **Units:** the same. The unit's header, its days, the cards in each day and
  "Skills in this unit" run together.
- Look at the other pages too: Nic called Grades "another example" of it.
  Best done once, as a change to the shared colors and borders.

## New ideas (2026-12-21): small things seen in the hand test

None of these stops anyone; found while testing the live site.

- ~~**Canceled changes can come back** after an immediate reload.~~ Fixed
  2026-12-26, live (`docs/review/canceled-changes.md`).
- **Grader:** "/ 5" beside Total wraps onto a second line.
- **Units:** after "+ Add to unit → File", the form opens at the bottom of
  the unit, often off screen. Scroll to it.
- **Practice preview:** "Saved · 0 of 17 answered" shows next to "nothing is
  saved".
- **Hand-in, just assigned:** the name is selected, so typing renames it.
- **Assigned items** still show "Students see nothing until you Assign".
  (Belongs with the saving work: build order, stage 0.)
- **Periods & dates:** the "Last time to hand in" box sits a little higher
  than the others.
- **Picture panel** stays open after a picture is added.
- ~~**Density lab:** the tooltip says "Put the sample 3 back".~~ Fixed
  2026-12-24 (`docs/review/density-bar.md`).
- **Student hand-in and video pages** show the type as a colored pill, not
  the gray icon and word used elsewhere.

## New ideas (2026-12-21)

### Hand-in instructions in the one editor — live (built Dec 21; see `docs/review/hand-in-editor.md`)

A hand-in's instructions are still a plain text box. Students read them,
so they should use the one rich-text editor like every other instruction
(bold, lists, links, pictures). Needs a new column and the editor's file
rules. Found during the Dec 21 release merge
(`docs/review/release-dec20.md`).

## New ideas (2026-12-19)

### Random N from a skill, pulling a whole passage group

**Built 2026-12-21 (option A):** `docs/review/passage-draw.md`.

When a test draws a random number of questions from a skill, a question
that goes with a shared passage brings the whole passage group with it.
(From `docs/canvas-import-phase-2-design.md`.)

### "Finish in order" locks

**Merged 2026-12-23** into "Designed as one" › 4. Who gets this, and when.

## New ideas (2026-12-19): pictures in questions

Left for later when pictures in questions were built
(`docs/review/question-pictures.md`):

- **A bank filter "Pictures without a description"**, so a teacher can
  find the pictures students using screen readers can't hear. **Built
  2026-12-20, live:** `docs/review/pictures-no-description.md`.
- **Clean up abandoned pictures** (**built 2026-12-21:**
  `docs/review/picture-cleanup.md`): a picture uploaded in the editor and
  never saved stays in storage and counts toward the teacher's 1 GB.
  Remove such files after a day or so.
- **Pictures in the test builder's quick "Write new" form** (today they're
  added in the question bank editor). **Built 2026-12-20, live:**
  `docs/review/pictures-no-description.md`.
- **Pictures in the single-quiz Canvas import** (Skills › Import from
  Canvas). The course import brings them (P2); the single-quiz import still
  leaves questions with pictures behind. **Built 2026-12-20,
  live:** `docs/review/quiz-import-pictures.md`.
- **Pictures in unit-video questions.** Video questions have no pictures
  yet, so a bank question with pictures can't be added to a video
  (`docs/review/video-number-answers.md`, decision 7). Add the question
  editor's picture tools to the video's question editor, and let students
  of the period see them. **Built 2026-12-20, live:**
  `docs/review/video-question-pictures.md`.
- **Clean up pictures from canceled Canvas imports** (**built 2026-12-21**,
  same batch) (same clean-up as
  abandoned uploads).

## New ideas (2026-12-18)

### Molecule building lab

A lab for covalent compounds: students build molecules, see the electrons
in each bond, see the molecular geometry, and rotate the molecule in 3D.
Meets the titration lab bar (3D room, Salty, shared lab shell). This one lab
also covers the Lewis structure builder and the 3D molecular shape builder
under Earlier ideas (merged 2026-12-23).

### Rich text everywhere

The base standard: everywhere a teacher writes something students read,
they get the rich editor at the right level (Full, Question, Short).
Designed: `docs/resources-design.md` §1a; queued as R1 and R1b.

### Leaving Canvas: what's still missing

What a teacher still needs from Canvas once STEMwise replaces it:

- Module headers and website links: the Units page redesign's Heading,
  Link and File items. **Designed:** `docs/units-page-design.md`
  (queued as U2 and U3).
- Assignment groups and weights: gradebook categories.
- Typed essays, and hot spot, matching, dropdowns, ordering and categorizing
  questions: built (`docs/review/question-types.md`, parts 5 to 8).
- Rubrics: see 2026-12-23, item 2. Outcomes: see 2026-12-23, item 3.
- Discussions and announcements: decided, see "Designed as one" › 2 and 3.
- LTI apps, as links only.
- Locking modules in order: see "Finish in order" in "Designed as one" › 4.
- **Blockers:** grades to the school's SIS, and video hosting; rosters and
  school sign-in (see High priority); parent access, email reminders and
  messaging.

### 1. Grader for other item kinds (labs, typed answers)

The hand-in grader (`docs/hand-in-grader-calendar-design.md`, Part 2) used
for other kinds of items too: labs and typed answers.

### 2. Typed or file hand-ins (Docs, slides)

Hand-ins that are typed or a file (a Google Doc, slides) instead of photos
of paper.

Word files and the choice of file types per hand-in are live (Dec 23, 2026)
(`docs/review/hand-in-file-types.md`). Left: typed, Google Docs, slides.

### 3. Peer review of hand-ins

Students review each other's hand-ins.

### 4. Teacher's saved comments shared across a department

Teachers share their saved grader comments with others in their
department.

### 5. Partial credit for sig figs and units in number answers

A number answer with the right number but the wrong significant figures or
units earns part of the credit (today it's simply wrong, with a hint). See
`docs/number-and-picture-questions-design.md`.

### 6. Formula questions with changing numbers

Number questions whose numbers change for each student (Canvas "formula"
questions), with the answer worked out from a formula. Build together with
2026-12-03, item 1 (numbers from the periodic table).

### 7. Hot spot questions (built: `docs/review/question-types.md`, part 7)

Students click the right spot on a picture (74 such questions in the Canvas
export). Builds on pictures in questions.

## New ideas (2026-12-17)

### 1. Unit videos with questions (designed)

A video in a unit, with questions that pause it, graded like other items.
**Designed:** `docs/unit-videos-design.md` (agreed with Nic 2026-12-17).
Queued as batches V1–V3 in `docs/queue.md`.

### 2. Upload video files to a unit video

Upload video files to a unit video (needs storage + a streaming copy +
captions; links only for now).

**Designed:** `docs/resources-design.md` §5, queued as R6. Waiting on the
video hosting decision.

## New ideas (added 2026-12-17): Canvas import

### 1. Importing from Canvas: what's next

Phase 1 is live. Later phases,
and which question types would bring the most over, are in
`docs/canvas-course-import-plan.md` §7. Number answers (284 questions in the
real course) and pictures (181) come first. Old quizzes (Classic Quizzes):
see 2026-12-22, item 1.

## New ideas (added 2026-12-16)

### 1. Density lab: fast enough before it opens

**Must be done before students can open the density lab:** it draws at
least 30 frames a second. The speed pass is in
`docs/queue.md`.

On the new Mac (Intel Iris Plus graphics) it draws 26 to 27, where titration
draws 41 to 44. On the old Mac it drew 40. It hasn't been tried on a
Chromebook.

**Speed pass live** (2026-12-17, branch `density-speed`): about
40 on the new Mac. Done.

Dropped Dec 18, 2026 (Nic): no school Chromebooks will be available, so there is no Chromebook try. The speed bar is spec 41: 30+ frames a second on the Mac.

### 2. Class settings: an early click is never silently ignored (small batch)

On the class settings page, a click that comes before the page is ready can
do nothing: the switch doesn't move and nothing is saved. Either the
switches wait until the page is ready (and look like they're waiting), or
the click still saves.

Found by browser test 24 on 2026-12-16 ("Weight the categories", clicked
about half a second after a reload). It happened once, then passed three
times, so the batch needs a test that slows the page down on purpose.

**Done, live 2026-12-17** (branch `settings-early-clicks`): the
controls wait, and look it.

## New ideas (added 2026-12-15)

### 1. Game mode for practice

Practice from question banks is the most common homework, so make it more
fun. Points, looks and the class goal never change grades; the easy/hard
path below does change how Proficient is reached. Agreed with Nic
2026-12-15. Builds on "Visible progress" in Game-like review formats below.

**Ground rule:** reward accuracy and coming back, never raw speed or
volume. Fast answers already put students on watch
(`docs/practice-integrity-design.md` §4.4), so speed is never rewarded
beyond the existing Fluent status. Nothing here changes grades.

- **Next-goal meter (build first).** *Built 2026-12-16, branch `game-meter`,
  live 2026-12-17; design for all the steps: `docs/game-mode-design.md`.* On each card, show how close the
  student is to Proficient under the current rule ("3 more right puts you
  at Proficient"), and celebrate when they get there.
- **Points, kept out of the gradebook.** Points for right answers, a bonus
  for getting right a question missed before, bigger rewards for reaching
  Proficient or Fluent and for coming back on a later day. Daily cap so
  grinding doesn't pay; voided cards earn nothing.
- **Class goal, not a leaderboard.** A boss-battle bar per period ("Period 3
  has defeated 412 of 500 this unit"), announced by Salty, with optional
  period-vs-period comparison. No ranking of individual students.
- **Game look** (how the practice screen looks):
  - a class setting, on by default, for practice only; each student can
    switch back to the plain look; quizzes and tests always stay plain;
  - practice as a "run": a short mission screen at the start, a results
    screen at the end (points, cards, the class bar);
  - right answer: quick pop, "+10", combo counter; wrong answer: gentle
    shake and Salty pointing to the explanation (no buzzer);
  - Salty on screen reacting to streaks, comebacks and Proficient (reuse
    the lab's Salty panel);
  - bolder colors, a beaker-shaped progress bar, short celebrations for
    Proficient, Fluent and new cards;
  - sound optional, off by default; respects reduce-motion; every status
    still has a word; CSS effects only, fast on a school Chromebook.
- **Later, depending on how students react:** practice streaks counted in
  school days (from the school calendar, with an occasional free skip day),
  and a card to collect for each skill (shiny at Fluent; "needs a refresh"
  instead of being taken away if the student slips below Proficient).
- **Still to decide:** point values and the daily cap; whether the class
  bar counts skills reaching Proficient or points; what copies to next
  year (settings yes, points and cards no).
- **Decided 2026-12-16 (Nic):** Wireframes:
  https://claude.ai/artifact/K2PnQxiNw1k4pyRLsyP2Ur (Nic prefers the "Quest
  with Salty" look; keep everything subject-neutral, not chemistry-only, and
  not cheesy). Weekly bingo is dropped.
  - **Power-ups** (50/50, Ask Salty = a hint, Come back later), earned through
    good habits (comebacks, coming back on a new day), never bought.
  - **Choose your path:** before a card, Easy path (+5) or Hard path (+15).
  - **Who controls them (Nic, 2026-12-18):** off until the teacher turns
    each one on for a class; always off for quizzes and tests. The teacher
    can also lock a path for a unit (for example Hard only before a test).
    Once on, the student picks the path each card and whether to use a
    power-up, but can't turn on what the teacher left off.
  - **Easy/hard labels:** STEMwise suggests each question's difficulty from
    how often students get it right; the teacher can override it. Untagged
    questions count as Easy until there's enough data. (Replaces the
    teacher-only Easy/Hard banks idea in 2026-12-10 item 1 for this purpose.)
  - **Path counts toward Proficient (approved by Nic 2026-12-16):**
    Easy cards build toward Proficient, but reaching it needs some Hard cards
    right (for example at least 2 of the last 5); Fluent needs Hard cards
    only; a card answered with 50/50 or a hint counts as an Easy card. This
    changes the proficiency rule and grades, so it needs a design doc and a
    migration plan for existing progress before it's built. *Written
    2026-12-17, with questions for Nic: `docs/game-mode-path-rule-design.md`.*

## New ideas (added 2026-12-10)

### 1. Balancing equations + Easy/Hard question banks (tabled 2026-12-10)

A second question type, **Balance an equation**, next to multiple choice:
it works in skills, Practice, tests and Grades, with a built-in set of
equations and teacher-written ones. Each skill's questions are also split
into banks by type and difficulty (Easy / Hard). Draft design, not
approved: `docs/balancing-equations-design.md`. Tabled for now.

### 2. Private school calendars, sent by a script

Many schools keep their Google Calendar private, so STEMwise can't read it.
The teacher pastes a small Google Apps Script once into their own Google
account; every morning it reads the calendar's all-day events and sends
them to STEMwise with a private token (only its hash is stored). Plan, not
built: `docs/private-calendar-script-plan.md`.

### 3. Timed events in the school calendar's "Other events" list

Today the "Other events (ignored)" list on the School calendar page shows
only all-day events. A school whose feed has only timed events, with kinds
of day that don't start with "Day" (for example "Red" and "White"), has
nothing to click: the teacher must add "Red" by hand. Show timed events in
that list too, so "Use as a kind of day" works for them with one click.

### 4. Drop the old A/B columns

`day_types.base` and `school_periods.meets` (A/B only) are unused since the
weekday-times change (migration `20261220140000`). They were kept so the
code live during that deploy kept working. Drop them in a later migration,
once that change is live. **The weekday-times change is live
(2026-12-10), so this can be done now.**

## New ideas (added 2026-12-09)

### 1. Lab grade adjustments

Let a teacher change a lab grade directly, the way practice grades can be
adjusted (with a reason): for example, accept late work with a penalty.
For now, "Accept late work" on a Late lab only moves that student's
deadline to just after their latest hand-in, so it counts as on time
(lab MVP, `docs/lab-mvp-plan.md`).

### 2. Student Home: what's due next

Design: artboard R-StudentDueNext. **Calendar view:** see Part 3 of
`docs/hand-in-grader-calendar-design.md` (queue batch C1).

**(a) Quizzes & tests · next 3 days**, on its own at the top. For each:

- a countdown (Tomorrow, 2 days);
- the class, when it opens and how long it is;
- how many of its skills the student is proficient in;
- a "Study N skills" button.

Below them, one line for the next quiz or test after those 3 days.

**(b) Homework** below that, across all the student's STEMwise classes:

- in order: past due, due tomorrow, then "Homework coming up";
- each item shows its class color, exact due time and period, progress,
  and one action.

Quizzes and tests never appear in the homework lists.

**Hiding past-due homework:** the student can hide past-due items, one at a
time or with "Hide all". Hidden items stay under a "Hidden past due (N)"
link. Hiding only changes the student's own Home: the teacher always still
sees the work.

**"Add to my calendar":** a private calendar feed (iCal) for each student.

### 3. Multiple attempts on quizzes and tests

- An **Attempts** setting on a quiz or test, off by default (one attempt).
- When on: attempts allowed (2, 3 or unlimited), which score counts
  (highest, latest or average), an optional wait between attempts (none,
  1 hour, until the next day).
- Each attempt gets new random questions and new numbers. Right answers are
  shown only after a student's last attempt, so early attempts can't be used
  to collect the answer key.
- Every attempt must start before the quiz closes. The teacher can give one
  student an extra attempt from Results.
- The gradebook (and Canvas) gets the one score that counts; Results shows
  every attempt. Line up the words with the lab attempt limit (2026-12-08,
  item 1).
- Mocked up in the "STEMwise one-page test builder" design, Settings tab.
- **Status (2026-12-11):** 8c built the per-student "Allow another attempt"
  and "which attempt counts: **highest** or **latest**". Still to build, in
  builder step 7 ("Attempts, class-wide", `docs/one-page-builder-design.md`
  §7, §16):
  - **Average** as the third choice for which attempt counts: the mean of
    all submitted attempts' scores, after late deductions and overrides;
  - attempts allowed for the whole class (2, 3 or unlimited);
  - the wait between attempts;
  - answers only after the last attempt.
- **Done, live 2026-12-12:** all of the above (builder step 7). As
  built, see `docs/review/builder-2.md` (Step 7).

### 4. Built-in calculator for practice, quizzes and tests (done: live 2026-12-12)

- A per-item setting: **Off / Basic / Scientific** (set on the practice, or
  in a quiz or test's settings, next to reference sheets).
- Scientific needs what chemistry uses: EE (× 10ⁿ), log, ln, 10ˣ, eˣ, x²,
  √, xʸ, parentheses, Ans, and a short history.
- Opens as a movable panel inside the page, so students don't leave the
  window (it works with focus tracking in secure test mode, 2026-12-07
  item 1). "Copy to answer" puts the result in the answer box.
- Works with the keyboard, and is read properly by screen readers.
- Mocked up in the "STEMwise one-page test builder" design (student view).

### 5. Click a value on a reference sheet to insert it

- **Live** (built 2026-12-12; see
  `docs/review/sheet-insert.md`). Values go into the calculator only, and
  only when the calculator is on (no separate teacher setting yet). Still
  to come: the answer box, once typed answers exist; the separate teacher
  setting, if wanted; logging inserted values.
- Clicking an atomic mass on the periodic table (or a value on the
  electronegativity sheet) **inserts** it into whichever box the student
  used last: the calculator or the answer box. A short "Inserted 22.99"
  note confirms it.
- Insert, not copy: one click instead of copy then paste, and it doesn't
  rely on the system clipboard (important in secure test mode).
- **Insert only, never calculate:** clicking Na then Cl never adds up a
  molar mass. Students still have to pick the right element and value.
- Only the numbers students use: atomic masses and electronegativity
  values. Atomic numbers, ion formulas and the solubility chart stay plain.
- Teacher setting, on by default: "Students can click values on reference
  sheets" (in course defaults and per item).
- Keyboard: arrow keys move around the table (not one Tab stop per
  element); screen readers announce the element and value.
- Optional: log which values a student inserted, so mistakes like using
  Cl's mass for Cl₂ show up when reviewing their work.

### 6. Message a student or teacher (opens Gmail)

*Started 2026-12-17, this part is live:* teachers see
their active students' sign-in emails on the Students tab, and a video's
"Needs attention" has **Message N students** (Gmail, Bcc) and "Use my email
app instead". Still to build: the sidebar's Message picker, and "Message my
teacher" for students. Design notes: `docs/review/message-students.md`.

- **Later.** A **Message** item in the left sidebar (not inside an
  assignment or assessment).
- Teachers: it opens a small picker. Search for a student, or pick a class
  and period, tick one or more students (or "Select all in Period 3"),
  then **Open in Gmail**.
- Students: **Message my teacher**, which goes straight to Gmail with
  their teacher's address filled in (a picker only if they have more than
  one STEMwise teacher).
- Opens a new Gmail tab with the To field filled in, using
  `https://mail.google.com/mail/?view=cm&fs=1&to=…` (optionally `su=` for
  a subject). Nothing is sent until they press Send in Gmail.
- Several students: put them in **BCC**, so students don't see each
  other's addresses.
- Use the sender's own school address in the link
  (`mail.google.com/mail/u/<their email>/…`) so Gmail opens the right
  account when they're signed into more than one.
- Needs: show each person's sign-in email in STEMwise (the student list
  doesn't show it yet). For schools that don't use Gmail, fall back to a
  `mailto:` link (the computer's default email app).
- Never put grades or scores in the pre-filled text: the link is saved in
  browser history.

### 7. Resources (like Canvas Pages, but next to the work)

**Designed:** `docs/resources-design.md` (§4), queued as R3.

- **Principle:** information lives where it's used, not in a separate
  "Pages" area students never find.
- **A Resource is a kind of item in a unit**, next to Skills, Practice,
  Assessments and Labs, ordered with drag and drop ("Molar mass notes"
  just above "Moles practice"). No grade, no due date, no settings.
  Name it "Resource"; the teacher's title says what it is ("Unit 5 study
  guide", "Lab safety rules").
- **Linked to other items, one copy:** a resource can be attached to a
  practice ("Stuck? Review: Molar mass notes"), an assessment's start
  screen ("Study first: Unit 5 study guide"), a lab, and student Home's
  "what's due next" (`docs/due-days-design.md`). Editing it once updates
  every place it shows.
- **One editor everywhere:** the same rich-text editor as assessment
  instructions (subscript/superscript, images, links), plus YouTube
  videos, files, and buttons that open STEMwise items. Long resources get
  an automatic table of contents; prints cleanly; reads well on a phone.
- **Class-wide resources** (supply list, lab safety contract) are pinned
  at the top of the class home page.
- **Class home page for students and parents** (Nic, 2026-12-23): live Dec 23, 2026
  (`docs/review/class-overview.md`). Class news goes at its top once that's built.
- **Later:** draft/publish and "show starting Monday" per period, an
  optional "Mark as read" for students and "22 of 30 opened" for the
  teacher (never graded).
- **Avoid:** a separate Pages area, nested folders, a Canvas-style front
  page, making students search.
- **Build order:** (1) resources in units + shared editor + linking;
  (2) pinned class-wide resources; (3) release dates, read tracking,
  embedded item buttons.

### 8. Syllabus tab for each class

**Designed:** `docs/resources-design.md` (§4), queued as R4.

- A **Syllabus** tab on every class, next to its other tabs, so students
  always know where to find it.
- Written with the same rich-text editor as resources.
- **Parts filled in by STEMwise, never typed twice:** gradebook
  categories and weights, and the late and missing work policy, come
  straight from class settings and update when those change. Optionally,
  the list of units in order.
- Optional "I've read the syllabus" for students, with a count for the
  teacher (not graded).
- Prints or saves as a PDF (for back-to-school night or parents).
- Copied with the class to next school year, ready to edit.

### 9. Grade lock (and practice after it)

- Replaces the "Closes" date on practice, assessments and labs with
  **Grade locks** (optional, per period; blank = never). After it, nothing
  changes the student's grade.
- **After the grade locks** (a setting, with a course default per kind):
  - practice and labs: "Students can keep practicing (grade stays the
    same)" by default, or "It closes";
  - assessments: "It closes" by default, or "Students can retake it for
    practice" (warn that practice retakes show answers, so only allow it
    once every period has taken it).
- How the dates work together: before **Due** is on time; between Due and
  the lock is late (late policy applies); after the lock the grade is final.
- Students see "Your grade is locked at 85% (Dec 18). You can keep
  practicing; it won't change your grade." Practice after the lock still
  counts toward their skill levels, not the grade.
- Teachers see a lock icon on those grade cells and can still change a
  grade by hand. Canvas grade sync stops sending changes for that item.
- Mocked up in the "STEMwise one-page test builder" design (Periods &
  dates tabs, and Class settings › Course defaults).
- **Status (2026-12-12):** the dates and "after the grade locks" are live
  (builder steps 3–4).
- **Done, live 2026-12-12:** the lock in grades and the late policy
  between Due and the lock (step 6), and practice retakes after the lock
  for assessments (step 7). See `docs/review/builder-2.md`.

## New ideas (added 2026-12-07)

### 1. Secure test mode: additions to assessments (item 2 of 2026-12-03)

**Changed 2026-12-23 (Nic):** locked tests get a **STEMwise Mac app** that uses
Apple's own exam lock (below). This replaces the 2026-12-07 decision against a
desktop app: Apple's lock does the hard part, so STEMwise doesn't have to
build its own, and it only has to work on Macs the school provides. Everything
else stays a **web app**, and teachers stay in their browser.

The approach: **make cheating useless and visible**, with the Mac app's
lock as an option for each test. Departure detection, copy blocking, the activity timeline and
flags (not automatic penalties) already exist in
`docs/practice-integrity-design.md` §4.5–4.7. New for tests:

- **Live focus panel** during a test: in test / away now / disconnected,
  times left and total time away, with an optional sound or pop-up the
  moment a student leaves.
- **Heartbeat / disconnect detection.** The test page sends a small "still
  here" signal every few seconds; if it stops (browser force-quit, laptop
  closed, Wi-Fi lost) the student shows as **disconnected**, since a killed
  page can't report its own departure.
- **Student notice** at the start of a test ("This test records when you
  leave this window. Your teacher can see it live.") and after each return
  ("You left the test for 38 seconds. This was recorded.").
- **After-test pattern checks**: a big score jump compared with the student's
  practice results, multi-step answers arriving too fast, or two students
  sharing the same unusual wrong answers (the mistake-mapped distractors in
  item 1 of 2026-12-03 make this possible).
- **Known limits:** a phone or second device, overlay/dictation tools that
  don't take focus, and someone else at the keyboard. Those are covered by
  in-room supervision and per-student randomized values.

#### The Mac app for locked tests (added 2026-12-23): high priority

One app that shows the existing STEMwise site, for Macs the school provides.
Students can use the web for everything else; a locked test opens only in the
app.

- **The lock:** opening a locked test turns on Apple's exam lock (Automatic
  Assessment Configuration); submitting turns it off. While it's on, other
  apps, the Dock, notifications, screenshots, screen recording, Siri and
  dictation are blocked, and only the STEMwise app can use the network.
- **Teacher setting:** "Require locked mode" on each assessment, off by
  default, with a course default. The teacher picks the allowed tools: the
  built-in calculator and reference sheets.
- **In a regular browser** the student sees "This test opens in the STEMwise
  app" and an **Open in the STEMwise app** button.
- **Live view:** each student shows as locked in, not started or dropped out.
  Restarting the Mac ends the lock, so that student is paused until the teacher
  lets them back in. Answers so far are kept.
- **Accommodations** keep working: Apple lets the app allow the accessibility
  features a student needs.
- **Needs careful design:** how the server knows a student is really in the
  locked app, so a regular browser can't pretend to be. It must fail closed: no
  proof, no questions. Gets its own security review.
- **Web filters and VPNs** can block the app's connection during the lock
  (Apple warns about this).
- **Which macOS:** on macOS 27, Apple's lock can itself refuse to start unless
  the Mac is managed by the school and the student isn't an administrator. The
  version the Macs run decides the oldest one to support.

**To do, in this order** (nothing done yet):

- [ ] 1. Ask the school whether it already has an Apple developer account. If
  not, get one (normally $99 a year).
- [ ] 2. Send Apple's exam lock request form:
  https://developer.apple.com/contact/request/automatic-assessment-configuration/.
  Claude can draft the answers for Nic. The app can't use the lock without
  Apple's yes.
- [ ] 3. Ask IT: which macOS version do the Macs run? Are they managed, with no
  administrator rights for students? Is a web filter or VPN used?
- [ ] 4. Create a separate, private GitHub project for the app. The STEMwise
  side stays in this one. (Suggested; Nic hasn't confirmed it.)
- [ ] 5. Build the app and the STEMwise side, from a design doc.
- [ ] 6. Get Apple's safety scan (notarization), needed to install the app
  outside the App Store.
- [ ] 7. Try it on a few school Macs with IT before a real test.

**What it can't stop:** phones, paper notes, a second device or people nearby.
Those still need a teacher in the room.

Safe Exam Browser, the earlier idea here, is dropped unless the Mac app falls
through (for example, if Apple says no).

Apple's documentation:
https://developer.apple.com/documentation/automaticassessmentconfiguration
and "What's new in assessment on macOS"
(https://developer.apple.com/videos/play/wwdc2026/230).

## New ideas (added 2026-12-08)

### 1. Attempt limit per period for graded labs (early follow-up to phase 7)

- When a teacher assigns a graded lab to a period, let them limit how many
  attempts count: 1, 2 or unlimited (phase 7 ships with unlimited, best
  score by the deadline counts).
- Set per period, like the due date, and locked once a student has started.
  Students see "Attempt 1 of 2" on the lab's page.
- Plan it soon after phase 7 (`docs/redesign-phase-7-plan.md`, decision 7).

### 2. Easier per-period due dates

Periods can already have different dates, but setting them is one period
at a time. Ideas for a better flow:

- **One dates table when assigning:** a row per period (open, due), with
  "Same for all periods" on by default. Unticking it reveals each period's
  row, pre-filled from the shared dates, so only the ones that differ need
  changing.
- **Shift a period:** "Period 5: +1 day" (or +N days) instead of retyping
  dates, for periods that always meet a day later.
- **Remember each period's schedule:** the teacher sets which days each
  period meets once (for example A/B block days). Due dates can then be
  "next class meeting" or "in 2 class meetings", and land on the right day
  for each period automatically.
- **Copy dates from another activity:** "Use the same dates as Moles
  practice" for things assigned together.
- **Bulk changes:** extend or shift every period's dates at once (for a
  snow day or assembly), with a preview like Apply to all.
- **Status (2026-12-12), mostly live:**
  - the dates table with "Same dates for every period" (builder steps 3–4);
  - each period's schedule from the school calendar (live 2026-12-10);
  - quick fills from the school calendar for assessments, and "Shift all
    dates…" (step 5).
  - Practice quick fills come in builder step 9.
  - "Copy dates from another activity" isn't built.

## New ideas (added 2026-12-06)

### 1. Analytics: compare school years

- An **Analytics** area (or tab) that compares results across school years:
  for example, how often a question or skill was answered correctly this
  year versus last year, and how proficiency in a unit changed.
- Everywhere else, question and skill statistics count **only the current
  school year's active classes** (see `docs/navigation-redesign.md`).

### 2. Carry practice progress over when a student moves period (done 2026-12-17)

- **Next follow-up after the navigation redesign** (decided 2026-12-06).
- Today (and in the redesign's first version), a student who moves from
  Period 3 to Period 5 keeps their Period 3 work, but a practice in Period 5
  starts from scratch.
- Instead, their progress toward proficiency in each skill would come with
  them, so they don't have to prove it again. How to do it without
  rewriting practice history is still to be designed.
  (`docs/navigation-redesign-tech.md`, decision 9.)
- **Done 2026-12-17:**
  `docs/carry-progress-design.md`.

### 3. Guess the subject from the class name

**Built 2026-12-20, live:** `docs/review/subject-guess.md`.

- When making a new class, the **Subject** dropdown doesn't default to
  Chemistry. It starts empty and waits for the class name.
- As the teacher types the name, STEMwise guesses the subject from its
  spelling (for example "AP Bio" or "Honors Chem" → Biology / Chemistry,
  including abbreviations and partial words) and fills it in.
- The guess is only a suggestion: once the teacher picks a subject
  themselves, typing in the name no longer changes it.
- If nothing matches, the subject stays empty and the teacher must choose
  one before saving.

## New ideas (added 2026-12-05)

### 1. Hints on review questions, counted in proficiency

- A **"Get a hint"** button on review questions, shown only when the
  question has a hint.
- Questions get a new **optional hint field** that the teacher fills in
  when writing or editing the question.
- Part of "Designed as one" › 5: hints, Easy and Hard cards and part credit are
  one rule.
- Using a hint **counts in the proficiency calculation**: a question answered
  correctly after a hint counts for less than one answered without it.
  How much less is still to be decided.

### 2. Salty everywhere, as the one who gives hints

- Make Salty available across the whole platform, not only in labs.
- Salty is the one who gives the hint above when a student asks for it.
- Reuse the lab's Salty interface from outside the bench view: a small
  window with Salty's portrait and a dialogue box
  (`app/ui/labs/shell/salty/salty-panel.tsx`, `salty/portrait.tsx`).

## New ideas (added 2026-12-03)

### 1. Auto-generated numeric questions from periodic table data

- Load periodic table data (atomic masses, etc.) into the app.
- **Build with** "Formula questions with changing numbers" (2026-12-18, item 6)
  as one question type. The periodic table is one place its numbers can come
  from.
- Questions are generated on the fly: random numbers are plugged into a
  question template, so every student (and every attempt) gets different
  values.
- The 4 distractors are never random. Each one comes from a fixed formula
  for a common mistake (for example: dividing instead of multiplying,
  forgetting a mole ratio, using atomic number instead of atomic mass, a
  unit-conversion slip).
- Bonus: because each wrong answer maps to a specific mistake, a wrong pick
  can tell the teacher *which* mistake the student made.

### 2. Formal assessments (quizzes and tests) with a live teacher dashboard

**Done, live** (`docs/assessments-design.md`): quizzes and tests, with the live
view and leave alerts.

- A new assessment mode for quizzes and tests, separate from the current
  LQ-style proficiency practice.
- A teacher dashboard to keep open during the assessment, showing for each
  student:
  - not started / in progress / done
  - time remaining
  - an **immediate alert** if a student tries to leave the browser
- Can reuse the departure detection already designed for practice
  (`docs/practice-integrity-design.md` §4.5: tab hidden, window blur,
  leaving full screen). The same limit applies: a web page can't truly lock
  the device, so this detects and alerts rather than prevents.

### 3. Teacher-approved reference sheets during locked sessions

**Done for reviews, live 2026-12-06** (assessments phase 1; design in
`docs/assessments-design.md` §4.4). Assessments get them in phase 2.

- During reviews and assessments, the teacher chooses which reference sheets
  students may use.
- Students open them from a sidebar (or similar) without leaving the locked
  session, so opening one is **not** counted as a departure.
- Each sheet opens as a zoomable image. Starting set:
  - periodic table
  - activity series
  - electronegativity chart
  - (more can be added later, e.g. solubility rules, polyatomic ions)
- Per assessment, the teacher toggles which sheets are available.

## Earlier ideas

### Interactive "builder" tools (harder to cheat on with AI)

Students build an answer instead of typing one; randomized starting values;
predictions locked before results; grade the steps, not just the result.

**First versions are live, for teachers' Preview only:** `docs/review/new-labs.md`.

- Atomic structure: atom/ion builder (first version: `docs/labs/atomic-structure-lab.md`), orbital diagram filler, spectral line matcher
- Bonding: Lewis structure builder, 3D molecular shape builder and polarity/dipole marker (first version: `docs/labs/molecule-lab.md`)
- Reactions: before/after particle diagrams, equation balancer with atom counters (first version: `docs/labs/balancing-lab.md`),
  beaker ion sorter, net ionic (first version: `docs/labs/ionic-equations-lab.md`), single replacement and the
  activity series (first version: `docs/labs/activity-series-lab.md`), redox
  (first version: `docs/labs/redox-lab.md`)
- Stoichiometry: dimensional analysis chain builder (moles, particles and mass, first version:
  `docs/labs/mole-conversions-lab.md`), making salt (first version: `docs/labs/stoichiometry-lab.md`),
  make-a-solution (molarity) sim
- Gases: piston P/V/T sim (first version: `docs/labs/gas-laws-lab.md`), plot-and-fit (extrapolate to absolute zero)
- Energy: heating curve sketcher, energy diagram builder (with catalyst path)
- Equilibrium/acids-bases: Le Chatelier predict-then-watch, ICE table builder, titration curve sketcher
- Lab skills: read-the-glassware (meniscus/balance readings with sig figs)
- Suggested first builds: particle diagrams, Lewis structure builder, dimensional analysis chain

### Game-like review formats

- Mystery/investigation: unknown-substance case files (limited test budget, randomized unknowns), crime-scene chemistry cases (first one built Dec 28, 2026: docs/labs/investigation-lab.md)
- Puzzles: digital escape rooms (answers form lock codes), daily Wordle-style chem puzzle with streaks
- Crafting/collecting: compound crafting (combine ions into formulas/names), element trading cards earned by reaching proficiency
- Challenges/sandboxes: open-ended goals graded by result (e.g. make 250 mL of 0.15 M NaCl), lab-budget stoichiometry challenges
- Competition/teamwork: class boss battles, period-vs-period leaderboards (Salty as announcer), personal-best speedruns
  (**changed 2026-12-23:** game mode, 2026-12-15, never rewards speed or ranks
  students, so make these personal bests for accuracy, and compare periods only)
- Visible progress: skill tree map, XP/levels/streaks kept separate from the gradebook
- Suggested top picks: unknown-substance case files, sandbox challenges, skill tree map

### Labs

- Virtual lab simulator (titration first; see `docs/titration-lab.md`), with
  auto-grading as students go and a teacher dashboard; later, Canvas grade
  and roster sync.
