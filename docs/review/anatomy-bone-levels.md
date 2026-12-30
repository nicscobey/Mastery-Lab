# Review: three bone lists for the bone labs

Branch `claude/anatomy-bone-levels`, on top of release 8
(`claude/release-after-next`, 394838da). Live since Dec 29, 2026, evening (release 9, `9eccdc85`). Design: `docs/labs/dissection-lab.md`,
"Bone lists".

## Needs Nic's OK

1. **Adding one lab by itself** says which list it will use, or asks once if the class
   has none, in "+ Add lab" and in the library's Add. Built as in the drawing, before Nic's
   answer to it (the coordinator's call): https://claude.ai/artifact/EoievznE6bAkh9jkRBYTR9.
2. **The new facts**, for the five small skull and neck bones, the eight wrist bones and
   the cuneiforms: `lib/labs/dissection/regions/`.

## What's built

- Essentials (30 bones, 22 key parts), Standard (45, 56) and Extended (55, 81), and
  single names added or dropped.
- Sixteen more bones, on both bodies: lacrimal, palatine, vomer, inferior nasal
  conchae, hyoid; the eight wrist bones; the three cuneiforms.
- **The class's list on its unit:** a line at the top of a unit with a bone lab, and
  Change, with the three lists and a check for every name (Nic: pick it once).
- Learning, quick checks, practice, the practical, the score, Salty and the lab's
  page follow the list.

## Decisions

- The picker's rows are the library's own (`WhatToAddRow` in `what-to-add.tsx`), with
  "On the list" and "Left out" in place of "Will be added" and "Won't be added".
- From a class, the library adds other labs without asking. A bone lab opens the box
  first, so the teacher sees which list it will use.
- Undo takes the lab back out. A list picked with it stays the class's list.
- Changing the list never touches work that's started. The pop-up says so, with the numbers.
- Only teachers who may change the class's settings see Change. Others see the line.
- With no list picked, the class has Standard, and it's stored as "none picked".
- After a bone lab is added, the message says which list it uses, read then, and says so if the
  class's list was changed while the box was open.
- The wrist bones are named inside their group, as the tarsals are, not picked up one by one.
- Extended has 55 bones to name, not the plan's 56: the three cuneiforms take the
  place of "the cuneiforms".
- The practical is always as close to 10 questions as the list allows, and never
  asks about one thing twice. On Essentials the skull has 9.
- Six quick checks have an easier question for a list without the parts they ask about.
- "Medial condyle" counts for the tibia's as well as the femur's: the bone is on the screen.
- A list that leaves out a whole lab shows a plain message in that lab.

## Migration

`20271214234500_mastery_lab_bone_lists.sql`, after release 8's `20271214234000`:

- `courses.bone_list` and `lab_attempts.bone_list`, both empty to start with;
- `class_bone_list` (a teacher of the class): the list, and how many labs and students use it;
- `save_bone_list` (a teacher who may change the class's settings; the list picked with a
  first lab never replaces one that's there) and
  `lab_bone_list` (a student, for work that's open to them);
- an attempt's list is set by the database when it starts, whatever the page asks for, and can't
  change (attempts from before there were lists have none, and still open);
- copying a class copies its list.

No stored attempt, answer or score changes. **The database can go live before the
code.** Spot check:

```sql
select count(*) filter (where bone_list is not null) as classes_with_a_list from public.courses;
-- 0
select private.is_bone_list('{"list": "standard", "add": [], "drop": []}') as yes, private.is_bone_list('{"list": "all"}') as no;
-- true, false
```

## Checks

- Unit tests: all pass (the list tests go through every lab on every list, both bodies).
- The first version's questions, choices, accepted names and scores are the same
  as before for 60 made-up attempts at each lab.
- The whole database suite: every test about this change passes. One test in it
  ("a student's page: the current unit...") fails late in the evening, on release 8 too: its
  dates mix the computer's day and UTC's.
- Six whole runs in the demo, one for each mix of list, lab and body tried: no errors.
- Browser tests on the MacBook Pro (Chromium): all 49 tests of the anatomy labs and of labs
  in units pass, with new ones for a class on Essentials whose list changes halfway, the
  list on its unit (change it, reload, phone width), and adding one bone lab (no list yet,
  someone else picks first, a list already there, Cancel).
- On release 8 (394838da), on the MacBook Pro: 113 of 113 browser tests pass, for the library
  (Chromium and WebKit), labs in units, the first versions and the dissection table (Chromium),
  with a new one for a bone lab added from the library to two classes. The database's dissection
  and catalog tests and all 1,516 unit tests pass.
- With release 9's two later migrations after this one, all apply, the bone list tests pass and
  nothing temporary is left.
- **Not run yet:** the full suite (not pushed).

## Hand test

In the app:

- In a class with no bone list, add a bone lab from a unit. Is it clear that you're picking for
  the whole class? Add a second one: does it say which list it will use?
- In the library, add a bone lab to two classes, one with a list and one without. Is it clear
  which list each will use, and which one you're picking for?
- At the top of the unit, is it clear which list the class has? Press Change. Is it
  clear what a check means, and what happens to students who have already started?

In the demo (https://claude.ai/artifact/NbkgLFXmgTYqqnsnjwkqnp):

1. Choose Essentials, then "Bones: the skull". You should see 7 bones, and no names
   on the small ones in the eye sockets and nose.
2. Go back, choose Standard, and open the skull again. There should be 15.
3. Pick up the hyoid and the vomer. Are the facts right, and at the right level?
4. Choose Extended, then "Bones: the shoulder and arm". Pick up the carpals. Can you
   tell the eight wrist bones apart by their labels?
5. Do the lab practical. Is anything asked that you didn't see?
