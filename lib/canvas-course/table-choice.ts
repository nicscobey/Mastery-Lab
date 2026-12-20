// A home-page table's three choices (U6, docs/units-page-design.md §5):
// "Turn it into units" (recommended), "Keep it as a page" or "Both", and
// which rows start a new unit. Pure, so the plan's defaults and the review
// page's changes are worked out the same way.

/** What the import knows about a front-page table, kept on the front page's item. */
export type TablePlan = {
  /** The front page's Canvas id. */
  page: string;
  rows: TableRowPlan[];
  /** Where each item the table links to goes without the table: "kind:source id" → its module's unit, ticked or not. */
  homes: Record<string, { unit: string | null; include: boolean }>;
  /** The page has more than its tables: worth keeping as a page too. */
  other: boolean;
  /** Tables that link to nothing in the course: they stay on the page. */
  unused: number;
  /** Rows with something in them but no words to read (a picture, say): they stay on the page. */
  notUnderstood: number;
  /** Links into Canvas itself (never kept), and to export files (they stay on the page). */
  canvasLinks: number;
  files: number;
  /** Links to course items that aren't in the export. */
  missing: number;
  /** The school year the dates were read in (by the year it starts). */
  schoolYear: number;
};

export type TableRowPlan = {
  /** The row's number across the page's tables (0 first). */
  n: number;
  table: number;
  /** The heading it becomes ("" for a row that names a unit). */
  title: string;
  /** The date words as written, and the days read from them. */
  dateText: string | null;
  startsOn: string | null;
  endsOn: string | null;
  /** A bold or full-width row: its words name a unit. */
  boundary: string | null;
  /** Starts a unit by default, and that unit's suggested name. */
  starts: boolean;
  /** "kind:source id" of each course item it links to, in order. */
  items: string[];
  /** Web links (they become Link items), and how many of those need checking (Google Docs and similar). */
  links: number;
  flagged: number;
};

export type Layout = "units" | "page" | "both";

/** The source ids the import gives a table's pieces. */
export const tableUnitId = (page: string, n: number) => `t:${n}:${page}`.slice(0, 100);
export const rowNoteId = (page: string, n: number, part: string) => `${page.slice(0, 80)}:r${n}:${part}`;
export const isTableUnit = (sourceId: string) => /^t:\d+:/.test(sourceId);
export const rowOfNote = (sourceId: string) => {
  const m = /:r(\d+):[a-z]\d*$/.exec(sourceId);
  return m ? Number(m[1]) : null;
};
export const itemKey = (kind: string, sourceId: string) => `${kind}:${sourceId}`;

/** `note`: what a note item is (heading, text or link). */
type Arrangeable = { kind: string; sourceId: string; include: boolean; unitSourceId: string | null; note?: string | null };

/** A unit with only headings in it would be empty: anything else fills it. */
export const fills = (i: Arrangeable) => i.kind !== "unit" && !(i.kind === "note" && i.note === "heading");
export type Wanted = { include: boolean; unitSourceId: string | null };

/** The rows that start a unit; the first row always does. */
export function startsOf(plan: TablePlan, starts?: Iterable<number>): Set<number> {
  const out = new Set(starts ?? plan.rows.filter((r) => r.starts).map((r) => r.n));
  if (plan.rows.length) out.add(plan.rows[0].n);
  return out;
}

/** The choice the items show now. */
export function layoutOf(items: Arrangeable[], plan: TablePlan): Layout {
  const page = items.find((i) => i.kind === "page" && i.sourceId === plan.page);
  const units = items.some((i) => i.kind === "unit" && isTableUnit(i.sourceId) && i.include);
  if (!units) return "page";
  return page?.include ? "both" : "units";
}

/**
 * What each item should be for a layout and its unit starts, by "kind:source
 * id": only the items that change. A module's unit that's left with nothing
 * (or gets something back) is unticked (or ticked) to match.
 */
export function tableChanges(items: Arrangeable[], plan: TablePlan, layout: Layout, startSet: Set<number>): Map<string, Wanted> {
  const now = new Map(items.map((i) => [itemKey(i.kind, i.sourceId), { include: i.include, unitSourceId: i.unitSourceId }]));
  const want = new Map(now);
  const set = (key: string, w: Wanted) => {
    if (want.has(key)) want.set(key, w);
  };
  const asUnits = layout !== "page";
  const front = itemKey("page", plan.page);
  const page = now.get(front);
  if (page) set(front, { include: layout !== "units", unitSourceId: page.unitSourceId });

  let unit = tableUnitId(plan.page, plan.rows[0]?.n ?? 0);
  for (const r of plan.rows) {
    const id = tableUnitId(plan.page, r.n);
    if (startSet.has(r.n)) unit = id;
    set(itemKey("unit", id), { include: asUnits && startSet.has(r.n), unitSourceId: null });
    for (const i of items) {
      if (i.kind === "note" && rowOfNote(i.sourceId) === r.n && i.sourceId.startsWith(plan.page.slice(0, 80))) {
        set(itemKey("note", i.sourceId), { include: asUnits, unitSourceId: unit });
      }
    }
    for (const key of r.items) {
      const home = plan.homes[key];
      if (!home || !now.has(key)) continue;
      set(key, asUnits ? { include: home.include || key.startsWith("page:"), unitSourceId: unit } : { include: home.include, unitSourceId: home.unit });
    }
  }

  // Modules' units: ticked when they hold something besides headings.
  const filled = (state: Map<string, Wanted>) => {
    const out = new Set<string>();
    for (const i of items) {
      const s = state.get(itemKey(i.kind, i.sourceId))!;
      if (fills(i) && s.include && s.unitSourceId) out.add(s.unitSourceId);
    }
    return out;
  };
  const before = filled(now);
  const after = filled(want);
  for (const i of items) {
    if (i.kind !== "unit" || isTableUnit(i.sourceId)) continue;
    const was = before.has(i.sourceId);
    const is = after.has(i.sourceId);
    if (was !== is) set(itemKey("unit", i.sourceId), { include: is, unitSourceId: null });
  }

  const changes = new Map<string, Wanted>();
  for (const [key, w] of want) {
    const n = now.get(key)!;
    if (n.include !== w.include || n.unitSourceId !== w.unitSourceId) changes.set(key, w);
  }
  return changes;
}
