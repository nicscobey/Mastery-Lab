# Dragging in Units, and labs only when assigned (Nic, Dec 22)

Branch `claude/project-thread-i9mjx3`, from `main` with the new look live.

**Dragging in Units**

- One item lifts. The browser used to take a picture of the row and its
  closed ⋯ menu, which reaches over the rows below, so those rows seemed to
  lift too. Now a small card with the item's name follows the pointer.
- Picking an item up by its name moves the item. It used to start the
  browser's own link drag.
- The item lands where the gold line is. Before, the line was always above
  the row, but an item dragged down landed below it.
- Dropping between two rows puts it there. It used to go to the end of the
  unit, because the gap counted as the unit.
- The new order shows at once instead of after the server answers.
- Units: the same rule, and a unit can now be dragged to last place.
- Week by week: the same card, and names work there too.

**Labs**

- Students have no Labs in the menu, and no "Practice on your own" on their
  class page.
- `/labs` sends a student to Classes. A lab's address, typed without an
  assignment open to them, says where assigned labs are and has no way in.
- The database refuses a new lab attempt that isn't for an assignment,
  however it's asked for.
- Assigned labs work as before.

## Migrations

`20270227120000_mastery_lab_labs_when_assigned.sql`: a rule on new rows of
`lab_attempts` (they must have an assignment). It changes no existing row, and
undoing it is dropping one trigger. It leaves `start_lab_attempt` alone,
because the letter-grades work replaces that function.

**The database can go first.** The code live before this deploy keeps working
for assigned labs; a student who starts free play in between is told their
progress isn't being saved.

Not applied to the everyday local database: other branches share it, and it
would stop free play in their code. The tests used their own databases.

Spot check after the push:

```sql
select tgname, tgenabled from pg_trigger where tgname = 'lab_attempts_assigned';
-- one row, 'O'
```

## Decisions to look at

1. **Free play is gone for students, even on an assigned lab.** An assigned
   lab was already guided only. Teachers can still open free play in Preview.
2. **Old free play is kept.** A student who did a lab on their own can still
   open its report from the lab's address. Nothing was deleted or rescored.
3. **A drop takes the place of the row it's on**: above it when dragging up,
   below it when dragging down. From another unit, the half of the row decides.
   Dropping on a unit's name still adds it at the end.

## Checks

- Unit tests: 819 passed. Database tests for labs and the catalog passed
  locally. The full checks run on GitHub.
- New: `e2e/94-units-drag.both.spec.ts` (Chromium and WebKit), rules for where
  a drop lands in `lib/test/class-units.test.ts`, and a student refused every
  way into a lab in `e2e/12-labs-in-units.spec.ts` and
  `supabase/tests/lab-attempts.test.mjs`.
- The 3D lab tests now use assigned labs for students (36, 38, 39). They run
  on the Mac before the deploy.

## Hand test

1. In **Units**, drag an item down two places by its name. Only a card with
   its name moves, and the gold line shows where it will go.
2. Drop it. It lands on the line at once.
3. Drag it back up by its ⋮⋮ handle, and drop it in the gap between two items.
4. Drag it onto another unit's name. It goes to the end of that unit.
5. Drag a unit below the next one.
6. Switch to **Week by week** and drag an item to another day.
7. Sign in as a student. There's no **Labs** in the menu or on the class page.
8. As that student, open an assigned lab from Home. It opens and saves as before.
