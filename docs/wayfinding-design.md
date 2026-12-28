# Finding your way (Nic, Dec 27, 2026)

The app got large, and after a few links it was hard to tell where you were or how to get
back. Nic chose four of six drawn options, to be built together. They apply to teachers,
helpers, students and observers alike.

## 1. A class's tabs never leave

- Every page in a class has one slim gray strip at the top: the class's name, then its tabs.
  The open tab is the one the page belongs under. A page about one student is under Students;
  work in no unit is under Materials (its page says so with `UnderTab`); other work is under Units.
- The class's name goes to its first page. The strip says which class, so the page's own
  heading says which page: "Grades", not the class's name again.
- Without room for tabs (under 1024px) the strip is the name and one button that opens the list.
- Not on pages that fill the screen: grading, a quiz or practice under way, and previews. The
  grading bar names the class instead.
- `app/ui/class-strip.tsx`, and `class-strip-for.tsx` for a page outside `/classes/[id]`
  (a file, a report, a student's work). Which tab: `tabUnder` in `lib/way.ts`.

## 2. One way back that remembers

- One link, above the page's name: "← Needs attention". It goes to the page they came from,
  with its filters, and as far down it as they were.
- Someone who came straight in (a bookmark, an email) gets the page this one belongs under.
- From another class it names both: "← Grades, Biology".
- The menu and the class's tabs start over: there's nothing to go back to.
- Next student, another period, and going on after a save or a delete take the page's place, so
  the way back still leads to the list. Mark such links `data-way="same"`.
- The browser's Back and Forward work as they always did, and the link agrees with them.
- No breadcrumbs and no other "← X" links. A new page inside something uses `WayBack` with
  `href` and `label` for the page it belongs under.

## 3. Every page says its own name

- The heading, the browser tab and the open menu item agree: "Lena Ortiz · Chemistry · STEMwise".
- The browser tab takes its name from the page's `h1`, so a page needs one that is its own. The
  live view keeps its own title, with a count in it (`data-own-title`).
- A page the menu doesn't list lights the item it belongs under (`menuUnder`): Needs attention is
  under Home, a student's quiz under Classes.

## 4. Recent

- In the menu, on a phone too: the last eight pages opened, newest first, without the one on
  screen. What each is and which class it's in are under its name.
- Not listed: what the menu already has, a class's first page, forms for something new, and a quiz,
  practice or lab under way.
- **Where it's kept:** in this browser only, never on the server. It holds page names, so for a
  teacher it can hold students' names. Signing out clears it, and so does someone else signing in.
  A tab left open while someone else signs in
  from another tab keeps nothing of theirs, and loads whole as theirs on its next page.
  In student view it isn't kept. The way back is kept for one browser tab and cleared the same way.

## 5. For new pages

1. Give it an `h1` that's its own name.
2. In a class, the strip comes with the layout; if `tabUnder` puts it under the wrong tab, change it there.
3. Put `WayBack` above the `h1`.
4. If it isn't under a menu item's address, add it to `menuUnder`; if Recent should say what it is, to `KINDS`.
