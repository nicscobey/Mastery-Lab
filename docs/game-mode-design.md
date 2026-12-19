# Game mode for practice

Status: **step 1 live** (`game-meter`). **Steps 2 and 3 are queued**
(2026-12-18): see "Steps 2 to 4: build plan" below and `docs/queue.md`.
Step 4 waits for step 5. What was agreed is in
`docs/roadmap.md`, "Game mode for practice"; wireframes:
https://claude.ai/artifact/K2PnQxiNw1k4pyRLsyP2Ur.

**Ground rule:** reward accuracy and coming back, never speed or volume.
Points, looks and the class goal never change a grade. Practice only:
quizzes and tests stay plain.

## Steps, each one live on its own

| Step | What students see | Database | Changes grades? |
|---|---|---|---|
| 1. Next-goal meter | Last 10 answers and "3 more right puts you at Proficient" on each card; a celebration on getting there | None for the meter | No |
| 2. Quest look | Mission at the start, results at the end, Salty reacting; a class setting (on), and each student can switch to plain | Two settings | No |
| 3. Points and the class goal | Points for right answers and comebacks; one bar per period, no ranking of students | Points log, class goal | No |
| 4. Power-ups | 50/50, Ask Salty, Come back later, earned by good habits | What's earned and used; hints on questions; a class switch (off) | Through step 5's rule |
| 5. Choose your path | Easy (+5) or Hard (+15) before a card | Question difficulty, a new proficiency rule; a class switch (off) and a per-unit path lock | **Yes** |

Step 4 goes live with step 5 or after it, because a card answered with help
has to count as an Easy card.

**Who turns steps 4 and 5 on (Nic, 2026-12-18):** the teacher. Power-ups
and Choose your path are **off** in every class until the teacher turns each
one on in the class settings (one switch each, practice only; quizzes and
tests never have them). A teacher can also lock a unit's practice to one
path, for example Hard only before a test. Students choose only within what
the teacher turned on. Settings copy to next year like other class settings.

## Step 1, as built

- The meter is option 1 of the wireframes: it shows the real rule, works in
  any look, and is the same picture My skills already uses.
- Answers are read from `my_recent_answers` (the student's own rows only)
  when the session opens and after each answer. "More right" uses the same
  calculation as My skills (`moreRightNeeded`).
- The celebration shows once, on the answer that gets there. The database
  decides that, not the meter.
- **If the answers can't be read,** practice goes on without the meter and
  shows the old progress sentence.
- **Empty:** ten empty boxes and "10 more right puts you at Proficient".
- **No setting:** it only shows what the rule already is.
- **Copied to next year:** nothing to copy.

## Steps 2 to 4: build plan

Queued 2026-12-18, in this order, each from the one before:

- **GQ1. Quest look** (`game-quest`, from `main`): class setting and a
  per-student Plain look; start screen, mission header, Salty, results
  screen. No new tables.
- **GS1. Stars: earning and the student side** (`game-stars`): `star_events`,
  written by the server with each answer; the star chip, reasons, "How stars
  work", "Your week".
- **GS2. Teacher side and the period race** (`game-stars-teacher`): the Game
  mode settings, Practice days (7) and Stars (7) on Students, the period race.
- **GS3. Extra credit for stars** (`game-stars-extra-credit`): **ask first**,
  because it adds a gradebook item. Built only after Nic says "go GS3".
- **GP1. Power-ups**: blocked until step 5 is live.

## Step 5, in detail

The rule, the migration plan and its own questions are in
`docs/game-mode-path-rule-design.md` (2026-12-17). Its questions replace 5 and
6 below.

## Questions for you

Steps 2 to 4 need 1 to 4. Step 5 needs 5 and 6.

1. **Points.** Recommended: right answer 5 (Easy) or 15 (Hard); right on a
   question missed before, +5; reaching Proficient, 50; Fluent, 100; first
   practice on a new school day, 20. Until step 5, every right answer is 5.
2. **Daily cap.** Recommended: 200 a day from answers. Proficient, Fluent
   and the new-day bonus don't count toward it.
3. **What fills the class bar.** Recommended: skills reaching Proficient,
   not points. It can't be filled by grinding, and it's what you want more
   of. A skill counts once per student.
4. **Next year's copy.** Recommended: settings yes; points and the class
   bar start again at zero.
   **Answers (Nic, 2026-12-18):**
   - 1, points: not settled. Nic's first thought is 1 point a question.
     Before deciding, brainstorm it through what students see and are told,
     what teachers see and are told, which settings a teacher controls, and
     how points clearly differ from grades.
   - 2, daily cap: yes. The point is practice spread over several days, so
     a student can't finish everything in one sitting. The number waits on 1.
   - 3, class goal (Nic, 2026-12-18): the **period race** ("Class goal:
     3 options", option 3 in the wireframes), not the flask, for now.
   - Points (Nic, 2026-12-18): **stars, option B** in the wireframes ("Stars:
     three ways to count them"): 1 star for a right answer on the Easy path,
     2 on the Hard path, +1 for a comeback, +5 for reaching Proficient, +10
     for Fluent; every bonus is shown when it happens. The details are
     still being worked out with Nic.
   - Stars details (Nic, 2026-12-18): always called stars, with a "How
     stars work" panel; a wrong answer is 0, stars never go down or get
     spent; daily goal 20 stars from answers, after which answers still
     count toward Proficient and the Proficient/Fluent bonuses always
     count; the period race measures the average share of the unit's skills
     at Proficient, not stars, with no student names; per-class settings:
     quest look and stars on, daily goal 20 (teacher can change), period
     race on with its own switch, power-ups and Choose your path off.
   - Extra credit for stars (Nic, 2026-12-18): **off by default**; the
     teacher turns it on for a unit or for one practice and sets the amount
     and **which gradebook category** it goes in. The teacher sets a star
     target; partial stars give partial credit (half the target, half the
     credit); the daily cap still applies. Only stars earned by the due
     date count, unless the teacher chooses to count later ones too. In
     Grades it's its own extra-credit item and never changes the practice's
     own score; it's its own column in the export. **Students aren't told
     it exists**: no extra-credit line on the card. When it's on, the
     teacher chooses whether students are told the star target.
   - Settled (Nic, 2026-12-18): **no ranking**, not even anonymous; each
     student sees their own week next to last week. "How stars work" says
     "Stars show how much good practice you've done. Your grade comes from
     reaching Proficient." (true whether or not extra credit is on). The
     extra-credit item is **hidden from students until the due date** by
     default; the teacher can switch that.
   - Points design is complete; steps 2 to 4 can be built from it.
   - 4, next year: yes. Settings copy; points and the class bar start at zero.

5. **How many Hard cards Proficient needs.** Recommended: 2 right among the
   last 5, and "no difficulty set" counts as Easy only once a skill has
   enough Hard questions. Otherwise a skill with no Hard questions could
   never reach Proficient.
6. **Students' existing progress.** Recommended: practice already assigned
   keeps today's rule to the end; only practice assigned after the change
   uses the new one. Nobody loses Proficient, and no grade moves.
