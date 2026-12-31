// Materials: everything in a class, in one list (docs/materials-design.md).
// What a row says, and the page's kinds, filters and orders. Pure: safe in
// client components, and unit-tested in lib/test/materials.test.ts.

import { SUBMIT_CHOICES, SUBMIT_WORDS, type SubmitBy, type SubmitChoice } from "@/lib/submit-by";
import type { ItemVisibility, UnitVisibility } from "@/lib/visibility";

export type MaterialKind =
  | "test" | "practice" | "handin" | "lesson" | "lab" | "video" | "resource" | "notes" | "link" | "file" | "heading" | "text"
  | "skill" | "question" | "rubric" | "news";

/** What each is called, one of them. */
export const KIND_NAMES: Record<MaterialKind, string> = {
  test: "Assessment",
  practice: "Practice",
  handin: "Hand-in",
  lesson: "Lesson",
  lab: "Lab",
  video: "Video",
  resource: "Resource",
  notes: "Notes",
  link: "Link",
  file: "File",
  heading: "Heading",
  text: "Text",
  skill: "Skill",
  question: "Question",
  rubric: "Rubric",
  news: "Class news",
};

/** The page's kind buttons, in order. The ids are in addresses (?kind=). */
export const KIND_GROUPS = [
  { id: "tests", label: "Assessments", kinds: ["test"] },
  { id: "practice", label: "Practice", kinds: ["practice"] },
  { id: "handins", label: "Hand-ins", kinds: ["handin"] },
  { id: "lessons", label: "Lessons", kinds: ["lesson"] },
  { id: "labs", label: "Labs", kinds: ["lab"] },
  { id: "videos", label: "Videos", kinds: ["video"] },
  { id: "notes", label: "Notes", kinds: ["notes"] },
  { id: "resources", label: "Resources", kinds: ["resource"] },
  { id: "links", label: "Links and files", kinds: ["link", "file"] },
  { id: "text", label: "Headings and text", kinds: ["heading", "text"] },
  { id: "skills", label: "Skills", kinds: ["skill"] },
  { id: "rubrics", label: "Rubrics", kinds: ["rubric"] },
  { id: "news", label: "Class news", kinds: ["news"] },
  { id: "questions", label: "Questions", kinds: ["question"] },
] as const satisfies { id: string; label: string; kinds: MaterialKind[] }[];
export type KindGroup = (typeof KIND_GROUPS)[number]["id"];

/** unfinished: can't be shown yet, or a teacher marked it. used: skills, questions and rubrics, which students never open by themselves. */
export type MaterialState = "unfinished" | "hidden" | "scheduled" | "shown" | "used" | "archived";

export type Material = {
  /** Its activity's, skill's, question's, rubric's or post's id. */
  id: string;
  /** Its own row's id, for archiving (a practice's review). */
  refId: string;
  kind: MaterialKind;
  title: string;
  /** Null: it has no page of its own (a heading or text). */
  href: string | null;
  /** Opens another website, in a new tab. */
  outside: boolean;
  /** Its unit; null: none. */
  unitId: string | null;
  /** False: rubrics and class news, which never go in a unit. */
  takesUnit: boolean;
  state: MaterialState;
  /** "Yes", "Hidden", "Only P2", "From" (then `from`), "Not finished", "In 2 practices"… */
  words: string;
  /** When students start seeing it. */
  from: string | null;
  /** "No questions yet", "Assigned, but Unit 5 is hidden". */
  note: string | null;
  /** A teacher marked it as not finished. */
  marked: boolean;
  due: { at: string; varies: boolean; past: boolean; closes: boolean } | null;
  /** How students submit it; left out for what nobody submits. */
  submitBy?: SubmitBy | null;
  changedAt: string;
  /** Words inside it that are already here (a link's address, a text's words). */
  inside: string | null;
  /** A text's words with their formatting, to change them on the page. */
  html?: string;
  /** Notes made in STEMwise. */
  made?: true;
  /** What showing it to students takes; null for skills, questions, rubrics and news. */
  showing: { shownTo: string[]; visibility: ItemVisibility; immediate: boolean; flagged: boolean; blocked: { text: string; href: string; fix: string }[]; canvasDue: string | null } | null;
  canArchive: boolean;
};

/** Words without their formatting, for searching and showing a piece. */
export const plainText = (html: string) =>
  html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** A question's words as a row's name: one line, not too long. */
export const questionText = (prompt: string) => {
  const line = prompt.replace(/\s+/g, " ").trim();
  return line.length > 160 ? `${line.slice(0, 157).trimEnd()}…` : line;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Unit 5: Chemical Reactions" → "Unit 5". */
export const shortUnit = (title: string) => /^(unit|chapter|module|topic)\s+\S+?(?=\s*[:.–-]\s)/i.exec(title)?.[0] ?? title;

/** What students see of an item, given its own setting and its unit's. */
export function seenWords(a: {
  archived: boolean;
  notFinished: boolean;
  /** Why it can't be shown yet, in a few words; null if it can be. */
  missing: string | null;
  visibility: ItemVisibility;
  /** Given to periods, not shown by a switch. */
  assigned: boolean;
  unit: { title: string; visibility: UnitVisibility; showsAt: string | null } | null;
}): Pick<Material, "state" | "words" | "from" | "note" | "marked"> {
  const says = (state: MaterialState, words: string, note: string | null = null, from: string | null = null, marked = false) => ({ state, words, from, note, marked });
  if (a.archived) return says("archived", "Archived");
  const v = a.visibility;
  if (v.hidden) {
    if (a.missing) return says("unfinished", "Not finished", a.missing);
    if (a.notFinished) return says("unfinished", "Not finished", "You marked it", null, true);
    return says("hidden", "Hidden");
  }
  // A thing in a hidden unit is never shown, whatever its own setting says (private.unit_shown).
  if (a.unit?.visibility === "hidden") return says("hidden", "Hidden", `${a.assigned ? "Assigned" : "Shown"}, but ${shortUnit(a.unit.title)} is hidden`);
  const only = v.only ? `Only ${v.only}` : null;
  const later = [v.showsAt, a.unit?.visibility === "scheduled" ? a.unit.showsAt : null].filter((x): x is string => x !== null);
  if (later.length > 0) return says("scheduled", "From", only, later.reduce((x, y) => (Date.parse(x) > Date.parse(y) ? x : y)));
  return says("shown", only ?? "Yes");
}

/** A skill: not finished until practice can use it; then where it's used. */
export function skillWords(k: { archived: boolean; active: number; needed: number; practices: number; held: number }): Pick<Material, "state" | "words" | "from" | "note" | "marked"> {
  const base = { from: null, note: null, marked: false };
  if (k.archived) return { ...base, state: "archived", words: "Archived" };
  // A skill whose questions are all saved for an assessment is done.
  if (k.needed > 0 && k.held === 0) return { ...base, state: "unfinished", words: "Not finished", note: k.active === 0 ? "No questions yet" : `${k.active} of the ${k.active + k.needed} questions it needs` };
  return { ...base, state: "used", words: k.practices > 0 ? `In ${plural(k.practices, "practice")}` : "Not in any practice" };
}

// Filters and orders -----------------------------------------------------------

export const SORTS = [
  { id: "changed", label: "Last changed" },
  { id: "name", label: "Name" },
  { id: "kind", label: "Kind" },
  { id: "unit", label: "Unit" },
  { id: "due", label: "Due date" },
  { id: "seen", label: "Students see it" },
  { id: "submitted", label: "Submitted" },
] as const;
export type Sort = (typeof SORTS)[number]["id"];

export const SHOWS = [
  { id: "all", label: "Everything" },
  { id: "unfinished", label: "Not finished" },
  { id: "hidden", label: "Hidden" },
  { id: "scheduled", label: "Scheduled" },
  { id: "shown", label: "Showing to students" },
  { id: "archived", label: "Archived" },
] as const;
export type Show = (typeof SHOWS)[number]["id"];

/** `unit`: "any", "in" (some unit), "none", or a unit's id. */
/** The "Submitted" filter: a quiz that's both counts as each. */
export const SUBMITS = [{ id: "any", label: "Any way" }, ...SUBMIT_CHOICES.map((id) => ({ id, label: SUBMIT_WORDS[id] }))] as const;
export type Submits = "any" | SubmitChoice;
const isSubmitted = (m: Material, how: Submits) => how === "any" || m.submitBy === how || (m.submitBy === "both" && (how === "online" || how === "paper"));

export type MaterialView = { submit: Submits; sort: Sort; down: boolean; show: Show; unit: string; kind: "all" | KindGroup; q: string };
export const FIRST_VIEW: MaterialView = { sort: "changed", down: true, show: "all", unit: "any", submit: "any", kind: "all", q: "" };

/** Newest first for "Last changed"; A to Z, soonest and so on for the rest. */
export const startsDown = (sort: Sort) => sort === "changed";

const pick = <T extends string>(value: string | null, from: readonly { id: T }[], otherwise: T): T => from.find((x) => x.id === value)?.id ?? otherwise;

/** From the address. Anything it doesn't know is ignored. */
export function readView(get: (name: string) => string | null, unitIds: string[]): MaterialView {
  const sort = pick(get("sort"), SORTS, "changed");
  const unit = get("unit");
  return {
    sort,
    down: get("order") === "down" ? true : get("order") === "up" ? false : startsDown(sort),
    show: pick(get("show"), SHOWS, "all"),
    unit: unit === "in" || unit === "none" || (unit !== null && unitIds.includes(unit)) ? unit : "any",
    submit: pick<Submits>(get("submitted"), SUBMITS, "any"),
    kind: get("kind") === null ? "all" : pick<"all" | KindGroup>(get("kind"), KIND_GROUPS, "all"),
    q: (get("q") ?? "").trim().slice(0, 100),
  };
}

/** The view as an address's query, only what isn't as it starts. */
export function writeView(v: MaterialView): string {
  const p = new URLSearchParams();
  if (v.q) p.set("q", v.q);
  if (v.kind !== "all") p.set("kind", v.kind);
  if (v.show !== "all") p.set("show", v.show);
  if (v.unit !== "any") p.set("unit", v.unit);
  if (v.submit !== "any") p.set("submitted", v.submit);
  if (v.sort !== "changed") p.set("sort", v.sort);
  if (v.down !== startsDown(v.sort)) p.set("order", v.down ? "down" : "up");
  return p.toString();
}

const inUnit = (m: Material, unit: string) =>
  unit === "any" || (m.takesUnit && (unit === "in" ? m.unitId !== null : unit === "none" ? m.unitId === null : m.unitId === unit));

/** The rows a view shows. Archived ones only when they're asked for, or found by searching. */
export function filterMaterials(rows: Material[], v: MaterialView, found: (m: Material) => boolean): Material[] {
  const kinds: readonly MaterialKind[] | null = v.kind === "all" ? null : KIND_GROUPS.find((g) => g.id === v.kind)!.kinds;
  return rows.filter(
    (m) => (v.show === "all" ? m.state !== "archived" || v.q !== "" : m.state === v.show) && inUnit(m, v.unit) && isSubmitted(m, v.submit) && (!kinds || kinds.includes(m.kind)) && (v.q === "" || found(m)),
  );
}

const STATE_ORDER: Record<MaterialState, number> = { unfinished: 0, hidden: 1, scheduled: 2, shown: 3, used: 4, archived: 5 };
const SUBMIT_ORDER: Record<SubmitBy, number> = { online: 0, both: 1, either: 2, paper: 3, class: 4 };
const byTitle = (a: Material, b: Material) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });

export type MaterialGroup = { id: string; title: string | null; rows: Material[] };

/** The rows in order, under headings when they're sorted by kind or unit. */
export function groupMaterials(rows: Material[], v: Pick<MaterialView, "sort" | "down">, units: { id: string; title: string }[]): MaterialGroup[] {
  const newest = (a: Material, b: Material) => Date.parse(b.changedAt) - Date.parse(a.changedAt) || byTitle(a, b);
  const way = v.down ? -1 : 1;
  const order: Record<Sort, (a: Material, b: Material) => number> = {
    changed: (a, b) => -way * newest(a, b) || byTitle(a, b),
    name: (a, b) => way * byTitle(a, b),
    kind: newest,
    unit: newest,
    // What has no date is last, both ways.
    due: (a, b) => Number(!a.due) - Number(!b.due) || (a.due && b.due ? way * (Date.parse(a.due.at) - Date.parse(b.due.at)) : 0) || newest(a, b),
    seen: (a, b) => way * (STATE_ORDER[a.state] - STATE_ORDER[b.state]) || newest(a, b),
    // What nobody submits is last, both ways.
    submitted: (a, b) => Number(!a.submitBy) - Number(!b.submitBy) || (a.submitBy && b.submitBy ? way * (SUBMIT_ORDER[a.submitBy] - SUBMIT_ORDER[b.submitBy]) : 0) || newest(a, b),
  };
  const sorted = [...rows].sort(order[v.sort]);
  const groups: MaterialGroup[] =
    v.sort === "kind"
      ? KIND_GROUPS.map((g) => ({ id: g.id, title: g.label, rows: sorted.filter((m) => (g.kinds as readonly MaterialKind[]).includes(m.kind)) }))
      : v.sort === "unit"
        ? [
            ...units.map((u) => ({ id: u.id, title: u.title, rows: sorted.filter((m) => m.takesUnit && m.unitId === u.id) })),
            { id: "none", title: "No unit", rows: sorted.filter((m) => m.takesUnit && m.unitId === null) },
            { id: "apart", title: "Rubrics and class news", rows: sorted.filter((m) => !m.takesUnit) },
          ]
        : [{ id: "all", title: null, rows: sorted }];
  return groups.filter((g) => g.rows.length > 0);
}

/** "3 things not finished not in a unit": what the list holds, in words. */
export function viewWords(count: number, v: MaterialView, units: { id: string; title: string }[]): string {
  const state = { all: "", unfinished: " not finished", hidden: " hidden from students", scheduled: " scheduled", shown: " showing to students", archived: " archived" }[v.show];
  const unit = v.unit === "any" ? "" : v.unit === "in" ? " in a unit" : v.unit === "none" ? " not in a unit" : ` in ${units.find((u) => u.id === v.unit)?.title ?? "that unit"}`;
  const how = v.submit === "any" ? "" : v.submit === "class" ? " done in class" : ` submitted ${SUBMIT_WORDS[v.submit].toLowerCase()}`;
  const things = plural(count, "thing");
  if (!state && !unit && !how && !v.q) return v.kind === "all" ? `${things} in this class. Questions show when you search or choose “Questions”.` : things;
  return `${things}${state}${unit}${how}${v.q ? ` with “${v.q}”` : ""}`;
}
