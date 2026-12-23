# An Overview for students and parents (Nic, Dec 23)

Branch `claude/class-overview`, on top of `claude/question-types` (`609b800`). How it
works and why: `docs/class-overview-design.md`.

- **Students:** a class opens on **Overview**: the current unit, key dates for their
  own period, what's next, learning objectives, study and practice, your contact
  details, the syllabus and pinned resources. Unit work is the next tab.
- **Parents:** a student's page starts with their classes; each opens the same
  Overview, read only, with the syllabus and readings.
- **You:** your first tab is now **Dashboard**. A new **Overview** tab shows the
  page, and is where you type contact details and add dates.

## Migration

`20270510120000_mastery_lab_class_overview.sql`: three new tables (contact details,
added dates, their days), the functions behind the three pages, and new versions of
`parent_student_view` (adds how many things are missing) and
`private.can_see_content_item` (adds linked parents). **Database first;** the app
that's live now works with it. Spot check (0):

```sql
select (select count(*) from public.teacher_contacts) + (select count(*) from public.course_dates);
```

## Decisions to look at

1. **You edit it on its own tab, Overview, beside Dashboard.**
2. **Your account's email shows until you type another.** Clear the box to show none.
3. **Labs show the day they're due;** quizzes and tests, the day they open.
4. **Parents can now open** the syllabus, readings and files their student can open.
5. **Parents see Missing, Not started, Started and Done, never a score.**
6. **Every ungraded practice in the unit** is listed under Study and practice, with
   nothing to set up.
7. **See as a student** from Units opens Unit work, so it still matches the page you
   were on; from anywhere else in the class, their Overview.

## Checks

Run in the cloud, on `609b800`: typecheck, lint, production build, 965 unit tests (new:
`class-overview.test.ts`; one in `safe-fetch.test.ts` can't run there, no network), 39
database tests (new: `class-overview.test.mjs`; catalog, parents and content files) and
38 browser spec files in Chromium: the new `88-class-overview` and the others that open
a class, a student's work or the family pages. 262 passed; two checks in `88-look` still
expected the old tabs, were updated and pass. On `5a1a790`, also the resources, syllabus
and hand-in database tests. Older specs changed only for the new address of Unit work,
the tab names, and where a pinned resource is.

**Live Dec 23, 2026** (`fb08a50`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51450959740) passed (browser 712, 0 failed; database 779; unit 965), and Mac-only 72 passed, 0 failed.
Both needed one more run. On GitHub, spec 88 clicked while the page was still changing back
to its full size (the test now waits; that fix goes with the next release). On the Mac,
density drew 24 frames a second while the Mac was busy, then 32 once it was calm.

## Hand test

1. Open a class. The first tab says **Dashboard**; open **Overview** beside it.
2. Type your room, office hours and booking link. Press **Save**.
3. Press **Add a date**, name it, and pick a day for your first period. Are the other
   periods filled in with the right days?
4. Press **See as a student**. Is the first page what you'd want for the school's
   "home" page?
5. Check the quiz dates there against that period's.
6. Switch period on the bar. The dates change.
7. Open the unit from its button, then come back with the **Overview** tab.
8. As a parent, open your student, then the class, its syllabus and a reading.
9. Do steps 4 and 8 on a phone.
