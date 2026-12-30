# STEMwise UX principles

Status: **in force** (2026-12-09). Every new feature and every change to a
screen follows these rules. If a design needs to break one, say so in its
design doc and explain why.

They come from looking at what makes Canvas hard to use, and doing the
opposite. Short version: **one place for each thing, plain words, sensible
defaults, and never leave anyone wondering whether something worked.**

---

## 1. One page per item

- Everything about an item (a practice, lab, assessment, resource) lives on
  **its own page**: content, settings, dates and periods, results. Teachers
  never go to a second screen to finish setting something up.
- Long pages are split into **tabs on that page** (for example Questions ·
  Settings · Periods & dates). Each tab label shows a short status line, and
  each tab ends with a "Next →" button.
- **One primary button per page**, in the same place every time (top right
  of the page header). Section-level buttons stay inside their section.
- Students get the same idea: **one student page per item** showing
  instructions, due time, status, score, feedback, attempts left and linked
  resources, top to bottom.

## 2. Units are the only way content is organized

- Content lives in units, in the teacher's order. Grades, Home, "what's due
  next" and similar screens are **views** of that content, never separate
  places to put things.
- Don't add a new top-level area for a new kind of content. Add it as a kind
  of item in a unit, or as a tab on the class (like Syllabus).
- Information sits **next to the work that uses it** (for example a resource
  linked from a practice), with one copy edited in one place.

## 3. Plain words

- No LMS jargon on screen (no "module", "assignment group", "posting
  policy", "until"). Say what it does: "When do students see scores?",
  "Last time to start".
- Item names: Skill / Practice / Lab / Resource, plus the assessment name
  in `docs/navigation-redesign.md`. Students see "homework" for assigned
  work. Never "master"/"mastery" (see `CLAUDE.md`).
- Buttons say what will happen: "Assign to 4 periods", not "Submit".
- Every status is a word, not just a color or icon: Draft, Assigned, Live
  now, Late, Missing, Scores released.

## 4. Sensible defaults, few settings

- **Every setting has a default** that works for a typical class, so a new
  teacher can create and assign anything without changing a setting.
- Defaults come from **course defaults** (class settings). A new item copies
  them when it's made; changing a default never silently changes existing
  items. Settings changed from the default are marked "● changed".
- Before adding a setting, ask: could a good default plus one exception
  cover it instead? Don't add a setting nobody will change.
- Options that only matter when something is on (for example the attempt
  rules) stay hidden until it's turned on.
- Information STEMwise already knows (gradebook weights, late policy, bell
  times) is **filled in, never typed twice**.

## 5. Always show what happened

- Until students can open it, edits **save as you go**. There is no Save
  button on a draft, and that has to be obvious:
  - a green **"✓ Saved automatically"** pill in the page header, which
    changes to "Saving…" while saving and to a red "Not saved, retrying…"
    if the connection drops (never fail silently);
  - next to it, who can see the change: "Only you can see this draft"
    before assigning, "Students can't open it yet" after;
  - once students can open it, the pill goes away and changes wait in the
    bar along the bottom (the table below);
  - a one-time tip the first time a teacher opens a builder ("STEMwise saves
    a draft as you work on it…", with Got it).
  - a small green **"✓ Saved"** right next to the setting that was just
    changed, for about 1.5 seconds, then it fades. For text boxes it
    appears once the teacher stops typing, not on every key. If a save
    fails, a red message stays next to that setting until it works.
- **Toasts only for bigger actions**, never for each small save: for
  example "Assigned to 4 periods", "Skill removed · Undo", "Late policy
  applied to 14 grades". Offer Undo in the toast when the action can be
  undone.
- Screen readers hear the header status, not every field's checkmark, so
  saves aren't announced over and over.
- **Saving never shows anything to students** (Nic, Dec 23, 2026). Work is
  always saved, and the teacher decides when students get it:

  | What changes | When students get it |
  |---|---|
  | A draft, or assigned work that hasn't opened | It isn't open yet, so edits just save |
  | Work students can open (questions, instructions, points, readings), typos included | On **Save changes**, a normal Save button in a bar along the bottom. Built: `app/ui/save-changes.tsx` around the page, and `hold` on each field that saves itself (`app/ui/open-work.tsx`) |
  | **Dates** on assigned work | On a click that says what will happen: "Move Period 2 to Mon, Jan 11" |
  | Anything that rewrites grades (category weights, drop the lowest, the late policy, letter grades) | On a click, with how many grades will change |
  | Extra time, excuse, show or hide, show scores | At once: that click is the decision |
  | Announcements, discussions, class questions | On Post. An email goes out only from its own checkbox, and an edit never sends it again |

  - A change that waits is yellow, says what is still true ("Period 2 is
    still due Fri, Jan 8"), and has a way back (Cancel, or Undo changes)
    next to the button that uses it. It never says "Apply" when it can say
    what happens. Reuse `app/ui/confirm-dates.tsx` for dates.
  - Nothing is left waiting where nobody sees it (Nic, Dec 23): leaving with
    unsaved changes asks. Only if the browser closed first are they kept, and
    the page offers them back when it's opened again. No list elsewhere.
  - Say **Save changes** and **Cancel 3 changes**, and afterwards "Saved.
    Periods 2 and 3 see this now." Not "share", "update students" or "publish".
  - A student with a reading or a hand-in open is told it changed ("Your
    teacher updated this"): a reading switches when they say so
    (`app/ui/work-updated.tsx`).
  - A student in the middle of something is never moved: a test they
    started stays the version they started, and work they've done is kept.
  - Every new feature that students see says in its design which row of the
    table it is.
- Don't use orange dots or "changed" labels for anything except unsaved
  or not-yet-applied changes. A setting that differs from the course
  default gets a neutral "not the default" tag.
- Students see "Saved" after every answer and a **receipt** after
  submitting ("Submitted 10:42 AM · 8 of 8 answered").
- Errors say what went wrong and what to do next, in plain words, next to
  the thing that failed. Never lose what someone typed.
- Anything hard to undo (archive, delete, release scores) asks first and
  says exactly what will happen. Prefer undo over confirmation where
  possible.

## 6. Fewer clicks for common tasks

- Design the most common task first and count its clicks.
- Prefer **bulk actions** to one-at-a-time (all periods at once, shift all
  dates, message all missing students).
- Problems that need the teacher come to them ("Needs attention"), each
  with its fix right there (waive late penalty, extra attempt, excuse).
- Targets to keep re-checking:
  - make and assign an assessment: **under 3 minutes**;
  - a student finds what's due tomorrow: **under 10 seconds**;
  - fix one student's late work: **2 clicks** from where it's flagged.

## 7. Empty, loading and error states are designed, not left over

- Every list and page has an empty state with one clear first step ("Add
  your first unit").
- Loading shows the page's shape (skeleton), not a blank screen or spinner
  alone.
- Every feature's design doc lists its empty, loading and error states.

## 8. Works for everyone, on any screen

- **Keyboard first:** everything works without a mouse. Drag and drop always
  has a keyboard alternative (arrow keys or move up/down). Big grids (like
  the periodic table) use arrow keys, not one Tab stop per cell.
- Real buttons, links, inputs and labels (no clickable divs). Icon-only
  buttons have labels. Text contrast at least 4.5:1. Never use color alone
  to show meaning.
- Works at **phone width** and on a **school Chromebook**: menus stack,
  toolbars wrap, wide tables scroll inside a box. One website, no separate
  app that can fall behind.
- Accessibility is checked **before** shipping, not added later.

## 9. Fast and reliable where it matters

- The student test screen is the most important screen to keep fast: the
  next question appears instantly, and a dropped connection never loses an
  answer.
- Test on a slow school Chromebook, not only on a fast computer.
- Anything a student submits must visibly reach the teacher (the live view
  and Results show real submitted state).

## 10. Next year is part of the design

- "Copy to next school year" is a core feature with a preview: what comes
  over, which dates need resetting, what won't copy.
- New features say in their design doc what happens to them when a class is
  copied.

## 11. One look, easy to see

The look since Dec 2026 ("look 38"). Colors and shared shapes live in
`app/look.css`; use the pieces below, never one-off colors.

- **Navy is the frame:** the slim menu at the left (on phones, the bar at the
  top). On the page, navy marks only names and titles, the main button, an open
  unit's bar, and a table's key rows. The rest is white and gray. No light or
  medium blues.
- **The top of every page** (`PageTop`) is white with a gray line under it:
  the page's name, its main button and its tabs.
- **Tabs** always have an outline. Closed ones are gray; the open one is white
  with a green line on top, and joins the page. A page whose parts are steps
  to finish (the editors, the Canvas import) uses `StepFace`, with a circle
  that says how far each step is. Every other page uses plain `PageTabs`.
- **Units:** an open unit has a navy bar and navy edge; a closed one is white.
  Its weeks run edge to edge: a darker gray heading with a green line, then
  plain rows. No boxes inside the unit.
- **Tables** use `site-table`: rows go white, gray, white. A row that names or
  totals others is a `key-row` (navy, white words); with none, the column
  headings are navy. A row that opens under another is a `row-more`. A table
  with nothing around it goes in a `table-box`.
- **Green is for lines and switches,** never behind words or as small text:
  the open tab, the current menu item, under table headings, week headings
  and pop-up titles, and a switch that's on.
- **Panels** are white with a thin gray line and a gray title bar (`Card`,
  or `panel` and `bar`) with navy words. No shadows, except on what floats:
  menus and pop-ups. That pale line is only for panels: a button or box
  needs the darker one (`border-box`).
- **The menu** on computers is 80 px wide, an icon above each word. My
  Classes opens the classes beside it, and the person's name opens Your
  profile and Sign out: on a press, never on hover, over the page. On phones
  the classes are listed in the menu itself.
- **Sizes:** normal text 14 px, never under 13; page names 20; panel titles 15;
  an open unit's name 18. Space between panels, and inside their edges, is 16.
  With a mouse, tabs are 38 px high, buttons and boxes 34, small buttons, filters
  and icon buttons 30. On a touch screen all of them are 44, and text in boxes is
  16 (or iPhones zoom in). Practice and assessments keep their bigger text and
  answers. New pages use the shared pieces and never set their own sizes.
- **Pages you edit** keep the name and the tabs in view together while they
  scroll; on a small screen, only the tabs. Nothing slides under the top.
- **Contrast:** words at least 4.5 to 1, borders and icons that carry meaning
  at least 3 to 1. Color is never the only sign: add a word or an icon.
- **Focus** shows a gold ring with a dark edge, everywhere. In a row that scrolls or
  clips (tabs, List / Week by week), the ring goes inside the button.
- **Pop-ups** use `PopUp`; "Are you sure?" uses `askConfirm`, never the
  browser's own box. The button says what it does ("Delete unit").
- **Messages** use `Message`: an icon, a heading and what to do next.
- **Practice and assessments** have no menu at the side: one navy bar, one
  panel, big answers.
- **A phone held sideways** gets one slim bar, and the page's list behind a
  button. Nothing locks the way a phone is held.
- **Printing** is black on white. The 3D labs keep their own scene colors.
- **A bar that stays put gets the shared soft shadow** while the page is under it, and only then:
  put `<OverPage />` (`app/ui/over-page.tsx`) last inside the bar. Don't draw another.
- **A switch has a soft line between two choices that aren't picked.** The shared `.segments` does it.

---

## Checklist before shipping a feature

- [ ] Main task click count written down, and as low as it can be
- [ ] One page per item; one primary button in the usual place
- [ ] Every setting has a default; changed settings are marked
- [ ] Plain words everywhere (no jargon, no "master")
- [ ] Saved state, receipts and errors are visible
- [ ] Empty, loading and error states designed
- [ ] Works with keyboard only and with a screen reader
- [ ] Works at phone width, with the phone sideways, and on a Chromebook
- [ ] Uses the shared look (§11): no one-off colors, no browser confirm boxes
- [ ] Tested with at least one real student or teacher, without helping
- [ ] Says what happens when the class is copied to next year

## How we keep checking

- **Watch real users:** sit with 2–3 students using a new feature, without
  helping, before calling it done.
- **Time the core tasks** above after big changes.
- **Help** on every page: what's broken, what's confusing, and ideas, answered
  under Admin › Problems and ideas (`docs/help-design.md`).
