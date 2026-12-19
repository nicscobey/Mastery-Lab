# game-quest: the Quest look for practice

Game mode, step 2, batch GQ1 (`docs/game-mode-design.md`, "Steps 2 to 4:
build plan"). Branch `game-quest`, from `main` (step 1, `game-meter`, is
already live). Not pushed, not deployed.

- **For the class (Class settings › Game mode (practice only)):** "Quest
  look and stars", **on** by default, with "not the default" when it's off.
  Stars come in the next batch; for now the switch turns on the look.
- **For each student:** a **Plain look** switch at the top of practice. It's
  kept with the student (on their profile), so it's the same on any computer
  and after signing out. The switch only shows when the class has the Quest
  look.
- **With the Quest look**, practice has:
  - a start screen: "Today's run: Moles practice", the student's skills in
    it with their status in words ("Developing · 3 more right"), Salty's one
    line, the full-screen rule, and **Start run** (which goes full screen);
  - a mission header on each card: "Mission: Reach Proficient in Molar
    mass", with the rule's four steps as dots, each with its word
    ("10 questions · 9 of last 10 · 4 of last 5 · Proficient");
  - Salty's one-line reactions: right, comeback, reaching Proficient, and on
    a wrong answer he points to the explanation;
  - a results screen at End session: answered, right, the skills that
    reached Proficient, and Salty's line;
  - a quick pop on a right answer and a gentle shake on a wrong one, none
    with reduced motion. The step 1 celebration on reaching Proficient
    stays as it was.
- **The plain look** is today's practice page plus the step 1 meter,
  exactly as before.
- **Practice only.** Quizzes, tests, labs and videos don't change.
- **Nothing about answers, skill levels, scores or grades changes**, and
  nothing changes how existing attempts, levels, scores or grades are read.

## Migration

`20270109120000_mastery_lab_game_quest.sql` (applied to the local database
only):

- `courses.game_quest` (on) and `profiles.practice_plain_look` (off): two
  new columns, no new tables. With the defaults, every class gets the Quest
  look and every student starts with it.
- `save_game_settings(class, settings)`: the class's teacher only; refuses
  any setting it doesn't know.
- `set_practice_look(plain)`: changes only the caller's own profile.
- Both set `search_path = ''`, and only signed-in users can run them.

**Can the database go live before the code?** Yes: the old code never reads
the new columns. **Order:** the migration is dated after the video and
Message N migrations (20270105 to 20270108), which aren't live yet. Deploy
this after the video line, as planned, or the video line's database changes
would then be older than the newest live one, and `db push` would need
`--include-all`.

## Decisions

1. **Salty is a still picture, not the 3D portrait.** The lab's portrait is
   drawn live by the 3D scene (three.js, his fur, the lab's lights), far too
   heavy for practice on a school Chromebook. I took one still from the
   real lab portrait (`public/practice/salty.jpg`, 8 KB, 192 px). The design
   asked to reuse the portrait component; this reuses its picture.
2. **Bundle size:** the practice page's scripts grew by **2.3 KB gzipped**
   (33.7 → 36.0 KB; 98.7 → 108.2 KB before compression), plus the 8 KB
   picture, which loads only with the Quest look. Next's image component
   would have added another 5.8 KB of script, so Salty is a plain image.
3. **"The class setting" is one switch on the class**, under a new "Game
   mode (practice only)" card in Class settings, not a per-practice default.
   The design says it's for the class, and nothing about it differs by
   practice.
4. **Each sitting opens on the start screen.** A reload or coming back to
   practice later shows "Today's run" again. Leaving full screen in the
   middle of a run still shows the usual "Practice in full screen" panel,
   so a returning student isn't sent back to the start.
5. **A comeback here means "missed earlier in this sitting".** The browser
   only knows this sitting's answers. In the next batch the server decides
   comebacks (for stars, across all this practice's answers) and Salty will
   use that.
6. **Salty speaks on the start screen, after each answer and on the
   results screen,** not while a question is waiting. A line above a
   question you haven't answered yet is one more thing to read.
7. **The start screen has no due date line.** Students can have their own
   due dates, and the practice page right before it already shows the right
   one.
8. **The skill words on the start screen** come from the class (as My
   skills shows them); "N more right" comes from this practice's answers,
   like the meter.
9. **The "Answered in 12 s" line after an answer stays,** in both looks, as
   it was. It isn't part of the Quest look and gives no reward.
10. **If anything the Quest look needs can't be read,** the page is plain
    and practice carries on.
11. **Next school year:** "Copy this class for next year" isn't built yet.
    The switch is stored on the class, so the copy will carry it, and the
    Plain look stays with the student.
12. **Specs 11 and 31 now press Start run** instead of "Enter full screen",
    because classes have the Quest look by default. Spec 11 also picks an
    answer inside the choices: the first label in the practice area is now
    the Plain look switch.

## Checks

All run on this branch on 2026-12-18:

- Typecheck, lint and build: clean.
- Unit tests: 484 passed, with `lib/test/quest.test.ts` (the mission's
  steps, the status words, Salty's lines, nothing about speed).
- Database tests: 358 passed, with `game-quest.test.mjs` (the class teacher
  only, unknown settings refused; a student's look is their own; signed-out
  visitors refused; no direct table writes) and the catalog (182 functions).
- Browser tests: specs 11, 31 and the new 47 (a run from start to results,
  motion and reduced motion, Plain look kept after a reload, the teacher
  switching it off, phone width) passed.
- **Full browser run** (`npm run test:e2e`, Chromium and WebKit): "Full
  suite: 336 passed, 5 failed, 0 flaky, 18 skipped, 5 didn't run". All 5
  were timeouts or a page that didn't load while the computer was
  overloaded (load average over 100): 15 (test builder), 21 (test
  controls), 23 (school calendar), 28 (late policy) and 31 test 5
  (practice page). **Rerun once** (those 5 files, with the specs they
  depend on): 71 passed, 0 failed.

## Hand test

Sign in as a student in a class with practice open (use a computer, not a
phone, for steps 1 to 5).

1. Open the practice and press **Start practice**. Does the start screen
   read well: "Today's run", your skills with their words, Salty's line?
   Does Salty's picture look right at that size?
2. Press **Start run**. On the card, is the mission header clear? Do the
   four dots and their words make sense to a student?
3. Answer one right and one wrong. Does the little pop or shake feel right,
   not silly? Is Salty's line helpful, especially after a wrong answer?
4. Press **End session**. Does the results screen feel like the end of a
   run?
5. Switch on **Plain look**. Is that what you'd expect a student to find?
   Switch it back.
6. On a phone or a narrow window: the start screen and a card. Do they fit
   and read well?
7. As the teacher: **Class settings › Game mode (practice only)**. Is the
   wording of "Quest look and stars" clear?
