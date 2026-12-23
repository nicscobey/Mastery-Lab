# Letter grades, semesters and drop the lowest

Status: approved Dec 22, 2026. **All six steps are live** (Dec 22,
`2b143b4`). Reviews: `docs/review/excused-work.md`,
`letter-grades.md`, `drop-lowest.md`, `semesters.md`, `close-semesters.md` and
`quarters.md`.

Admins set how grading works for the whole school, with defaults that need no changes, and can set any course differently. A course runs all year in STEMwise, with one grade per semester that locks when the semester is closed.

## Decided by Nic (Dec 22)

| Question | Answer |
| --- | --- |
| Rounding | Rounds up: 89.45% is an A−, 89.44% is a B+ |
| Do students see letters as soon as this is live? | Yes, with one switch per class to turn them off |
| Can a Missing score be the one that’s dropped? | Yes, as in Canvas |
| How often does “drop the lowest” apply? | Each semester |
| Who closes a semester? | An admin, once grading is done |
| Who sets the semesters, quarters and letter scale? | An admin, for all courses or for one course |
| One course a year, or one each semester? | One course for the year, with closed semesters locked |
| Can teachers change the school’s grading settings? | No, they can only see them |
| How does the admin know a class is finished? | Its teacher presses “My grades are ready” |
| Can teachers excuse work? | Yes, as in Canvas, even when it already has a score |

## One course for the whole year

STEMwise should keep both semesters in one course and lock Semester 1’s grades when it’s closed. Separate shells mostly exist to keep the two grades apart, and semesters do that inside one course.

|  | One course, semesters inside | A separate course each semester |
| --- | --- | --- |
| Grades | Start over in Semester 2; Semester 1 is locked | Start over |
| Units, settings, weights | Set up once | Copied or rebuilt in January |
| Students joining | Most stay where they are | Everyone joins again |
| Skills and practice | Carry on, so Semester 1 skills can be reviewed for a final | Split between two places |
| Semester 1 work | One tap away for students and families | In an old course |
| Many roster changes in January | Some students to remove and add | Starts clean |

**What happens to Semester 1 after it’s closed**

- Its grades are locked, and its units fold up under “Semester 1 · Closed”. Students can still open them to review and practice, and nothing they do there changes the locked grade.
- A student who joins in January sees only Semester 2 in their grade. Semester 1 work never counts as Missing for them.
- A student who leaves in January keeps a locked Semester 1 grade, which the teacher can still see.

**Separate courses still work.** When a teacher makes a course, “Runs: all year” can be changed to “Semester 1 only” or “Semester 2 only”. That suits a one-semester class, or a teacher whose rosters are completely different in January.

## Admin settings

A new **Grading** section on the Admin page holds these. Each has a default, so a school that changes nothing still gets working grades.

| Setting | Default | Other choices |
| --- | --- | --- |
| Grades are given for | Semesters | Semesters and quarters; whole year |
| Start and end dates | Filled in from the school calendar | Type them in |
| When a new semester starts | Grades start over | Grades carry on all year |
| Semester grade, when there are quarters | All the semester’s work together | Average the quarters; or set shares, such as 40/40/20 with an exam |
| Year grade | None | Average of the semesters |
| Letter scale | Plus and minus, from A to F | Plain A to F; or edit any row |
| Rounding | Round up from .45 | Don’t round |
| Late work after a semester closes | Can be handed in and graded, but the locked grade stays | No more hand-ins for that semester |

- **One course set differently:** the admin picks the course and presses “Use different settings”. Only what they change is different. Everything else keeps following the school, and “Go back to the school’s settings” undoes it.
- **Teachers see these settings** in Class settings, marked “Set by your school”, but can’t change them. They still control categories, weights, drop the lowest and the letter grade switch.
- **Changing a setting midyear** shows “Not applied yet: changes 212 students’ grades in 9 courses”, with **Undo changes** and **Apply**. Closed semesters never change.

## Letter grades

The default scale is the common plus and minus one:

| Letter | Starts at | With rounding, from |
| --- | --- | --- |
| A | 93 | 92.45% |
| A− | 90 | 89.45% |
| B+ | 87 | 86.45% |
| B | 83 | 82.45% |
| B− | 80 | 79.45% |
| C+ | 77 | 76.45% |
| C | 73 | 72.45% |
| C− | 70 | 69.45% |
| D+ | 67 | 66.45% |
| D | 63 | 62.45% |
| D− | 60 | 59.45% |
| F | 0 | 0% |

- **How rounding works:** the grade is rounded to one decimal place, which is the number on screen, and then to a whole number for the letter. So 89.45% shows as 89.5% and becomes 90, an A−. 89.44% shows as 89.4% and becomes 89, a B+. The percent on screen keeps its decimal.
- **Where the letter shows:** beside the class grade in Grades, on the student’s page, on the student’s own Grades tab and in the export. Single items and categories keep their percent only.
- **Turning letters off:** each class has one switch, “Show letter grades”, on to start.

## Semesters

With the defaults, each semester has one grade, worked out from that semester’s work only. Grades opens on the current semester.

**Setting the dates**

1. STEMwise looks in the school’s Google Calendar for all-day events such as “Semester 1 ends” or “End of First Semester” and fills in the dates.
2. If it finds none, it splits the school days evenly and marks the dates “Estimated”.
3. An admin checks the dates once and presses **Use these dates** for the whole school. Until then, grades cover the whole year, as they do today.

This can be set up partway through the year, or after Semester 1 is over. Work already in STEMwise goes into the right semester by its date.

**Which semester work belongs to**

- Work belongs to the semester its due date is in, for that student’s period. An assessment uses its closing time.
- An extension doesn’t move it. A student who gets extra days past the end of Semester 1 still has it count in Semester 1.
- Work with no due date uses the day it opened. Canvas puts it in [the last grading period](https://tacomacc.teamdynamix.com/TDClient/1903/Portal/KB/Article/34730/How-do-I-use-grading-periods-in-a-course) instead, which is easy to miss.
- Work graded before its due date still belongs to the due date’s semester. If that semester hasn’t started, the student sees “Counts in Semester 2”.
- Each item’s page shows “Counts in: Semester 1 (from its due date)”, and the teacher can pick another choice there. With an exam share, the exam is one of the choices.

**Closing a semester**

A semester never closes by itself, because grading usually runs past its last day.

1. When it ends, each teacher sees a card in Needs attention: “Semester 1 has ended. 14 things aren’t graded yet and 22 scores aren’t shared”. When they’re finished, they press **My grades are ready** for that class.
2. The admin sees which classes are ready and how much is left in the others, as counts only. Admins still don’t see students’ grades in other teachers’ classes.
3. The admin presses **Close Semester 1** for every class that’s ready, or for one class.

- Closing saves every student’s percent, letter and category breakdown. Later changes to due dates, weights or the letter scale don’t touch them.
- If late work is graded afterward, the score is saved and the teacher sees “Ana’s Semester 1 grade would now be 88%”. To use it, the teacher presses **Ask to update**, and the admin approves it.
- The admin can **reopen** a semester for one class or for all of them.
- A closed grade can include a score that hasn’t been shared. That student sees “Your teacher hasn’t shared this yet” instead of the grade until it is.

**Schools with quarters** get the same steps for each quarter. Grades then shows the quarter’s grade with the semester grade beside it.

## Drop the lowest

Each category gets a “Drop the lowest” number, 0 to start, set by the teacher. It applies to each semester, so “1” drops one score in Semester 1 and another in Semester 2. If the semester grade is worked out from quarter grades, it applies to each quarter instead.

STEMwise drops the score that hurts the category most, which is [how Canvas does it](https://community.canvaslms.com/t5/Archived-Questions/ARCHIVED-How-does-drop-lowest-grade-work/m-p/426232). When every item has the same points, that is simply the lowest score. When points differ, it may not be the lowest percent:

| Ana’s Semester 1 quizzes | Score | Category if this one is dropped |
| --- | --- | --- |
| Quiz 1 | 4 of 10 (40%) | 70% |
| **Quiz 2, dropped** | 60 of 100 (60%) | **81.7%** |
| Quiz 3 | 45 of 50 (90%) | 58.2% |

With nothing dropped, the category would be 68.1%. With Quiz 2 dropped, Tests at 176 of 200 (88%) and weights of 60% Tests and 40% Quizzes, Ana’s semester grade is 85.5%, a B.

- **What can be dropped:** any score that counts, including Missing work. Excused and ungraded work is never dropped, because it doesn’t count anyway.
- **At least one score always stays.** “Drop 1” does nothing until a category has two scores.
- **It can change.** Each new score is checked again, so a quiz dropped today may count next week.
- **Extra credit** never affects which score is dropped.
- **Unshared scores:** a student’s view picks from the scores you’ve shared, so it never hints at a hidden one.
- **Something that must always count,** such as a final, goes in its own category with nothing dropped.

## Excused work

A teacher can excuse any student from any graded item, and it then counts for nothing in their grade. Today only videos can be excused. This adds practice, labs, assessments and hand-ins.

**What matches Canvas**

- **How to do it:** in Grades, select the student’s cell and type EX, or open the cell’s details and choose **Excused**. Canvas has [the same two ways](https://support.canvas.fsu.edu/kb/article/892-how-can-i-exempt-a-students-grades/).
- **The grade:** excused work is left out of the points earned and the points possible, so it neither helps nor hurts.
- **What the student sees:** “Excused” on the item’s page and on their Grades tab, [as in Canvas](https://www.collegeofthedesert.edu/_web-items/documents/pdf-files/canvas/quick-tips/how-do-i-excuse-an-assignment-for-a-student.pdf). Families see the same.
- **Handing in:** a student can’t hand in an excused hand-in or lab, or start an excused assessment.

**STEMwise’s own rules**

- **A recorded score is kept, but doesn’t count.** In the gradebook the teacher sees only “Excused” (Nic, Dec 23), and the cell’s details say the score. **Stop excusing** brings back the score, or Missing or Late if that’s what it was.
- **Practice and videos stay open,** because they help students learn the skill. Nothing they do there counts toward the grade.
- **Excused work is never Missing or Late,** is left out of class averages, and can’t use up a “drop the lowest”.
- **Partway through an assessment:** STEMwise asks the teacher first, then hands in what the student has done so far.
- **In a closed semester,** excusing something doesn’t change the locked grade by itself. The teacher uses **Ask to update**, as with late work.
- **In the export,** excused work shows as EX.

## What teachers and students see

This sketch shows what goes where. Colors and styling will follow the high-contrast look you pick for Grades and Units.

*Diagram: Admins set the rules, teachers set the categories, students see the result (Layout sketch: admin settings, teacher settings and a student's Grades tab)*

Admin: Grading · School settings, 2026–27 · Grades are given for · Semesters · Letter scale · Plus and minus · Rounding · Up from .45 · 89.45% is an A−, 89.44% is a B+ · Semester 1 has ended · 11 of 14 classes are ready to close · Close 11 ready classes · 1 course uses different settings: Statistics\
Teacher: Class settings · Gradebook categories · Weight · Drop the lowest · Tests · 60% · 0 · Quizzes · 40% · 1 · Not applied yet: changes 27 students’ grades · Undo changes · Apply to 27 grades · Show letter grades · Set by your school: semesters, plus and minus, · round up from .45\
Student: Grades tab · Semester 1 (closed) · 85.5% B · Your final grade for the semester · Tests · 88% · Quizzes · 81.7% · 1 quiz score is dropped · Quiz 3 · 90% · Quiz 2 · 60% · Dropped · Leaving this one out helps your grade most · Quiz 1 · 40%

- **Teacher’s Grades page:** a menu at the top picks Semester 1 or Semester 2. The table shows that grade with its letter. Dropped scores are labeled “Dropped”.
- **Student’s Grades tab:** the current semester’s grade is the big number. The other semester is one tap away.
- **Missing work stays in the Missing list** even when it’s dropped, with “Dropped for now. You can still hand it in.”
- **Syllabus:** the letter scale, the rounding and any drop rule are added to “How grades are worked out” by themselves.
- **Before anything is graded:** “No grade yet”, with no letter.
- **If grades can’t be loaded:** an error message, never a guessed number.

## Build order

Each step can go live on its own. All of them start after the current gradebook changes are live, because they touch the same pages.

1. **Excused work:** Excuse for every kind of item, in Grades and on the item’s results. It needs nothing else here, so it goes first.
2. **Letter grades:** the Grading section on the Admin page with the scale and rounding, settings for one course, and the letter everywhere the class grade shows.
3. **Drop the lowest:** the setting, the “Dropped” labels and the Apply step.
4. **Semester dates:** the school-wide dates, the semester menu in Grades, “Counts in” on each item, and “Runs” on each course.
5. **Closing a semester:** “My grades are ready”, the admin’s Close and Reopen, saved grades, and folded-up units.
6. **Quarters and the other choices:** quarter grades, averages and shares, exam shares and the year grade. Your school doesn’t need these, so they come last.

**Notes for the build**

- The existing calculation in `lib/class-grade.ts` stays the only one. It gains the letter, the drop rule and a date range. Only closed grades are stored.
- STEMwise has no “school” record yet, and each teacher has their own school calendar. This needs one set of school settings and dates per school year, which admins manage and teachers’ classes read. It treats everyone on STEMwise as one school for now.
- The calendar sync keeps only the titles of events that aren’t school days. It needs to keep the dates of semester and quarter events too.
- Test rounding at the edges (89.45 and 89.44, and each other cutoff) on worked-out grades, because computer arithmetic can land just under a cutoff.
- With points that differ, dropping the lowest one at a time can miss the best choice. Test the drop rule against trying every combination.
- The student’s grade is still worked out only from scores they’re allowed to see, including which score is dropped.
- The admin’s list of classes returns counts only, never a student’s name or grade. A request to update a closed grade is the one exception: it shows that student’s old and new grade.
- On screen, say “semester” or “quarter”, never “grading period”, because “period” already means a class period.
- A class copied to next year keeps its drop rules. Settings for one course are copied only if the admin says so, dates come from the new school year, and closed grades stay with the old class.
- The grade views already have an “excused” status, and the class grade already skips it, but only videos ever set it. Practice, labs, assessments and hand-ins each need a saved excuse, and the database must refuse a hand-in for excused work.

**Not in this step:** “What do I need?”, changing a student’s overall grade by hand, sending grades to the school’s grade system, and more than one school on STEMwise.
