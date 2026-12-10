# Student Home: what's due next (branch `student-home`)

Built from `docs/due-days-design.md` §5 (on `main` only, commit d6a9e0b),
using today's due times. There are no bell schedules yet, so school days are
weekdays.

## The migration

- **File:** `supabase/migrations/20261219120000_mastery_lab_student_home.sql`
- **Additive only:**
  - a new column, `courses.color`, filled in for existing classes;
  - two new tables, `student_hidden_items` and `calendar_feeds`;
  - new functions.
- **Applied to the local database** (no reset). It is not on hosted.
- **What it adds:**
  1. **Class colors:**
     - `courses.color` is one of 8 palette names: blue, teal, green, amber, purple, red, orange, pink;
     - each teacher's classes are filled in by creation order;
     - a trigger gives a new class the teacher's next color;
     - `set_course_color` is for the class's teacher only.
  2. **Hidden items:**
     - `student_hidden_items` stores the student's own rows;
     - RLS lets a student read only their own rows, and teachers have no access;
     - writes go only through `hide_past_due_items` and `show_hidden_item`.
  3. **A test's skills:** `my_test_skills`. **New results:** `my_new_results` (added after review, 2026-12-10).
  4. **The calendar feed:**
     - `calendar_feeds` stores only the SHA-256 hash of the token;
     - `make_calendar_feed`, `turn_off_calendar_feed` and `my_calendar_feed` manage it;
     - `calendar_feed(token)` is granted to `anon`. It is the only new thing anon can call.
- **Catalog:**
  - 59 tables;
  - authenticated has SELECT on 56;
  - 123 RPCs;
  - anon can execute `calendar_feed` and `keep_alive`.

## Decisions I made (recommendation from the doc where there was one)

**Tests card**
1. **School days are weekdays** (Q3). The card covers quizzes and tests opening by the end of the 3rd school day after today. The countdown counts calendar days ("Today", "Tmrw", "3 days").
2. **Tests already open (or in progress) are in the card too**, marked "Open", with Start or Resume. The doc only covers tests that are about to open.
3. **Submitted and closed tests are no longer on Home.** The doc says quizzes and tests never go in the homework lists. Results stay on the class page (Unit work). Spec 17 now checks the class page.
4. **"Study N skills"** links to My skills with `?test=<period test>`. A "Study for …" card at the top lists the test's skills, each with its level and Practice (or Review when Proficient). It also handles skills with no practice assigned ("No practice assigned for this skill yet"). When every skill is Proficient the button says "Review", as the doc says.
5. **A test's skills** come from its questions and random blocks. The hidden "Only on this test" skill and archived skills are left out. "Proficient" is the same `student_skill_status` the Skills page uses.

**Homework lists**
6. **Past due:**
   - Practice counts as unfinished when not every skill is Proficient. It also counts as finished if it closed at 100%, per §6: "everything Proficient at the deadline is not past due".
   - A lab counts as unfinished until it's handed in.
   - Past due drops off Home 14 days after the due time (Q9). The hidden list uses the same 14 days.
7. **The past-due action** reads "Finish it" (one of the doc's four labels), whatever the item.
8. **"Today"** is shown above tomorrow for unfinished homework due later today. The doc says this is needed.
9. **"Tomorrow"** means the next school day. On Friday the heading says "Monday". Homework due over the weekend is in "Homework coming up".
10. **"Done this week (N)"** counts finished homework due this week, Monday to Sunday, with its result. Finished homework with no due date isn't listed, so the done Linear equations review (no due date) is no longer on Home.
11. **The header** reads "N things due tomorrow" (or "due Monday"). It counts homework only, as asked.
12. **Hide all** hides what is in the past-due list right now. The database skips anything that isn't past due any more, such as an extended deadline. Hidden items come back on Home automatically if the deadline moves later, because the hidden filter only applies to the past-due list. Teachers never see hiding (Q5).
13. **Saved state:** Hide and Show on Home update the page at once and show "Hidden from Home. Your teacher still sees it as usual." or "Back on Home." If saving fails, the item comes back with an error.
14. **Due times** read "Due Mon 9:55 AM (Period 4)", "Today, …", "Tomorrow, …", or with the date when more than a week away. There is no "start of class" wording until bell schedules exist, as the build plan says.

**Calendar feed (§5.5)**
15. **The token** is 32 random bytes, base64url (43 characters), and only its hash is stored (Q7). The link is shown once.
    - If the feed is already on, the dialog says so and offers "Make a new link" (which revokes the old one) and "Turn off calendar link" (with a confirm).
16. **The rate limit** is per token through `last_fetched_at`, written at most every 5 minutes. The response is also cached (`Cache-Control: private, max-age=900`). There is no 429: a calendar app that polls too often is still served.
17. **Event times:**
    - A test runs from the student's own opening time to their own close.
    - A test with no close time ("When I close it", from 8c) is shown as 1 hour from its opening, and says "Open until your teacher closes it".
    - **Changed after review (2026-12-10):** the feed has no time limit (`minutes` is gone), because a student's time limit shows their extra time to anyone they share the calendar with. Events keep `starts_at` and `ends_at`. The DB test checks the exact keys of a quiz event.
    - Homework is 15 minutes long, starting at the student's own due time, including any extension.
    - LAST-MODIFIED is when the feed was built.
18. **What the feed includes:**
    - only active periods and items that have opened;
    - nothing archived;
    - from 14 days ago to 60 days ahead.
19. **Labs** get their name from the app's lab list. The database only returns the lab id.
20. **The link is `/cal/<token>.ics`.** It's public in the proxy, and a bad or revoked link returns 404.
    - The "Add to Google Calendar" button opens `calendar.google.com/calendar/r?cid=webcal://…`.
    - The "Add to Apple Calendar" button is a `webcal://` link.

**Class colors**
21. **The palette:** blue, teal, green, amber, purple, red, orange and pink, using Tailwind 600/700 shades that are readable on white. The dot is always next to the class name.
22. **Colors are given per teacher.** A student whose two classes come from different teachers could see the same color twice (in the seed, Algebra and Chemistry are both blue).
    - **Changed after review (2026-12-10), app-side only:** going down the student's classes in Home's order (by name), a class whose color is already taken shows the next palette color the student isn't using (`distinctClassColors` in `lib/student-home.ts`, applied in `getStudentCourses`, so Home, the sidebar and the class pages agree). With more than 8 classes a color repeats. The teacher's color in the database is unchanged.
23. **There's no class settings page**, so the color picker is in My classes → "Edit class", with the name, subject and year.

**New results (added after review, 2026-12-10)**
26. **What counts as new:** a quiz or test whose result reached the student in the last 3 days. Nothing stores when a result reached a student, so `my_new_results` works it out from the rule that released it: "Release results" (the time it was pressed), on submit (when the attempt that counts was handed in), or after the window closes (the later of the period's close and their own). Never before they handed it in.
27. **The line** sits under Continue: "New results:" then each title as a link to its result page (`/tests/<id>`), with the class and its color. There's no score on Home (someone may be looking over their shoulder); the score is one click away. Nothing shows when there are none. At most 20, newest first.

**Other**
24. **The Home tour** step "Assignments" is now "Homework" with new text.
25. **Lists drawn in the browser:** Home's due lists depend on the student's own days, so they are drawn in the browser, in its time zone, the same way `LocalTime` does.
28. **The tour popup stays on screen (fix, 2026-12-10).** When a step's target is taller than the screen (Home's Homework), the popup used to be placed above the top of the screen, where it couldn't be clicked. It now sits at the bottom of the screen when there's no room above or below (`app/ui/guided-tour.tsx`).

## Tests

- **DB:** `supabase/tests/student-home.test.mjs`, 9 tests:
  - new results: manual release, 3-day cutoff, on submit, other students, leaving the period;
  - colors;
  - hiding only one's own past-due items;
  - the extension case;
  - test skills;
  - the token hash;
  - revocation and "Make a new link";
  - other students' data;
  - the 5-minute write;
  - removal from a period;
  - anon privileges.
- **Unit:** `lib/test/student-home.test.ts`, 10 tests (one for distinct class colors).
- **Browser:** `e2e/22-student-home.spec.ts`, using `e2e/home-fixture.mjs` for its data. It covers:
  - the header and the tests card;
  - Study 1 skill;
  - Hide, Hide all and Show on Home across reloads;
  - the calendar link fetched signed out, then Make a new link and Turn off;
  - New results: the line, no score, the link to the result;
  - each of the student's classes has its own color;
  - phone width (390 px), with a screenshot;
  - the teacher's class color.
  - Specs 10, 12 and 17 are updated for the new Home.
  - `closeTour` (e2e/helpers.ts) now waits until the tour stays closed, because a step can wait for Home's lists to appear.
  - Screenshots are git-ignored (`/e2e/screenshots/`), so "update screenshots" means they are regenerated by the run. The new one is `36-student-home-phone.png`.
