# A box ticked just as the page's code arrives counts (part of `claude/shared-browser-start-2`)

On main c038dda5. No database change. Live since Dec 30, 2026 (`07e1f1ff`).

On a slow page a box can be ticked, typed in or chosen from before the page's
code is there. `app/ui/early-typing.tsx` remembers that, and gives it again
once React has the box. There was a gap: React puts its marks on a box a moment
before it listens to it (about 10 ms, more on a slow computer). A change just
then was taken as heard, so nobody saved it. The box stayed ticked, or went back.
`50-star-extra-credit` failed once this way, on "Show it to students".

## What changed

The first change to each box is watched: did React call the box's own onChange?
If not, it's given again at once, and every 50 ms until React hears it. After
the first change that's heard, that box isn't watched any more.

While that one change goes by, whatever props React has for the box, or puts
there meanwhile, get an onChange that says it was called. "Meanwhile" matters: the change
itself can make React take the box over. The first version of this fix missed
that. React put its own props back, its onChange ran unseen, and the change was
given again: a lab's Unit menu saved twice in 10 of 16 tries (a separate retest
found it; the script before this branch did it 1 time in 40). It showed on
boxes that wait for the server before they show the new choice.

Like the marks already used here, this is React's own business: if a new React
renames them, boxes work as they did without it, and `85-early-typing` fails.

Also: of several choices made early, the last one made is now given last.

## What was checked for the gap

Every kind of box on Settings, Class overview, Grades, Units, Students and
Materials, changed in that very moment:

- **Ticks:** lost before (Class overview, Grades, star extra credit). Fixed.
- **Search on Students:** the words were lost. Fixed. Find and the other typed
  boxes already counted.
- **Menus:** already counted, and still do.
- **Switches and choices on Settings** are locked until the page is ready, so
  they never had the gap. No other page tried shows a choice that early. A
  choice goes the same way as a tick, but wasn't tried in that moment.
- **Buttons** aren't covered: a click that early does nothing, and nothing on
  the page looks changed.

## Words typed on a handout early

An older gap. A handout's boxes aren't React's own: the page
listens around them (`app/ui/write-on-handout.tsx`), so words typed before its
code arrived stayed in the box, weren't saved, and leaving didn't ask. Now the
script marks a box that was typed in, and as the page starts, the
handout saves what marked boxes say. Until that's saved, leaving asks.

The mark is the words themselves. React puts a long answer's saved words back
in the box as it takes it over, so a saved answer changed early went back to
the old one, and that was saved. The handout puts the new words back first.

## Two students, one browser

A handout's save went to whoever was signed in. With two tabs, one student's
words could be saved as the next one's, over their own: typed before the page's
code arrived, typed after the other one signed in, or waiting to be sent while
nobody was.

- The page now says whose it is with every save (`saveMyWriting`). The server
  compares that with who is really signed in, and saves only for them. If it's
  someone else, nothing is saved, it stops trying, and the page says so, with
  **Try again** (once they've signed in again in another tab) and **Open my own
  handout**.
- The long answer box has `autocomplete="off"`, itself and on a form around
  it: Back can't show the last student's answer in it. Safari heeds only the form.

**The same gap elsewhere.** Quizzes, practice, labs, lessons,
answer photos and the pages of a hand-in name their own attempt, page or
folder, and the database refuses another student's. Videos don't: a video's
place and its answers were saved for whoever was signed in: `shared-browser.md`.
Starting a quiz, practice, a lab or a lesson had the gap too: `shared-browser-start.md`.

Leaving in the moments before the code has arrived still doesn't ask: nothing is
there yet to ask.

## Hand test

Two students, with made-up accounts:

1. As one student, open a handout and type on a line. It saves.
2. In a second tab, sign out and sign in as another student.
3. Type more in the first tab. A yellow box says someone else is signed in now
   and it isn't being saved.
4. Open the same handout in the second tab: only that student's own words.
5. In the first tab, press Open my own handout: the second student's page.

The early changes can't be hit by hand on purpose. Tick, type and choose on Grades, Students
and Settings as usual: each does its thing once.

## Checked (Dec 30)

- **Saved once:** `85-early-typing` has a new test: a lab's Unit menu, chosen
  before the page's code is there, six times, counting the saves. It fails with
  the first version's script. Apart from it, 80 tries (code 80, 200 and
  1,500 ms late, some on a slowed computer): 80 saved once, in Chromium (50)
  and WebKit (30). With the first version's script, 8 of 10 saved twice in Chromium and 1 of 10 in WebKit.
- **19 kinds of box** on a page made for it, changed once or several times, at 8
  moments from before the code to 600 ms after: every change heard exactly once,
  in both engines. That has two file boxes, and a menu and a tick that wait for the
  server.
- **The moment the code arrives:** a test in `85-early-typing` acts just then.
  Without the fix its tick and words fail, and its menu passes. With the fix
  all pass in both engines.
- **Handout:** `97-made-notes` 6c types in both kinds of box before the code is there:
  leaving asks, and the words are still there after a reload. It fails without
  the script's mark on the box.
- **Two students:** 6d (two tabs, early words and later ones, then signed in again), 6e (signed
  out with words waiting) and 6f (Back). 6f fails without `autocomplete`.
- **Nearby:** on the last version: in Chromium the quizzes (15 to 18, 21), notes, made notes and
  `85-early-typing` on a fresh test database, 98 of 98; in WebKit `85-early-typing` and made
  notes, 34 of 34; unit tests 1,561 (1 safe-fetch test can't finish in the cloud container).
  On earlier versions of this branch, in Chromium: gradebook typing, files, materials and star extra credit.
- **School calendar's menu:** tried by a separate retest, with the Unit menu: one save each in 360
  of 360 tries.
- Not run: the full suite, and the Mac-only tests.
