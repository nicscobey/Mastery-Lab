# Work for only some students, and student groups (Dec 24, 2026)

Branch `claude/some-students`, on `claude/rubric-override` (`b7582964`), so it needs that release
first. How it works: `docs/some-students-design.md`. Asked for by Nic, who approved the
drawings and going live as drawn (Dec 24).

- **Who gets it:** everyone, everyone except some, or only some, on practice, quizzes, tests,
  labs, videos and hand-ins. Start from a list, a table, or who missed a test.
- **Different dates for some** students, while assigning or later.
- **Not given** in Grades: never missing, never counted. Give it or take it away there.
- **Make-ups** from a test's results: another day, or a different version.
- **Groups** on the Students tab: mix the class by level, keep two students apart, move by
  dragging or by picking, print a seating list, and keep lists only you see.
- **Teams students pick** themselves, until a day you choose.
- **One hand-in for a whole group:** one score, changed for one student, or "Wasn't there".

## Migrations

Three, in this order, after `20270720120000` (the rubric override's). **Database first:** the
app that's live now keeps working with them, and this app needs them.

1. `20270801120000_mastery_lab_student_groups.sql`
2. `20270802120000_mastery_lab_who_gets_it.sql`
3. `20270803120000_mastery_lab_group_hand_ins.sql`

The second and third replace existing functions and views with the same ones plus one
check. If anything else going out first changes one of those, they have to be made again
from it. No score changes. Spot check, 0 right after they run:

```sql
select (select count(*) from public.work_not_given)
     + (select count(*) from public.hand_ins where group_set_id is not null);
```

## Decisions to look at

1. **"Only some" doesn't include students who join later,** unless it keeps up with a list or
   group. "Everyone" and "Everyone except" do.
2. **A different version has its own column in Grades.** Those students are taken off the first
   test, so only the version counts for them.
3. **Taking work away after a start** asks first. Answers and scores are kept, hidden and not
   counted; giving it back brings them back.
4. **Mixing makes a draft.** Students see nothing until you press Save these groups.
5. **Hand-ins only:** 3D labs stay one for each student.
6. **Waiving a late penalty** on a group's hand-in covers the whole group.
7. **Downloading a group's hand-ins** gives each student a copy with their own score.
8. **Who was in the group is kept from the first hand-in,** so moving tables later changes
   nothing about that work.
9. **The last day to pick a team** ends at 11:59 PM.
10. **A student's own score keeps its share** when a rubric's total changes and the group is
    graded again: 6 of 10 becomes 12 of 20.

## Checks

Run in the cloud on release 13: typecheck, lint, production build; 1,068 unit tests (one in
`safe-fetch.test.ts` can't run there, no network); all 897 database tests; and the browser
tests nearest this work in Chromium, about 450, none failing. New: `who-gets-it`,
`student-groups` and `group-hand-ins` in the database tests, `who.test.ts` and
`groups.test.ts`, and `87-some-students.both`. Group scores were checked with a rubric, with
every row needed and with a final score typed over it.

**Live Dec 24, 2026** (`a2bff763`, release 14): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51669977662) passed (browser, Chromium and WebKit: 867 passed, 0 failed; database 933; unit 1,098), and Mac-only 72 passed, 0 failed.

## Hand test

1. Open a quiz's **Periods & dates**, tick a period and press **Change** under Who gets it.
   Choose **Only some students** and check two. The button says "Open to 2 students…".
2. Press **+ Different dates for some**, pick one of them and give a later due time. Assign it.
3. In **Grades**, everyone else shows **Not given**. Click one, press **Give it to…**, then Undo.
4. Open the results of a test someone missed and press **Make-up for…**. Set a new day.
5. On **Students**, press **Groups**, then **New groups**. Make lab tables, keep two students
   apart, and save. Click a name, then **Move … here**.
6. Make **A list just for me**, add two students, and press **Give these 2 some work**.
7. Make **Teams students pick**. As the Test student there's nothing to pick (it's in no group);
   as a student, Home shows the note.
8. In a hand-in's **Settings**, choose **One for each group** and your lab tables. Assign it, and
   hand in as a student. Someone else at the table sees it's handed in.
9. Grade it: one score for the table. Press **Change** for one student, and **Wasn't there** for
   another. Grades shows each of the three.
