// Week by week (U5, docs/units-page-design.md §3): the same unit, drawn as
// rows of days instead of one list. Pure: used by the teacher's Units tab and
// the student's class page, and unit-tested in lib/test/unit-weeks.test.ts.
//
// Each heading starts a row (dated headings show their days); what follows it,
// up to the next heading, fills the row's three columns:
//   In class: the text written under the heading;
//   Homework and work due: practice, labs, quizzes and tests, and videos with
//     questions (graded work);
//   Read, watch, use: resources, notes, files, links and videos with no questions.
// What comes before the first heading gets its own row, so nothing
// disappears; a unit with no headings is one row for the whole unit.

export type WeekColumn = "inClass" | "work" | "read";

/** The columns, in order, with the words shown above them. */
export const WEEK_COLUMNS: { id: WeekColumn; label: string }[] = [
  { id: "inClass", label: "In class" },
  { id: "work", label: "Homework and work due" },
  { id: "read", label: "Read, watch, use" },
];

/** What the grouping needs to know about an entry. */
export type WeekEntry = {
  kind: string;
  /** A video with no questions (nothing to hand in): read, not work. */
  ungraded?: boolean;
};

/** Which column an entry goes in; null for a heading (it starts a row). */
export function weekColumn(e: WeekEntry): WeekColumn | null {
  switch (e.kind) {
    case "heading":
      return null;
    case "text":
      return "inClass";
    case "resource":
    case "link":
    case "file":
    case "notes":
      return "read";
    case "video":
      return e.ungraded ? "read" : "work";
    default:
      // practice, lab, test and anything new that students hand in.
      return "work";
  }
}

export type WeekRow<T> = {
  /** The heading that starts the row; null for what comes before the first one (or a unit with none). */
  heading: T | null;
  inClass: T[];
  work: T[];
  read: T[];
};

/** A unit's entries, in the unit's order, as rows. No entries: no rows. */
export function weekRows<T extends WeekEntry>(entries: T[]): WeekRow<T>[] {
  const rows: WeekRow<T>[] = [];
  let row: WeekRow<T> | null = null;
  for (const e of entries) {
    const column = weekColumn(e);
    if (column === null) {
      row = { heading: e, inClass: [], work: [], read: [] };
      rows.push(row);
      continue;
    }
    if (!row) {
      row = { heading: null, inClass: [], work: [], read: [] };
      rows.push(row);
    }
    row[column].push(e);
  }
  return rows;
}

/** "Before the first day" for what comes before the first heading; "The whole unit" when there are no headings. */
export function leadRowLabel(rows: WeekRow<unknown>[]): string {
  return rows.some((r) => r.heading !== null) ? "Before the first day" : "The whole unit";
}

/** Whether a unit has any heading with a date (the view is most useful then). */
export const hasDatedHeading = (entries: { kind: string; startsOn?: string | null; endsOn?: string | null }[]) =>
  entries.some((e) => e.kind === "heading" && Boolean(e.startsOn || e.endsOn));

export type UnitView = "list" | "week";

/** A view from the address (?view=week) or a stored setting; anything else is List. */
export const unitView = (v: unknown): UnitView => (v === "week" ? "week" : "list");

/** What a student's class page shows: the class's view, unless the class lets students switch and they asked for the other (?view=). */
export const studentUnitView = (setting: UnitView, canSwitch: boolean, asked: unknown): UnitView =>
  canSwitch && (asked === "list" || asked === "week") ? asked : setting;
