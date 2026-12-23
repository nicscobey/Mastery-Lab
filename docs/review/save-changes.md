# Save changes on work students can open (Nic, Dec 23)

Branch `save-changes`, on top of `d74bb8f` (with the stricter test waits,
`0439591`), with `claude/practice-quiz-finish` and `claude/canvas-ungraded-groups` merged in. Pictures approved by Nic on Dec 23. The rule: `docs/ux-principles.md` §5.

- **Drafts, and assigned work that hasn't opened,** save by themselves, as before.
- **Work students can open** (assessments, practice, hand-ins, videos, shown
  resources, a shown syllabus): edits wait in a bar along the bottom. "3 unsaved
  changes. Students see the old version until you save." **See changes**,
  **Cancel 3 changes**, **Save changes**. They save together, all or none.
- After: "Saved. Periods 2 and 3 see this now.", which goes away by itself.
- **See changes** lists each one, before and after. Changed and new questions
  and skills are tagged in their list.
- **Leaving asks:** a link, Back, "See as a student", or closing the tab. If the
  browser closed anyway, the changes are kept and offered back next time.
- **Two windows:** if another one saved first, it says so before saving over it.
- **Students:** someone reading a resource or the syllabus is told it changed and
  switches when ready. Someone partway through a hand-in sees the new
  instructions, what changed, and that their pages are still there.

## Migration

`20270411120000_mastery_lab_save_changes.sql`: a table for a teacher's unsaved
edits (only that teacher can read it), five functions, and a column that marks a
question written for an open assessment but not saved onto it. Nothing existing
changes by going live.

**The database can go live before the code, and must.** Spot check (0):

```sql
select (select count(*) from public.unsaved_edits)
     + (select count(*) from public.assessment_question_holds where waiting);
```

## Decisions to look at

1. **"Students can open it" means any live period has opened.** An assessment
   open in Period 2 and tomorrow in Period 3 holds changes for both.
2. **These still act on the click:** dates and weights (their own buttons), extra
   time, excuse, show or hide, show scores, Archive, Replace the video.
3. **A question in a video** has its own **Save question** button already, so
   that is when students get it. Moving one on the timeline waits.
4. **What a later try earns, on a video students have answered,** still asks at
   the top of the page whether to change scores they already have.
5. **Unit notes, headings and links** on the Units page still save as you type:
   the page has no editor to hold them. Worth a later look.
6. **A new question on an open assessment** is made right away but isn't on the
   assessment, and stays out of practice, until Save changes. Cancel leaves it
   off; it isn't deleted.
7. **Print** moved into **More** once assigned, as in the pictures.

## Checks

Run in the cloud on the combined version (with `claude/practice-quiz-finish` and
`claude/canvas-ungraded-groups`): typecheck, lint, 946 unit tests (new:
`lib/test/open-work.test.ts`), 743 database tests (new: `save-changes.test.mjs`).
Browser, Chromium only: every spec the cloud can run went once on this branch
before the merges; what that turned up was fixed, and those specs, the ones the
merges touched and the new spec 81 pass on the combined version. One test in
`safe-fetch.test.ts` can't run in that container (no network).

**Live Dec 23, 2026** (`1f3adb5`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51407252510) passed
(browser, Chromium and WebKit: 684 passed, 0 failed; database 743; unit 947), and Mac-only
66 passed, 0 failed.

Older specs changed only where they expected open work to save by itself (06, 07,
11, 15, 32, 44, 45, 52, 63, 64, 87, 91, 93). Fixed along the way: the "Open" label
on a student's Home was too pale to read easily.

**Known, small:** in Safari, typing another address or using a bookmark in the moment
after Save changes, while the page is still fetching itself again, can bring the teacher
back to the page they left. The changes are saved, and trying again works. Links, the left
menu and Reload are fine, and Chrome doesn't do it (tested with that fetch slowed down).

## Hand test

1. Open a quiz that's a draft and change its name. "Saved automatically", no bar.
2. Open one students can open. Change its name and a setting: the bar counts 2.
3. Press **See changes**. Is it clear what students will see?
4. Click another page: it asks. **Keep editing** stays.
5. Press **Save changes**: the green bar names the periods, then goes away.
6. Change something and close the tab (choose Leave). Open the quiz again: the
   change is there, with "from earlier today".
7. Press **Cancel 1 change**: it's back to what students see.
8. On your phone, type in the instructions: the bar is one line above the keyboard.
9. As a student, open a resource. Change it as the teacher and save. Come back to
   the student's tab: "Your teacher updated this reading".
