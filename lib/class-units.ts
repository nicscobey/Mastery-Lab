// Labels and rules for a class's Units tab, Overview and skill page
// (docs/navigation-redesign-tech.md, phase 2). Pure functions: safe to import
// from client components, and unit-tested in lib/test/class-units.test.ts.

import { MIN_ACTIVE_QUESTIONS } from "./pool-rules";

/** Where a unit stands relative to the one marked Current. */
export type UnitState = "done" | "current" | "upcoming" | "open";

/**
 * Units before the current one are done, after it upcoming. With no unit
 * marked Current, every unit is "open" (shown expanded, none labeled done).
 */
export function unitStates(unitIdsInOrder: string[], currentUnitId: string | null): Map<string, UnitState> {
  const at = currentUnitId ? unitIdsInOrder.indexOf(currentUnitId) : -1;
  return new Map(
    unitIdsInOrder.map((id, i): [string, UnitState] => [
      id,
      at < 0 ? "open" : i < at ? "done" : i === at ? "current" : "upcoming",
    ]),
  );
}

/** Only the current unit starts expanded; with no current unit, all do, unless the class is big (startOpen). */
export const startsExpanded = (state: UnitState) => state === "current" || state === "open";

/** More rows than this are slow to draw at once on a slow computer (an imported class has hundreds). */
const MANY_ROWS = 60;

/**
 * What starts open when the page opens, besides the current unit. With no
 * current unit: every unit, or in a big class only the first with something in
 * it. No unit starts open too, unless it holds a lot and there are units.
 */
export function startOpen(sections: Section[]): { all: boolean; first: string | null; noUnit: boolean } {
  const rows = (s: Section | undefined) => (s ? s.activities.length + s.skills.length : 0);
  const units = sections.filter((s) => s.id !== null);
  return {
    all: units.reduce((n, s) => n + rows(s), 0) <= MANY_ROWS,
    first: (units.find((s) => rows(s) > 0) ?? units[0])?.id ?? null,
    noUnit: units.length === 0 || rows(sections.find((s) => s.id === null)) <= MANY_ROWS,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Done · 2 practice · 1 lab · 1 test · 1 video · 6 skills", "2 practice · 1 skill · not started", "Empty". */
export function unitSummary(
  counts: { practice: number; labs?: number; lessons?: number; tests?: number; videos?: number; handIns?: number; resources?: number; skills: number },
  state: UnitState,
): string {
  const parts = [
    counts.practice > 0 && `${counts.practice} practice`,
    (counts.labs ?? 0) > 0 && plural(counts.labs ?? 0, "lab"),
    (counts.lessons ?? 0) > 0 && plural(counts.lessons ?? 0, "lesson"),
    (counts.tests ?? 0) > 0 && plural(counts.tests ?? 0, "test"),
    (counts.videos ?? 0) > 0 && plural(counts.videos ?? 0, "video"),
    (counts.handIns ?? 0) > 0 && plural(counts.handIns ?? 0, "hand-in"),
    (counts.resources ?? 0) > 0 && plural(counts.resources ?? 0, "resource"),
    counts.skills > 0 && plural(counts.skills, "skill"),
  ].filter(Boolean) as string[];
  if (parts.length === 0) parts.push("Empty");
  if (state === "done") parts.unshift("Done");
  if (state === "upcoming") parts.push("not started");
  return parts.join(" · ");
}

/** "Period 3" → "P3", "period 3B" → "P3B"; other labels stay as they are. */
export function shortPeriod(label: string): string {
  const m = /^\s*period\s*(\S+)\s*$/i.exec(label);
  return m ? `P${m[1]}` : label.trim();
}

/** Short period labels in period order, joined: "P2 · P3 · P5". */
export function periodsLabel(labels: string[]): string {
  return [...labels]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map(shortPeriod)
    .join(" · ");
}

/**
 * An activity's due date across the periods it's assigned to: the soonest
 * upcoming one, with "dates vary" when the periods don't share one. When
 * every due date has passed, the latest one. Null when none is set.
 */
export function dueSummary(dueDates: (string | null)[], now: Date): { dueAt: string; varies: boolean; past: boolean } | null {
  const set = dueDates.filter((d): d is string => d !== null);
  if (set.length === 0) return null;
  const times = set.map((d) => Date.parse(d));
  const varies = new Set(times).size > 1 || set.length < dueDates.length;
  const upcoming = times.filter((t) => t >= now.getTime());
  const pick = upcoming.length ? Math.min(...upcoming) : Math.max(...times);
  return { dueAt: set[times.indexOf(pick)], varies, past: upcoming.length === 0 };
}

/** Whether a skill can be used in practice yet, and how many more active questions it needs. */
export function readiness(activeQuestions: number): { ready: boolean; needed: number } {
  const needed = Math.max(0, MIN_ACTIVE_QUESTIONS - activeQuestions);
  return { ready: needed === 0, needed };
}

/** Fewer answers than this show "—" instead of a percentage. */
export const MIN_ANSWERS_FOR_PERCENT = 5;

/** "Correct this year": "94%", or "—" with "3 answers" under 5 answers. */
export function correctLabel(answers: number, correct: number): { text: string; note: string | null } {
  if (answers < MIN_ANSWERS_FOR_PERCENT) {
    return { text: "—", note: answers === 0 ? "No answers yet" : plural(answers, "answer") };
  }
  return { text: `${Math.round((100 * correct) / answers)}%`, note: plural(answers, "answer") };
}

/** "82%" of active students proficient, or "—" when nobody is counted yet. */
export const proficientLabel = (active: number, proficient: number) =>
  active > 0 ? `${Math.round((100 * proficient) / active)}%` : "—";

/** Case- and accent-insensitive "contains", for the Units tab search. */
export function matchesSearch(text: string, query: string): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const q = norm(query);
  return q === "" || norm(text).includes(q);
}

/** "Shared with Chemistry", "Shared with Chemistry and Physics", "Shared with Chemistry, Physics and Biology". */
export function sharedWithLabel(names: string[]): string | null {
  if (names.length === 0) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Shared with ${list}`;
}

/** The note on editing a shared skill or its questions. */
export function sharedEditNote(otherClassNames: string[]): string | null {
  if (otherClassNames.length === 0) return null;
  const list =
    otherClassNames.length === 1
      ? otherClassNames[0]
      : `${otherClassNames.slice(0, -1).join(", ")} and ${otherClassNames[otherClassNames.length - 1]}`;
  return `This skill is shared, so changes also apply in ${list}.`;
}

/**
 * Where an item lands when moved one step up or down (1-based, in the whole
 * list), or null at the edge. Hidden items (archived, or not matching a
 * search) are passed over: the item swaps with its visible neighbor.
 */
export function stepAmong(all: string[], shown: string[], id: string, direction: "up" | "down"): number | null {
  const i = shown.indexOf(id);
  const neighbor = i < 0 ? undefined : shown[direction === "up" ? i - 1 : i + 1];
  return neighbor === undefined ? null : all.indexOf(neighbor) + 1;
}

export type DropSide = "before" | "after";

/**
 * Which side of `target` a dragged item goes. Within its own list it takes the
 * target's place: before it going up, after it going down, wherever on the row
 * it's dropped. From another list, the half of the row decides. Null on itself.
 */
export function dropSide(ids: string[], dragged: string, target: string, lowerHalf: boolean): DropSide | null {
  if (dragged === target) return null;
  const from = ids.indexOf(dragged);
  if (from < 0) return lowerHalf ? "after" : "before";
  return ids.indexOf(target) < from ? "before" : "after";
}

/** The place (1-based, counted without the dragged item, as the database does) beside `target`; null if nothing would move. */
export function besideRow(all: string[], dragged: string, target: string, side: DropSide): number | null {
  const others = all.filter((id) => id !== dragged);
  const at = others.indexOf(target);
  if (at < 0) return null;
  const position = at + (side === "before" ? 1 : 2);
  return all.indexOf(dragged) === position - 1 ? null : position;
}

/** A move on the Units page: an item to a place in a unit (null: the end), or the units in a new order. */
export type BoardMove =
  | { kind: "activity" | "skill"; id: string; unitId: string | null; position: number | null }
  | { kind: "units"; order: string[] };

type Section = { id: string | null; activities: { activityId: string }[]; skills: { id: string }[] };

function moved<T>(lists: T[][], idOf: (x: T) => string, id: string, to: number, position: number | null): T[][] {
  const item = lists.flat().find((x) => idOf(x) === id);
  if (!item || to < 0) return lists;
  return lists.map((list, i) => {
    if (i !== to && !list.includes(item)) return list;
    const others = list.filter((x) => x !== item);
    if (i === to) others.splice(position === null ? others.length : position - 1, 0, item);
    return others;
  });
}

/** The sections as they'll be once the move is saved, to show it at once. */
export function applyMove<S extends Section>(sections: S[], move: BoardMove): S[] {
  if (move.kind === "units") {
    const place = (s: S) => (s.id === null ? move.order.length : move.order.indexOf(s.id));
    return [...sections].sort((a, b) => place(a) - place(b));
  }
  const to = sections.findIndex((s) => s.id === move.unitId);
  if (move.kind === "activity") {
    const lists = moved(sections.map((s) => s.activities), (a) => a.activityId, move.id, to, move.position);
    return sections.map((s, i) => (lists[i] === s.activities ? s : { ...s, activities: lists[i] }));
  }
  const lists = moved(sections.map((s) => s.skills), (k) => k.id, move.id, to, move.position);
  return sections.map((s, i) => (lists[i] === s.skills ? s : { ...s, skills: lists[i] }));
}

/** "Periods 2, 3, 5" when every label is "Period N"; otherwise the labels: "Block A, Block B". */
export function periodsSentence(labels: string[]): string {
  if (labels.length === 0) return "No periods";
  const sorted = [...labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const numbers = sorted.map((l) => /^\s*period\s*(\S+)\s*$/i.exec(l)?.[1]);
  if (numbers.every(Boolean)) return `${sorted.length === 1 ? "Period" : "Periods"} ${numbers.join(", ")}`;
  return sorted.join(", ");
}
