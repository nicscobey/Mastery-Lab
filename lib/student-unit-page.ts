// The student's class page (U4, docs/units-page-design.md §4): the Up next
// strip, status words, and the unit order behind Next / Previous on every
// item page. Pure, so it's tested without a page.

/** What these helpers need of a piece of work. */
export type WorkLike = {
  id: string;
  kind: "practice" | "lab" | "test" | "video" | "handin";
  lesson?: true;
  title: string;
  dueAt: string | null;
  state: "open" | "done" | "past_due";
  answered: boolean;
  unitId: string | null;
  position: number;
};

/**
 * Up next: the 3 nearest things to do. Work due from now on comes first,
 * soonest first; then work that's past due and not done (most recent first,
 * at most a week back, so old misses don't crowd the strip); then open work
 * with no due date, in unit order.
 */
export function upNext<T extends WorkLike>(work: T[], now: Date, count = 3): T[] {
  const t = now.getTime();
  const weekBack = t - 7 * 24 * 3_600_000;
  const due = (a: T) => (a.dueAt ? Date.parse(a.dueAt) : null);
  const coming = work
    .filter((a) => a.state !== "done" && due(a) !== null && due(a)! >= t)
    .sort((a, b) => due(a)! - due(b)! || a.title.localeCompare(b.title));
  const missed = work
    .filter((a) => a.state === "past_due" && due(a) !== null && due(a)! < t && due(a)! >= weekBack)
    .sort((a, b) => due(b)! - due(a)! || a.title.localeCompare(b.title));
  const undated = work.filter((a) => a.state === "open" && a.dueAt === null).sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  return [...coming, ...missed, ...undated].slice(0, count);
}

/**
 * A row's status in words, before its own progress line: "Excused", "Done", "Missing"
 * (past due, nothing handed in), "Not checked in yet" (past due on paper: the teacher may have it), "Late" (past due, started), "Not started".
 * null: in progress, so the row's own progress line says it ("1 of 2 skills").
 */
export function statusWord(a: Pick<WorkLike, "state" | "answered"> & { excused?: boolean; awaiting?: boolean }): "Excused" | "Done" | "Not checked in yet" | "Missing" | "Late" | "Not started" | null {
  if (a.excused) return "Excused";
  if (a.state === "done") return "Done";
  if (a.awaiting) return "Not checked in yet";
  if (a.state === "past_due") return a.answered ? "Late" : "Missing";
  if (!a.answered) return "Not started";
  return null;
}

/** One stop on the way through a class: an item page a student can open. */
export type Stop = { key: string; title: string; kind: string; href: string; unitId: string | null; position: number };

/**
 * Every item a student can open, in the teacher's order: units by their
 * position, items by theirs within each, then anything in no unit. Headings
 * and text aren't stops (they're on the class page itself).
 */
export function classStops(units: { id: string; position: number }[], stops: Stop[]): Stop[] {
  const order = new Map([...units].sort((a, b) => a.position - b.position).map((u, i) => [u.id, i]));
  const rank = (s: Stop) => (s.unitId !== null && order.has(s.unitId) ? order.get(s.unitId)! : order.size);
  return [...stops].sort((a, b) => rank(a) - rank(b) || a.position - b.position || a.title.localeCompare(b.title));
}

/** The stops before and after this one (crossing units), or null at either end; null if it isn't a stop. */
export function neighbors(stops: Stop[], key: string): { previous: Stop | null; next: Stop | null; here: Stop } | null {
  const i = stops.findIndex((s) => s.key === key);
  if (i === -1) return null;
  return { previous: stops[i - 1] ?? null, next: stops[i + 1] ?? null, here: stops[i] };
}
