# Materials and Find (Nic, Dec 24, 2026)

Branch `claude/materials-15`, on release 15 (`claude/release-15`: co-teachers and school years). How it works and
why: `docs/materials-design.md`.

- **Materials**, a tab beside Units: everything in the class in one list. Sort by last changed,
  name, kind, unit, due date or what students see; show only what's in a unit, in none, hidden,
  not finished or archived.
- **Units** shows only units. Its search, kind buttons, Show archived and No unit section are
  gone; Materials and Find do those jobs.
- **Find** on every class page and Home.
- **+ New** asks which unit and starts with the one being taught. Every thing's page has a
  **Unit** box. Deleting a unit asks where its things go.

## Migration

After release 15's (the last is October 18, 2027). **Database first;** the app that's live before
works with it.

- `20271102120000_mastery_lab_materials.sql`: when each thing last changed, "Mark as not
  finished", and deleting a unit into another one. It changes no score, grade, or anything a
  student sees.

Spot check (0, then 0, then 2):

```sql
select count(*) from public.activities where changed_at is null;
select count(*) from public.activities where not_finished;
select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_not_finished', 'delete_unit_into');
```

## Decisions to look at

1. **"Mark as not finished" is new:** a teacher's own reminder on something hidden. Students
   never see it. Some things are marked by themselves, such as an assessment with no questions.
2. **Questions stay out of the list** until you choose Questions or search. A class can have hundreds.
3. **Resources, links, files and class news have no Archive** (they never did). Hide or remove them.
4. **Helpers don't have Materials,** since it's for making the class. They have Find, for the
   work, pages and students they can see, and their Units page still lists what's in no unit.
5. **Old links to a filter on Units** open Materials on that kind.
6. **"Recently deleted"** is left for later (`docs/roadmap.md`).
7. **A class copied to next year** gets its own Materials. "Not finished" marks aren't copied.

8. **A closed year's class** has the Materials tab and Find, to look at only. Find names the
   year of a class that isn't this year's. "Copy in a past class" is in + New and on an empty
   Materials page, as on Units.

## Checks

In the cloud, Dec 24, 2026:

- **Database:** the whole suite passes, with `materials.test.mjs` (what counts as a change, who
  can mark something, and where a deleted unit's things go).
- **Browser, Chromium:** the whole suite but the Mac-only files, once: 654 passed. Nine older
  tests failed: eight still expected the old Units page or one tab fewer, and one found Units
  showing two messages at once (fixed). Then those files and every Units test on the final
  version: 166 passed, none failed. `e2e/90-materials` has the twelve new ones.
- **Unit tests, types and lint** pass (one address test needs the internet, which the cloud
  doesn't have).

Not run yet: WebKit and the Mac-only tests. GitHub's checks and `npm run test:e2e -- --mac-only`
cover those before a deploy.

## Hand test

1. Open a class. **Materials** is the tab after Units. Is everything you remember making there?
2. Change **Sort by** to Kind, then Unit, then Due date. Press a column's heading too.
3. Set **Unit** to "Not in a unit". Open a row's **⋯** menu and put it in a unit.
4. Set **Show** to "Hidden", then "Not finished". Do the reasons make sense?
5. Open **Units**. Only units are there. Is anything you need missing?
6. Press **+ New**. It starts with the unit you're teaching. Add a link and read the message.
7. Press the **Find** box without typing. Then type part of a name, a word from inside a
   question, "homework", and a student's name.
8. Type something that doesn't exist. Does what it says help?
9. Open anything from Materials and change its **Unit** at the top.
10. On your phone, turn it upright and sideways, and try Materials and Find again.
