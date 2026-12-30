# The library: design

Nic, Dec 26, 2026: "build and deploy the library." This is the first version:
a search page, a page for each lesson and lab, adding to a class, and
recommendations. Practice (§6), short checks (§7), test drafts (§8) and notes (§9) came next.

## 1. What it is

STEMwise's own lessons and labs, for teachers to find, try and add to a class.
It's in the left menu, for teachers only. `docs/ux-principles.md` §2 says not to
add a top-level area for content. Nic decided this one: the library isn't class
content, and what's added from it lives in a unit like everything else.

Nothing in it belongs to a unit. Units are each teacher's own, so the library
has subjects, parts of a subject ("Reactions") and topics.

It lists only what's real (`lib/library/items.ts`): a lab that's only planned
isn't there. A lab that can be previewed but not given to students is there,
marked "Preview only", with no Add. When a lab becomes available in
`lib/labs/registry.ts` it can be added from here too, with nothing to change.

## 2. The first page and search

- Search reads plain words (`lib/library/search.ts`, no AI): names, topics,
  goals, common mistakes, words taught and standards; slips in spelling; and
  "lab", "under 30 min", "short", "1 hour" or "chem" as filters. It says what
  it read, and what it left out: unit numbers, grades and how hard things are.
  When nothing has every word, it shows what has at least half.
- Before a search: "Recommended for you", then browsing by part of the subject
  and by kind.
- **Recommended for you** compares the words in the name of the unit being
  taught with each thing's topics (`lib/library/place.ts`). No match: what can
  be added now in the class's subject. It's hidden when there's no class, when
  nothing's left, or when a class's name says another subject than it's set to.
- The search is in the address, so Back returns to it.

## 3. One thing's page (`/library/[itemId]`)

What it is, when to use it or skip it, time, standards, what students do, and
what goes with it. "Add to a class" is the main button, or "Preview" when it
can't be added. `/labs/[labId]` stays: leaving a preview goes there.

## 4. Adding

- A box asks which classes and which unit. The class is ticked when it's clear
  which. The unit is the one whose name fits, else the one being taught, and
  the box says which reason. A new unit, or no unit, can be picked.
- It lists classes the teacher teaches or co-teaches, open, this year's or next's.
- It arrives as from "Lab here": last in the unit, hidden until it's assigned.
  A message has "See it" and "Undo". Undo also removes a unit made for it.
- Something already in a class isn't added twice from here, even by two pages in
  the same moment: `add_library_activity` looks for it while the class is locked.
  When every class has it, the box's button says "Already in this class" (or "in all your classes").
  From Units ("Lab here") it can still go in again on purpose.
- The database checks everything again. The rest uses `create_unit`,
  `remove_lab_activity` and `delete_unit_into`.

**What's added, and what isn't** (Nic, Dec 28, 2026). A check always means "will be added".
The list is headed "What to add", with "Checked items will be added. Unchecked items are left out.",
and a count that follows the checks ("2 of 4 items will be added"). Each row says "Will be added" or
"Won't be added", and one left out is also plain gray text, so color is never the only sign. The button
names the number: "Add 2 items to 3 classes". What every picked class already has can't be checked. In a
list, from a class, there's no room to choose, so the button says "Add with its practice". Any other
list of things to add uses the same pieces and words: `app/ui/what-to-add.tsx`.

## 5. The way in from a class

"Look in the library" is beside "+ New" on Units and Materials (on a phone, only
in the menu), first in "+ New" and "+ Add to unit", in an empty unit and an
empty class. The library then says "Adding to <class>" with the unit, Add asks
nothing, and "Done, back to the class" returns. Find lists up to three library
matches after the class's own things.

"Lab here" and "Lesson here" stay for now, because they can also assign in the
same step.

## 6. Practice

- Each lesson that can be added has practice: a set of skills with at least 10
  questions each. It's in `lib/library/practice.ts` (names, skills, counts).
- **The questions aren't in this repository, because it's public and they come
  with their answers.** They're in `private.library_practice`, loaded by a SQL
  file kept with the project's own files. Until that's run, the practice's page
  says the questions couldn't load, and adding it says it isn't available yet. The browser tests make up their own.
- **It becomes the class's own copy**: ordinary skills, questions and practice,
  hidden and not assigned. The teacher changes, turns off or adds to them, and
  picks the points and dates. A later change to the library doesn't reach it.
- Adding a lesson has "Its practice", ticked. The practice goes right
  after the lesson. It can also be added alone, from its own page.
- `add_library_practice` does it all in one step, and only if the class doesn't
  have it. `undo_library_practice` takes it all out again, but not once it's
  assigned or used, or anything in it is changed or added: a word in a question, an
  answer, a name, a picture, a resource. It compares all of it with how it arrived.
  Moving it or its skills to another unit is fine. If the practice stays and its
  lesson goes, the message says so.
- In search it isn't a result of its own ("comes with practice" is on the
  lesson) unless "practice", "worksheet" or "homework" is typed or Practice is
  picked. It's recommended only to a class that has the lesson without it.

## 7. Short checks

- Each lesson that has practice also has a check: a quiz of five questions, to see
  who's ready to move on. What each is about is in `lib/library/checks.ts`. **The
  questions aren't in this repository**, as for practice: they're in
  `private.library_checks`, loaded by a SQL file kept with the project's own files.
- **It becomes the class's own quiz**: ready to assign, 15 minutes, a point a
  question, and hidden until it's assigned. The class's other quiz settings apply.
  Its questions are only on it, so practice never shows them. Every student gets
  the same five.
- Adding a lesson has "Its check", **not ticked**: not every class wants
  one. It goes last in the unit. It can also be added alone, from its own page.
- `add_library_check` and `undo_library_check` work as practice's do: once in a
  class, and Undo refuses after any change or once it's assigned. When some of what
  was added goes and some stays, the message says which.
- In search it's on its lesson ("comes with practice, and you can add notes and a check"), and a result of
  its own when "quiz", "check", "exit ticket", "assessment" or "formative" is typed or
  Checks is picked.
- When notes, practice, a check or a test is asked for and there's none on the topic, the
  search says so and shows what else fits.

## 8. Test drafts

- Each lesson that has practice has a test: a plan of 10 questions, some from each
  skill, picked from 36 or 42 that are kept for tests. The plan is in
  `lib/library/tests.ts`. **The questions aren't in this repository**, as for
  practice: they're in `private.library_tests`, loaded by a SQL file kept with the
  project's own files. Its page says what it asks, how many it picks from, and an
  example like the practice's. It never shows the questions.
- **Adding makes a hidden draft, or puts the questions in a draft the teacher has
  started.** Theirs stay first and don't change. The questions become the class's own
  copies, a point each, and practice never shows them.
- **Two classes of a teacher get different questions** while there are enough: the
  ones that teacher has been given least are picked first. Every student in a class
  gets the same ones.
- **The teacher reads them first.** Until "The questions look good", the Questions
  tab shows them by skill with their answers, to swap, edit, or have more or fewer of,
  and the test can't be assigned. The database refuses it too
  (`assessment_assignments_library_unread`). `assessments.library_unread` lists the
  library tests still waiting there, and `questions.library_key` says what a question
  was picked as; both follow a copied class or a duplicated test. Saying yes counts only for the questions
  that were on the page. After that it's an ordinary test.
- A swap or one more never repeats a question the test has. Asked for twice because
  an answer got lost, one more adds one.
- Undo takes a new draft out, or only our questions from the teacher's own, and
  refuses after any change.
- In search it's a result of its own, only when "test" or "exam" is typed or Tests is
  picked. It's recommended only to a class that has the lesson.

## 9. Notes

- Each lesson that has practice also has notes: slides to teach from, with a
  handout and an answer key that make themselves (`docs/made-notes-design.md`). What
  each is about is in `lib/library/lesson-notes.ts`. **The slides aren't in this
  repository**, as for practice: they're in `private.library_notes`, loaded by a SQL
  file kept with the project's own files.
- Its page shows every slide as the class sees it, with its teaching notes under it, and
  the handout and answer key as the pages they print on: the same view as in a class.
- **They become the class's own notes made here**, hidden from students, with nobody
  given the answer key. The teacher can change, move, add and take out slides.
- Adding a lesson has "Its notes", **not ticked**: a lesson already teaches a
  student working alone, and many teachers have notes of their own. They go right
  after the lesson. They can also be added alone, from their own page.
- `add_library_notes` and `undo_library_notes` work as practice's do: once in a class,
  and Undo refuses after any change, or once they're shown to students. Then they're
  removed from the unit like any notes.
- `unit_notes.library_id` says which ones they are. A copied class keeps it, so the
  library knows they're there; the copy has its own slides.
- In search they're on their lesson, and a result of their own when "notes", "slides",
  "slideshow", "PowerPoint" or "handout" is typed or Notes is picked.

## 10. Adding a lesson or lab to it

One entry in `lib/library/notes.ts`: its part, topics, the words teachers use,
and when to use it. `lib/test/library.test.ts` fails until it's there, and until it has a list of the
ordinary words a teacher would type for it, each of which must find it.

## 11. Later

- Tests on a whole unit, and make-up versions.
- A level for classes. Everything is high school for now, so no class has one
  yet and nothing would show it. It comes with the first content for another level.
- Pathways, "Save for later" (it needs a table), other subjects.
- Replacing "Lab here" and "Lesson here", once the library can assign too.
