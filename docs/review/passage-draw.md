# Review: `passage-draw` (random draw pulls whole passage groups)

Roadmap "Random N from a skill, pulling a whole passage group" ("Waiting
for you" item 8 in `docs/review/README.md`). Nic chose **option A**
(2026-12-20). Branch from `release-dec20` (61f4bf8, which has shared
passages K5 and the Canvas passage import K6), so its database change
goes live after K5's (`20270205120000`).

## Look at first

- **Papers drawn from now on change; papers already dealt don't.** A
  random block from a skill whose questions share a passage now brings
  the passage's questions together. Papers students already have, their
  answers, scores and printed versions already saved are not touched and
  are read exactly as before. A skill with no passages draws exactly as
  before (every question is a group of one).
- **Printed shuffled versions now keep a passage's questions together**
  too. K5 did this for online papers only; a shuffled print version could
  split a passage's questions. Fixed in the same function.
- **A block that can't be made exactly is refused before assigning**
  (the Questions tab and the Periods & dates blocker say so, and the
  database refuses too). If the skill changes after assigning so that N
  can no longer be made (for example a question is moved into another
  passage), a student starting is refused with the same message rather
  than given a short paper (fail closed), as already happens when a skill
  runs out of questions.

## What's built

- **The draw (option A).** The block's pool (the skill's active questions
  that aren't held for another assessment or picked on this one) is split
  into groups: each passage's questions in the pool, and each question on
  its own. The groups go in random order and each is taken if it fits in
  what's left of N and N can still be made exactly from the groups after
  it. So every student gets exactly N questions, a passage's questions
  always come together, and they count as that many of the N.
- **A passage's questions keep the skill page's order** (oldest first) and
  sit together on the paper, so the paper shows the passage once before
  its run, as K5 does. Shuffled papers shuffle the passage as one group.
- **Test builder, Random tab.** Under the skill: "6 questions to draw
  from. A passage’s questions come together and count toward the
  number." A number that can't be made says so and suggests the nearest
  that can: "A passage's questions are drawn together, so 4 can't be made
  exactly from this skill. Draw 3 or 6 instead, or add questions that
  don't use a passage." Add random block stays off until it can.
- **The block's row** says "A passage’s questions come together." when
  its skill has passages, and shows the problem in amber if the skill has
  changed since and N can't be made.
- **Assigning** is blocked with "A random block can't be made from whole
  passage groups. Change how many it draws, or add questions that don't
  use a passage to its skill." (page check, and the database's).
- **Preview as student** draws the same way.

## Migration

`20270213120000_mastery_lab_passage_draw.sql`:

1. `private.passage_draw_fits(sizes, N)`: can N be made exactly from
   whole groups (a 51-bit reachability mask; N is at most 50).
2. `private.random_pool_groups(assessment, skill)`: the block's pool as
   groups (passage, or the question itself) with sizes.
3. `private.random_draw(assessment, skill, N)`: the draw above. Returns
   nothing when N can't be made exactly; callers refuse.
4. `private.test_items_problem` replaced: as before, plus "a random block
   can't be made from whole passage groups" (publishing, assigning).
5. `private.build_assessment_paper` replaced: identical except that a
   random block draws with `random_draw`, and a refusal names the reason.
6. `private.print_paper` replaced: draws with `random_draw`; shuffled
   versions keep a passage's questions together.
7. Grants: the three new functions are internal (revoked from public,
   anon, authenticated, service_role).

No tables or columns change. **Stored data:** no existing paper, answer,
attempt, score, grade or print version is changed or read differently.

**Can the database go first?** Yes, after K5's migration. The old code
never calls the new functions; for skills without passages papers are
drawn exactly as before, and with passages the old code already shows a
passage once before its run (K5). Until this code is live the builder
wouldn't warn before assigning, but the database refuses, and the old code
shows its words as they are ("A random block can't be made from whole
passage groups."). In practice no passages exist on the live site until
K5's code is live.

Spot check after pushing (should list three functions, all `private`):

```sql
select p.proname, pg_get_function_identity_arguments(p.oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in ('passage_draw_fits', 'random_pool_groups', 'random_draw')
 order by 1;
```

## Decisions

1. **Random order of groups, not "groups first".** Groups and single
   questions are taken in random order (each only if N can still be made),
   rather than always taking passages first. Every question keeps a fair
   chance, and the guarantee is the same: exactly N, groups whole.
2. **Exact N always wins over a simple greedy pick.** The draw looks ahead
   (e.g. groups of 3, 2, 2 and N = 4 always give the two 2s), so a block
   the builder accepts never fails at the start.
3. **Same points:** a random block gives each drawn question the block's
   "points each", whichever group it came from, so every paper is N × that.
   Nothing new to decide.
4. **The group is the passage's questions in the pool:** draft, archived
   and held questions, and questions picked on this assessment by hand,
   stay out of it (as they stay out of the pool today). A passage with one
   question in the pool is one question.
5. **A group bigger than N is never split**; it just isn't drawn.
6. **The suggestion** names the nearest numbers below and above that can be
   made (up to 50 and the pool's size).
7. **Preview as student** now leaves out questions held for another
   assessment, as the real paper always has. If N can't be made (the
   builder already says so), the preview takes whole groups while they fit.
8. **Retakes:** each attempt draws a fresh paper (as before), the same way.
9. **Printing "same version"** draws once, so every printed copy is the
   same; "different versions" draws each version this way.

## Checks

- Typecheck (`next typegen` + `tsc`): clean. Lint: clean. Build: passes
  (the first build caught a type error in spec 83's fixture import; fixed).
- Unit tests: 708 of 708 pass. New `lib/test/passage-draw.test.ts` (5
  tests: groups, exact-N check, nearest numbers, 2,400 seeded draws each
  checked for exactly N and whole groups in order, the builder's and
  blocker's messages).
- DB tests: full suite 561 of 561 pass. New `passage-draw.test.mjs` (8
  tests, run as the students): exactly N with whole groups in order at
  the block's points over 10 students, and resuming keeps the same paper;
  shuffled papers keep groups together; only-passage skills (N not
  makeable, every group bigger than N, more than the pool) refused at
  assigning and printing, N exactly filled by groups works; draft and
  archived questions stay out and the rest of their passage still comes
  together; another attempt draws a fresh exact paper and the first stays
  as dealt; a skill changed after assigning refuses the start with the
  passage message (fail closed); print versions and "same version"; the
  new functions can't be called by a teacher.
- Browser, the specs for what changed (83 new, 15 test builder, 76 shared
  passages, 32 printing): 31 of 31 pass.
- Full browser suite (Chromium and WebKit): 479 passed, 2 failed, 18
  skipped. Both failures are spec 41 (lab frames a second, titration and
  density: 20 frames a second against a floor of 30). Rerun once: 41 failed
  the same way again (5 passed, 2 failed). This batch changes no lab code;
  the machine was busy with other sessions' full suites (load average 15.7
  over the last 15 minutes at the rerun). It needs the quiet-machine rerun
  planned for the release.

## Hand test

1. Open a skill with two questions on their own. Click **New passage**,
   write a short passage, and add three questions about it (Save and add a
   question). You should see the three under the passage header.
2. Make a new quiz. In **Add questions › Random**, choose that skill. You
   should see "5 questions to draw from. A passage’s questions come
   together and count toward the number."
3. Type **4** in How many. It should be accepted (the passage's 3 and one
   question on its own). Click **Add random block**: the row says "Each
   student gets 4 questions drawn from 5 questions. A passage’s questions
   come together."
4. Make a second skill whose questions are all about passages (two
   passages of 3). Add a Random block from it with **4**. You should see
   the plain message suggesting 3 or 6, and the Add button stays off.
   Does the wording make sense to you?
5. Assign the first quiz to a period and click **Preview as student**. The
   passage should show once, with "Questions 1–3 are about this passage."
   (or 2–4), and 4 questions in all.
6. Preview again a few times: the question on its own changes, the
   passage's three always come together in the same order.
7. Print the quiz with **Different versions** (3). Each version should
   have the passage once, before its three questions.
