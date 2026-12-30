// Finding your way (docs/wayfinding-design.md): the pages someone came through,
// which of a class's tabs a page belongs under, and what Recent lists. Nothing
// here touches the browser, so it's tested on its own (lib/test/way.test.ts).

/** A page on the way here. */
export type Stop = {
  /** With its filters. */
  href: string;
  /** What the page called itself; empty until it has said. */
  name: string;
  classId: string | null;
  className: string | null;
  /** How far down it was scrolled when it was left. */
  y: number;
};

/**
 * How someone got to a page. "fresh": from the menu or a class's tabs, which
 * start over. "link": any other link. "same": a page beside this one (the next
 * student, another period), or the app going on by itself after a save or a
 * delete: it takes this page's place. "back": the browser's Back or Forward.
 */
export type How = "fresh" | "link" | "same" | "back";

const LONGEST = 12;

export const pathOf = (href: string) => href.split(/[?#]/)[0];

const newStop = (href: string): Stop => ({ href, name: "", classId: null, className: null, y: 0 });

/** The way after arriving at `href`. `before`: the way when that page was last open, for the browser's own Back. */
export function arrive(way: Stop[], href: string, how: How, before?: Stop[]): Stop[] {
  const path = pathOf(href);
  const here = way.at(-1);
  if (here && pathOf(here.href) === path) return [...way.slice(0, -1), { ...here, href }];
  if (how === "back") return before && before.length > 0 ? [...before.slice(0, -1), { ...before.at(-1)!, href }] : [newStop(href)];
  if (!here || how === "fresh") return [newStop(href)];
  // Going to a page already on the way is going back to it: from a link, only the last one.
  const earliest = how === "same" ? 0 : way.length - 2;
  for (let i = way.length - 2; i >= Math.max(0, earliest); i--) {
    if (pathOf(way[i].href) === path) return [...way.slice(0, i), { ...way[i], href }];
  }
  const kept = how === "same" ? way.slice(0, -1) : way;
  return [...kept, newStop(href)].slice(-LONGEST);
}

/** "Needs attention"; "Grades, Biology" from a page that isn't in Biology. */
export function stopName(stop: Stop, here: Pick<Stop, "classId">): string {
  return stop.className && stop.classId !== here.classId ? `${stop.name}, ${stop.className}` : stop.name;
}

/** The browser tab: "Lena Ortiz · Chemistry · STEMwise". */
export const tabTitle = (name: string, className: string | null) => [name, className, "STEMwise"].filter(Boolean).join(" · ");

/** Home greets people by name; everywhere else calls it Home. */
export const nameOf = (path: string, heading: string) => (path === "/" ? "Home" : heading.replace(/\s+/g, " ").trim());

// A class's tabs ------------------------------------------------------------------

/** Which tab a page inside a class belongs under. Work is under Units unless its page says it's in no unit. */
export function tabUnder(path: string): string {
  const [, , , part, , inside, , more] = path.split("/");
  if (/^\/(classes|family\/[^/]+\/classes)\/[^/]+$/.test(path)) return "first";
  if (path.startsWith("/family/")) return /\/(grades|syllabus)$/.exec(path)?.[1] ?? "first";
  // A student's own work, outside the class's address.
  if (!path.startsWith("/classes/")) return "work";
  if (["overview", "units", "materials", "students", "grades", "syllabus", "settings", "work"].includes(part)) return part;
  if (part === "periods" || part === "teams") return "students";
  if (part === "skills" && path.split("/").length === 4) return "skills";
  // One student's answers.
  if (part === "practice" && inside === "periods" && more === "students") return "students";
  return "units";
}

/** Pages that fill the screen, with their own bar: grading, and seeing work as a student gets it. */
export const isFullScreen = (path: string) => /^\/classes\/.*\/preview$/.test(path) || /^\/classes\/[^/]+\/(hand-ins\/[^/]+\/grade|preview)$/.test(path);

// The menu ------------------------------------------------------------------------

/** Which of the menu's items a page belongs under, when its address doesn't start with the item's. */
export function menuUnder(path: string, teacher: boolean): string | null {
  if (/^\/(needs-attention|needs-grading|coming-up|still-open|my-work|class-news|grades-over-time|attendance|conduct)(\/|$)/.test(path)) return "/";
  if (/^\/labs\/[^/]+\/attempts\//.test(path)) return "/classes";
  if (/^\/labs(\/|$)/.test(path)) return teacher ? "/library" : "/classes";
  if (/^\/(assignments|attempts|tests|hand-ins|videos|resources|files|notes)(\/|$)/.test(path)) return "/classes";
  return null;
}

// Recent --------------------------------------------------------------------------

export type Recent = { href: string; name: string; kind: string | null; className: string | null };

/** One more than shows: the page on screen is left out. */
const RECENTS = 9;

const KINDS: [RegExp, string][] = [
  [/^\/classes\/[^/]+\/students\/[^/]+$/, "Student"],
  [/^\/classes\/[^/]+\/practice\/[^/]+\/periods\/[^/]+\/students\//, "Student’s answers"],
  [/^\/classes\/[^/]+\/tests\/[^/]+\/attempts\//, "Student’s answers"],
  [/^\/(labs|assignments)\/[^/]+\/attempts\//, "Report"],
  [/^\/classes\/[^/]+\/practice\/[^/]+\/periods\//, "Results"],
  [/^\/classes\/[^/]+\/tests\/[^/]+\/periods\//, "Results"],
  [/^\/classes\/[^/]+\/tests\/[^/]+\/live$/, "Live view"],
  [/^\/classes\/[^/]+\/hand-ins\/[^/]+\/grade$/, "Grading"],
  [/^\/(classes\/[^/]+\/practice|assignments)\/[^/]+$/, "Practice"],
  [/^\/(classes\/[^/]+\/)?tests\/[^/]+$/, "Assessment"],
  [/^\/(classes\/[^/]+\/)?hand-ins\/[^/]+$/, "Hand-in"],
  [/^\/(classes\/[^/]+\/)?videos\/[^/]+$/, "Video"],
  [/^\/labs\/lesson-[^/]+$/, "Lesson"],
  [/^\/labs\/[^/]+$/, "Lab"],
  [/^\/(classes\/[^/]+\/)?resources\/[^/]+$/, "Resource"],
  [/^\/(classes\/[^/]+\/)?notes\/[^/]+$/, "Notes"],
  [/^\/files\/[^/]+$/, "File"],
  [/^\/classes\/[^/]+\/skills\/[^/]+$/, "Skill"],
  [/^\/classes\/[^/]+\/rubrics\/[^/]+$/, "Rubric"],
  [/^\/library\/[^/]+$/, "Library"],
  [/^\/admin\/people\/[^/]+$/, "Person"],
];

/** What a page is, in a word: "Student". Null for a class's own pages, which their name says. */
export const kindOf = (path: string) => KINDS.find(([at]) => at.test(path))?.[1] ?? null;

/** Pages Recent leaves out: what the menu already has, forms for something new, and anything being done or tried right now. */
export function worthListing(path: string): boolean {
  if (/^\/(classes|family)\/[^/]+$/.test(path) || /^\/family\/classes$/.test(path)) return false;
  if (/\/(new|edit|copy|import|preview|practice|lab|dates|next|invite)$/.test(path)) return false;
  if (/^\/attempts\//.test(path)) return false;
  return kindOf(path) !== null || /^\/(classes\/[^/]+|family\/[^/]+\/classes)\/[^/]+/.test(path);
}

/** The list with this page first, once. */
export const withRecent = (list: Recent[], page: Recent): Recent[] => [page, ...list.filter((r) => pathOf(r.href) !== pathOf(page.href))].slice(0, RECENTS);

/** The list without pages that are gone, or anything under them (a test's results). */
export const withoutPages = (list: Recent[], gone: string[]): Recent[] =>
  list.filter((r) => !gone.map(pathOf).some((path) => pathOf(r.href) === path || r.href.startsWith(`${path}/`)));

/** "Student, Chemistry" under the page's name. */
export const recentLine = (r: Recent) => [r.kind, r.className].filter(Boolean).join(", ");
