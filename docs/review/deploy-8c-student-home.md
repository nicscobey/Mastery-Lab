# Deploying phase 8c and student Home

Prepared 2026-12-10. **Nothing has been pushed, deployed or run against
hosted.** You run every step below.

## Where things stand

- **Branches (all local):**
  - `main` is at d6a9e0b (the due-days design doc). It's one commit ahead of `origin/main` (8d7d0f1).
  - `phase-8c` has `main` merged in (3d9cda3), with no conflicts.
  - `student-home` has `phase-8c` merged in (387bad9), with no conflicts. **It holds everything:** main, 8c and student Home.
- **Checks after the merges:** everything passes on both branches.

  | Check | phase-8c | student-home |
  |---|---|---|
  | Typecheck, lint, build | pass | pass |
  | Unit tests | 240/240 | 250/250 |
  | DB tests | 228/228 | 237/237 |
  | Browser tests (Chromium + WebKit) | 168 passed | 175 passed |

- **New migrations,** compared with `origin/main` (whose newest is `20261217120000_mastery_lab_tests_live.sql`):
  1. `20261218120000_mastery_lab_tests_controls.sql` (8c), already reviewed.
  2. `20261219120000_mastery_lab_student_home.sql` (student Home). You approved it with changes; it was then amended. Please look again at:
     - `calendar_feed` no longer returns `minutes`;
     - the new `my_new_results` function (section 3).
- **New environment variables:** none for these two. `CALENDAR_SYNC_KEY` belongs to the school calendar, a later deploy.

## The dry run didn't finish here

I ran `npx supabase db push --remote --dry-run` from `student-home`. It printed one line and then hung:

```
Target: project mastery-lab (nlgkgtgaqtspnvyrwabs) · production
```

- I stopped it after about 25 minutes. A second try with `--debug` and a 90-second limit stopped at the same line.
- **Why:** without `--password`, this CLI (3.6.0) logs in to hosted through your Supabase account, and that sign-in can't happen from here.
- **What to run yourself:** `npx supabase db push --remote --dry-run`. It should list exactly the two migrations above. If it lists anything else, stop.

## Deploy steps, in order

Run these outside school hours: the 8c migration replaces the test-taking functions while they're in use.

1. **Check the hosted migrations.** Run `npx supabase db push --remote --dry-run`. It should list `20261218120000_mastery_lab_tests_controls.sql` and `20261219120000_mastery_lab_student_home.sql`, and nothing else.
2. **Apply the migrations before the code.** Run `npx supabase db push --remote` and confirm.
   - This order is safe because both migrations only add to what the live app uses:
     - new tables, columns and functions;
     - functions replaced with the same arguments;
     - `closes_at` may now be empty;
     - every class gets a color, and a trigger fills it in for new ones.
   - **Code first would break things for a few minutes:** pages would call functions that don't exist yet, such as `close_test_period_now`, `my_new_results` and `calendar_feed`.
3. **Spot-check hosted** (SQL editor):
   - `select count(*) from public.courses where color is null;` returns 0;
   - `select has_function_privilege('anon', 'public.calendar_feed(text)', 'execute');` returns true.
4. **Move `main` forward to `student-home`:**
   ```bash
   git checkout main
   git merge --ff-only student-home
   ```
   This fast-forwards, because `student-home` already contains `main`.
5. **Push:** run `git push origin main`. Vercel builds and deploys `main` by itself.
6. **Leave the old branches alone.** `phase-8c` and `student-home` don't need pushing; `main` now holds both.

## What to check on the live site

Sign in as a teacher, then as a test student.

**Phase 8c**
- A quiz assigned with no close time ("When I close it") shows "Close now" on the period row and in the live view. "Close now" closes it and submits anyone still working.
- A test assigned with a close time still closes at that time.
- In the live view, the desktop alert summary counts different students ("3 students left: …"), not departures.
- **Reload during a sitting:** reloading records "reloaded", not "left".
- **Submit:** the submit confirmation opens as an in-page dialog. Esc closes it, and focus stays in it.
- **Allow another attempt:** it still works.

**Student Home**
- **Header:** shows the date and "N things due tomorrow".
- **Quizzes & tests · next 3 days:**
  - countdown, the class with its color, and the time and length;
  - "proficient in X of Y skills";
  - "Study N skills" opens My skills with that test's skills.
- **Homework:**
  - Past due, with Hide, Hide all, "Hidden past due (N)" and Show on Home;
  - Tomorrow, Homework coming up, Done this week.
  - A hidden item still shows as Late or Missing to the teacher.
- **New results:** after releasing a quiz's results, the student sees "New results: <quiz>", linking to the result. There's no score on Home.
- **Class colors:** a student with two classes in the same color sees different colors. The teacher's Edit class → Class color still saves.
- **Add to my calendar:**
  - Make my calendar link, Copy link, then open the link in a private window: it downloads `stemwise.ics`, and quiz events have no time limit.
  - Make a new link: the old link returns "Not found".
  - Turn off.
- **Phone:** at phone width, nothing runs off the side.

## Risks

- **8c replaces the test-sitting functions in place.** A student mid-test during the migration could see one error and need to reload. Hence the advice to deploy outside school hours.
- **Calendar links are a new public address (`/cal/<token>.ics`).**
  - The token is 32 random bytes, and only its hash is stored.
  - A bad or turned-off link returns 404.
  - Responses are cached privately for 15 minutes, so a turned-off link can keep working that long in a calendar app that already has it.
- **Class colors:** the migration gives every existing class a color, in creation order per teacher, which briefly locks `courses` as it updates every row. It's quick at this size.
- **Rollback:**
  - The code can be rolled back in Vercel (Instant Rollback).
  - The migrations can't be undone with a command. Both only add things, so the older code runs fine on the newer database: rolling back just the code is safe.
- **Local `main` has d6a9e0b, which isn't on GitHub yet.** It's only the design doc, and step 5 pushes it with everything else.
