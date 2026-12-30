# Three small fixes from the check of release 7 (Dec 28, 2026)

**Live since Dec 29, 2026** (release 8, `394838da`). Branch `claude/live-site-fixes-11`, on main `21cb0848`. No migration.

1. **Labs and lessons weren't in Recent.** A lab's own page now is, as "Lab" or "Lesson", for
   students and for a teacher trying it. The lab under way still isn't.
2. **"Save and go back" after reading a proof** went to the lab's page. It now goes back to the
   page they came from, usually Needs grading. For someone who came straight in, it's still the lab's page.
3. **Work added from the library and taken back with Undo** could stay in Recent. It now leaves the
   list, in every browser tab.

A page that says "Save and go back" uses `useGoBack` in `app/ui/way.tsx`, which goes where the way
back above the page's name goes.

Left alone: work deleted another way can stay in Recent until it's opened; it then says it isn't
there and leaves the list. The same lab in two classes shows once in Recent, the last one opened.

## Checked

`lib/test/way.test.ts`, `e2e/89-investigation-lab.spec.ts` and `e2e/97-library-tests.both.spec.ts`.

## Hand test

1. As a student, open a lab from Home, go to another page, and press Recent: the lab is there.
2. As a teacher, open Needs grading, press Read on The unlabeled jar, give the last proof its
   points, and press "Save and go back": you're on Needs grading.
