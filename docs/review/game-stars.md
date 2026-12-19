# game-stars: stars, earned with each answer (the student side)

Game mode, step 3, batch GS1 (`docs/game-mode-design.md`, "Steps 2 to 4:
build plan"). Branch `game-stars`, from `game-quest` (GQ1), which isn't live
yet: the two go live together, GQ1 first. Not pushed, not deployed.

- **Stars are decided by the server, inside the answer.** The same database
  step that saves an answer and works out the skill's level also records
  its stars, under the same lock. The browser never says how many stars to
  give.
- **What earns stars** (Nic's option B):
  - a right answer: **1** (2 on the Hard path once step 5 exists; until
    then every right answer is 1);
  - a **comeback**, right on a question that was missed the last time it
    came up in this practice: **+1**;
  - a skill **reaching Proficient**: **+5**, the first time, in this
    practice;
  - a skill **reaching Fluent**: **+10**, the first time, in this practice.
  - A wrong answer is 0. Stars never go down and are never spent.
- **Daily goal: 20 stars from answers** (a class setting, 20 by default;
  the teacher's control for it comes in GS2). After 20, answers still count
  toward Proficient as always; Proficient and Fluent stars still count.
- **What the student sees (Quest look only):**
  - "★ 7 / 20 today" on the start screen and next to the session tally;
    "Goal reached" once it's 20;
  - after each answer, under Salty: "+2 stars: right answer, comeback";
    past the goal: "Daily goal reached: no stars for this one, but it
    still counts toward Proficient.";
  - Salty, on the answer that fills the goal: "That's 20 stars today: goal
    reached! Keep going if you like. Every answer still counts toward
    Proficient.";
  - **How stars work**, open on the start screen the first time, until the
    student presses Got it; a closed "How stars work" after that. Its first
    line is Nic's, word for word: "Stars show how much good practice you've
    done. Your grade comes from reaching Proficient.";
  - on the results screen: "12 stars this run", "This week: 34 stars (last
    week: 20)" and a small bar for each day this week, Monday to Sunday.
- **Nothing anywhere about extra credit**, and no ranking: a student only
  ever sees their own stars.
- **Stars never change** answers, levels, Proficient, scores or grades, and
  nothing changes how existing attempts, levels, scores or grades are read.

## Migration

`20270110120000_mastery_lab_game_stars.sql` (applied to the local database
only):

- `courses.daily_star_goal` (20, between 5 and 100).
- `star_events`, a new table: one row per star reason (class, period,
  practice, student, attempt, card, answer, skill, kind, stars, school day,
  time). **Append-only** (no updates or deletes, even by the database
  owner, like the answer log). RLS: a student reads their own rows; a
  teacher reads their periods' rows; nobody writes to it except the answer
  function. Reaching Proficient and reaching Fluent are once per student,
  skill and practice (a unique index).
- `submit_response`: replaced with the same body plus two things: it notes
  whether the skill was at Proficient just before the answer, and, after
  the level is worked out, it records the stars and adds a `stars` key to
  its result. **The star step can't stop an answer from saving:** if it
  fails, the answer is saved and the result says `stars: null`.
- `private.award_stars`: the rules above. Not callable by any user.
- `private.star_school_day`: today's date in the teacher's school calendar's
  time zone for that school year, or Pacific time if they have none.
- `my_stars(practice, attempt)`: the caller's own stars for the practice
  page (today, this sitting, this week and last). Students in the practice's
  period only; anyone else is refused.

**Can the database go live before the code?** Yes. The old code ignores
the new `stars` key, and stars would simply start being recorded (they're
shown once the code is live). **Order:** after GQ1's migration (20270109),
which is after the video line's.

## Decisions

1. **One switch for the look and the stars.** GQ1's class switch is "Quest
   look and stars": with it off, no stars are recorded at all and nothing
   shows. With it on, every answer is counted for stars, **even for a
   student who chose Plain look**; they just don't see them. So a student
   who switches back sees an honest count, and GS2's period race and the
   extra credit plan (GS3) don't punish a student for their look.
2. **The daily goal is per class, per school day.** A student in two of
   Nic's classes has 20 in each. One answer that would cross the goal earns
   what fits (19 + a right comeback = 1 more).
3. **The school day** is in the teacher's school calendar's time zone (the
   calendar for the class's school year), else Pacific time. Weeks run
   Monday to Sunday.
4. **A comeback** is right on a question whose last answer in this
   practice was wrong, in any sitting. Salty's "Nice comeback!" now uses the
   server's comeback when there is one (GQ1 only knew this sitting).
5. **Reaching Proficient or Fluent pays once per practice:** the first time,
   on the answer that gets there. Losing it and getting it back pays
   nothing more. A skill that was already Proficient or Fluent before stars
   existed earns no bonus for it.
6. **Fluent** is the existing rule (Proficient, then 3 right repeats no
   slower than the time before), so a student is shown "+10 stars: reached
   Fluent". This is the one place stars touch timing; it is Nic's option B.
   Nothing else about stars depends on time.
7. **Voided cards earn nothing:** a voided card can't be answered.
8. **Removed students** keep their stars (the log is append-only); their
   practice page shows none, because `my_stars` only answers students in
   the period.
9. **No race guard needed for two tabs:** one student's stars in one class
   are decided one answer at a time (a short lock on that student and
   class), so two practices open at once can't both pass the daily goal.
10. **"How stars work" uses the tutorials record** (`stars_intro`), so
    "Show the tutorials again" in Profile opens it again.
11. **Results screen:** "this run" and "this week" are read fresh from the
    server when the session ends; if that read fails, the page's own count
    stands.
12. **Next school year:** stars are kept per class, so next year's class
    starts at zero; the daily goal is a class setting and will be copied
    with the class.

## Checks

All run on this branch on 2026-12-18:

- Typecheck, lint and build: clean.
- Unit tests: 486 passed, with the star wording in `lib/test/quest.test.ts`
  (what each answer says, "How stars work" word for word, never "points",
  "master", "extra credit" or speed).
- Database tests: 364 passed, with `game-stars.test.mjs`, run as the
  student, a classmate, the class teacher and another teacher: right 1,
  wrong 0, comeback +1 and Proficient +5 once, over 30 mixed answers;
  levels match a fresh replay; the daily goal stops answer stars at 20 (also
  across two practices in one class) while Proficient still pays and every
  answer is saved; another class starts at zero; Fluent +10 once, on the
  answer that gets there; stars off records nothing; a voided card earns
  nothing; who can read stars; nobody can write or change them; a removed
  student keeps theirs. The catalog: 81 tables, 183 functions.
- An older test (`response-order`) rewrites the answer log as the database
  owner on purpose; it showed that a foreign key from stars to answers
  would block the owner's repair tools, so stars keep the answer's id
  without one.
- **Full browser run** (`npm run test:e2e`): "Full suite: 348 passed, 1
  failed, 0 flaky, 18 skipped, 1 didn't run". The failure was a timeout in
  spec 21 (assessment controls, not touched here) while the computer's
  load average was near 90; it also timed out once on `game-quest`.
  **Rerun once:** spec 21 with the specs it depends on, 33 passed, 0
  failed. The new spec 48 (How stars work and Got it, stars per answer up
  to the daily goal, results, Plain look, phone width) passed.

## Hand test

Sign in as a student in a class with the Quest look on (the default).

1. Open a practice. The start screen shows "★ N / 20 today" and **How stars
   work** open, starting "Stars show how much good practice you've done.
   Your grade comes from reaching Proficient." Is it clear and friendly?
2. Press **Got it**: it closes. Reload: it stays closed, and you can still
   open it.
3. Start the run and answer one right. Under Salty: "+1 star: right
   answer", and the chip next to the session tally goes up by one.
4. Miss a question, keep going until it comes back, and get it right: "+2
   stars: right answer, comeback".
5. Keep answering right until the chip says "20 / 20 today · Goal reached".
   Salty says the goal is reached. One more right answer says it still
   counts toward Proficient, with no stars.
6. End the session. The results show the stars this run, "This week: …
   (last week: …)" and a bar for each day. Does the week bar read well?
7. Switch on **Plain look**: no stars anywhere. Switch it off again.
8. At phone width, the start screen, the chip and the results fit.
