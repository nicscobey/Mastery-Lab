# Home, class news and the News list

Status: **built 2026-12-24** on `claude/home-news`, on top of release 10. Nic approved the
drawings, the build and going live on 2026-12-24. Email is left out until there's an email
sender (roadmap, stage 1).

## 1. Rules for every Home

- Every group has a limit (`HOME_LIMITS` in `lib/home-items.ts`), and "See all" opens the
  rest on its own page.
- One row per item, never one per period, and one button per row.
- **Dismiss** takes a row off Home until something changes. See-all pages list what was
  dismissed, with **Put back**.
- The Test student is never counted or listed.
- Two columns on a computer, one on a phone, most urgent first.

## 2. Teacher Home

| Group | Shows | "See all" |
| --- | --- | --- |
| Happening now | quizzes and tests on their days, or with a student on them (3) | the live view |
| Today | the day's periods, with bell times when the calendar has them | `/still-open` |
| Needs grading | hand-ins, answers, labs and videos waiting (4) | `/needs-grading` |
| Needs attention | students who may need help (3), work to check (2) | `/needs-attention` |
| Coming up | everything with a date, with how many are done (4) | `/coming-up` |
| Class news | the newest post, and "Post class news" | `/class-news` |

- **Happening now** has a test from the day it opens through the day it's due, in the
  teacher's own time zone. Without a due time, only the day it opens. A later grade lock
  doesn't keep it there. While a student is taking it or waiting to be let back in, it's
  there whatever the day (make-ups too). Each period follows its own days.
- **Still open from earlier days** (`/still-open`, from a line under Today) lists the rest:
  tests someone hasn't finished, with Open live view and Close now. A make-up (a student's own
  dates) is in Happening now on its own days, before they begin too. Helpers don't get
  Close now. None of this changes when students can take a test.
- **Needs grading** has one Grade button for the item. The grader opens with every period
  that has something waiting.
- **Needs attention** keeps "May need help" (missing work, no work in 7 days, struggling)
  apart from "Work to check" (leaving a tab, working very fast).
- Practice without a due date isn't on Home. It's on the class pages.

## 3. Dismiss

What brings a dismissed row back:

| Row | Comes back when |
| --- | --- |
| Needs grading | someone else hands in |
| Needs attention | there's a new reason for that student |
| Past due, practice to continue | the due date changes, or the work changes |
| A score | the score or note changes |
| Class news | the teacher changes its title or message |

Dismissing a student on Home is the same as dismissing them on the class page: both clear.
**Put back** takes back exactly what that one press did. Dismissing never changes work, a
score, or what anyone else sees.

## 4. Class news

- A post has a title, a message in the full editor, periods (of any of the teacher's
  classes), when it appears (now or later), and how long it stays on Home: 1 day, 7 days
  (the default), 14 days, or until the end of the unit. Afterwards it's still under "See
  all class news".
- Drafts can miss anything. Posting needs a title and a period.
- Students see it on Home and at the top of the class's Overview. Opening the list or
  pressing Dismiss counts as seen.
- Observers see the same posts, on their list of students and on each student's page.
- **Show who has seen each post** is one switch per teacher, off at the start. While it's
  off the database doesn't return the numbers at all. Observers are never counted.
- No comments or replies.
- Students and observers never read the tables. The functions return only posts that have
  appeared, in a period the student is in now.

## 5. Student Home

In this order on a phone: open now, past due, today and tomorrow, coming up; new scores;
class news; keep practicing; my classes. "All my work" (`/my-work`) has everything, with
what was dismissed. A score says it's ready and never what it is.

## 6. The News list

- "News" in the menu, and a bell in the bar on phones. Teachers and students have it.
  Observers in no class of their own don't.
- **Nothing is stored for a line.** Each one comes from what Home and the class pages
  already read (`lib/news-data.ts`), so it can't disagree with them.
- The last 14 days, 50 lines at most, newest first. The panel shows 8.
- **New** means it happened after "Mark all as read" and hasn't been opened. Before that
  was ever pressed, only the last 3 days are new.
- "Due tomorrow" starts at 7 AM the day before, and "Past due" is said once, at 7 AM the
  day after, in the reader's own time zone.
- Profile › News turns kinds off. Class news and scores are always on for students.
- The count is read just after a page opens (1.5 seconds, so the page goes first), after a
  change, and at most every 5 minutes. Opening the site at Home brings the list with the page.

## Later

Email and the weekly summary, arranging Home, announcements from a Canvas course, and
copying posts to next year (roadmap, "Designed as one" › 1 and 2).
