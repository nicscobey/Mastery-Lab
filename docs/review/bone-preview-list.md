# Preview on a bone lab's page uses the class's list (Dec 29, 2026)

Branch `claude/bone-preview-list`, from `main` (9eccdc85). Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`).

On a bone lab's page in a class, Preview ignored the class's bone list and showed
Standard. The link left out which class it was for. Now it says it, as the
"+ Add lab" list's Preview already did.

- No migration. Nothing stored changes. Students' labs were not affected: the
  database gives their attempt the class's list.
- Not changed: Preview in the library and on the lab's own page shows Standard, because
  they aren't a class's pages. That includes the library when it's opened from a class.
- A teacher can change a class's list, but not go back to "none picked". Standard with no
  changes gives students the same bones.

## Tests

- As a teacher: Preview from the lab's page in a class whose list is Essentials with two
  names added and one left out shows exactly those bones and numbers of parts.
- As a student: the same list, from the lab's page into the lab.

Checked: types, lint on the changed files, 1,542 of 1,542 unit tests, and the 14 dissection
database tests, which run as the student. On the MacBook Pro, 42 of 42 browser tests in
Chromium: the dissection table, with the two new ones, and labs in units. Not run: the full
suite (not pushed).

## Hand test

1. In a class with a bone lab, open the unit and choose Change next to "Bone list". Pick
   Essentials, uncheck one bone in the lab's part of the body, and save.
2. Open the bone lab from the unit and choose Preview, then go in to the bones. The card
   lists only the bones on your list, without the one you unchecked.
