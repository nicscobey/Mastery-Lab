# Co-teachers: three fixes (Dec 24, 2026)

**Live since Dec 24, 2026** (release 16, `docs/review/release-16.md`).

Branch `claude/co-teacher-fixes`, on `main` (`11f1618e`, release 15), for release 16.

1. **Only an admin changes a class's school year.** The database asked whether the class's
   teacher is an admin, not the person asking. So a co-teacher with every period of an
   admin's class could change its year. Now it asks about the person. No page offers it: the
   form sends the year it already has.
2. **"Who has seen it" on class news** had the same mix-up: it followed the first teacher's switch.
   It also named and counted students of periods the asker doesn't have, for news sent to more
   than one period. Now each teacher has their own switch, and sees only their periods.
3. **Two teachers with one name:** "Add a teacher" and sharing a rubric show each one's email. Other
   teachers' emails stay out of it.

The other functions that act for a class's teacher were read for the same mix-up. No others use
the class's teacher to decide what a person may do.

## Migration

`20271120120000_mastery_lab_co_teacher_fixes.sql`, database first. The live app keeps working with
it. The new app also works before it, without the emails. It changes `update_course`,
`class_post_unseen` and `teacher_class_posts` where they stand, so it goes after any migration
that replaces them, and stops if one isn't as expected.

## Checks

In the cloud: types and lint; the database tests for co-teachers, class news, rubrics, classes,
school years, the Test student and the catalog; and the browser tests for co-teachers, rubrics and
Home in Chromium. The migration and its tests also pass on top of the admin Classes page
(`20271025120000_mastery_lab_move_classes.sql`). Not run: the whole suites, WebKit and Mac-only.

## Hand test

1. Give two teachers the same name. Open a class, **Settings**, **Add a teacher**, and type it:
   each has an email under the name.
2. As a co-teacher of one period, open **Class news** and turn on who has seen it. Open a post that
   went to several periods: only your period's students are listed.
