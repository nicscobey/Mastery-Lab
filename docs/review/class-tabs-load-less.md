# Class tabs load only what they show (Dec 22)

Branch `claude/project-thread-i9mjx3`, from `main` with the units dragging and
labs changes live. No migrations.

Every class tab used to load the whole class: every item, skill, question
count and resource's text, about 920 KB for a class the size of a Canvas
import. Now:

- **Syllabus, Students, Settings and Manage periods** load the class, its
  periods and its units, plus the short lists they show (the current unit's
  skills; the published practice for extra credit).
- **Overview and Grades** load the items that can be assigned, but no skills,
  questions, resource text or headings. Overview asks for the current unit's
  skills and the pinned resources by themselves.
- **Units** still loads everything, because it shows everything. The gradebook
  categories load alongside it instead of after.

Nothing on any page should look different.

## Decisions to look at

None. The other pages that use the full loader are unchanged.

## Checks

- `e2e/44-long-lists.spec.ts`: the short lists match the class, with a skill
  shared in from another class, an archived skill and a draft practice.
- Specs 85, 86 and 94 moved from browser lane a to lane b: lane a was close to
  GitHub's 30-minute limit, and one run was cut off there.
- Not timed: the Mac was busy, so there are no before and after times.

## Hand test

1. In your big imported class, click through Overview, Students, Grades,
   Syllabus and Settings. Each shows what it did before, sooner.
