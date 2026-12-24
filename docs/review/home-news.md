# Home, class news and the News list (Nic, Dec 24, 2026)

Branch `claude/home-news`, on release 10 (`291424f`). How it works and why:
`docs/home-news-design.md`.

- **Your Home:** happening now, today's periods, needs grading, needs attention, coming up
  and class news. Every list is short, with "See all", and one Grade button per item.
- **Students' Home:** what's open, past due and due next, new scores, class news, and
  practice to go on with. "All my work" has everything.
- **Class news:** posts to any of your periods, now or later. Observers see them too.
- **News:** one list in the menu of what's new, with settings in Profile.
- **Dismiss:** takes something off Home until there's something new about it.

## Migration

`20270620120000_mastery_lab_home_news.sql`: five tables (`class_posts`,
`class_post_periods`, `class_post_seen`, `news_state`, `home_dismissals`) and their
functions. `work_to_grade` also says when each one was handed in. **Database first;** the
app that's live before it works with it, and no work, score or grade changes. It goes
after release 10's three. Spot check (0):

```sql
select count(*) from public.class_posts;
```

## Decisions to look at

1. **Email choices aren't shown yet.** They wait for an email sender.
2. **Practice without a due date isn't on your Home.** It's on the class pages.
3. **The number cards and "Class progress" are gone from Home.** Classes and each class's
   Dashboard have them.
4. **Limits:** may need help 3, work to check 2, needs grading 4, coming up 4 (students 3),
   past due 3, scores 3, class news 1.
5. **Class news and scores can't be turned off** by a student.
6. **Changing a post's title or message makes it new again** for everyone.
7. **Observers see class news but have no News list.**
8. **"Seen" is opening or dismissing.** The switch to show it starts off.

## Checks

Run in the cloud, on top of release 10: typecheck, lint, a production build, all 843
database tests, and 1,025 unit tests (one in `safe-fetch.test.ts` can't finish there). In
Chromium, every browser spec file except the lab ones (30, 33 to 41: no graphics card
there), about 600 tests. They found two real faults, both fixed: on a phone held sideways,
"Post class news" squeezed out the class's name, and the student's Home moved by a line on
a phone as the date came in.

**Live Dec 24, 2026** (`28787f1`), together with full rubrics: [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51584794968) passed
(browser 808, 0 failed; database 854; unit 1,033), and Mac-only 72 passed, 0 failed.
Two older tests (`05-student`, `70-units-visibility`) read the closed News list instead of the
page, so they now look at the page itself. No stored answer or score changed.

`43-early-clicks` fails if it runs after `24-class-settings` on the same data; it passes on
fresh data, and in the usual lanes they're apart.

## Hand test

1. Open Home as a teacher. Is the first thing you see the right one? Try it on a phone.
2. Under **Needs grading**, press **Grade** on work two periods have. Are both there?
3. Press **Dismiss** on a row, then **Undo**. Dismiss it again, press **See all**, and put
   it back.
4. Press **Post class news**. Write one for two periods, and post it.
5. As a student in one of them, look at Home and the class page. Open **News**.
6. Press **Dismiss** on the post. It's still under "See all class news".
7. As the teacher, open Class news and turn on **Show who has seen each post**. Does it
   name the right students?
8. Change the post's message. It's new again for the student.
9. As an observer, open your students. The post is there, with nothing to press.
10. In **Profile › News**, turn one kind off. It's gone from the list.
