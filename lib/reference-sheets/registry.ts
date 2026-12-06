// The reference sheets a teacher can allow on an assignment
// (docs/assessments-design.md §4.4, phase 1). Each one is drawn in code from
// the data next to this file (app/ui/reference-sheets), transcribed from the
// teacher's classroom sheets in docs/reference-sheets/sources/. The database
// stores only the ids (assignments.reference_sheet_ids); this list decides
// which ids exist and the order they're offered in.

export const SHEET_IDS = [
  "periodic-table",
  "electronegativity",
  "polyatomic-ions",
  "activity-series",
  "solubility",
] as const;

export type SheetId = (typeof SHEET_IDS)[number];

export type SheetInfo = { id: SheetId; title: string; description: string };

export const SHEETS: SheetInfo[] = [
  { id: "periodic-table", title: "Periodic table", description: "Atomic numbers, symbols, names and masses" },
  { id: "electronegativity", title: "Electronegativity", description: "Pauling values by element" },
  { id: "polyatomic-ions", title: "Polyatomic ions", description: "Common ions: name, formula and charge" },
  { id: "activity-series", title: "Activity series", description: "Metals and halogens, most to least reactive" },
  { id: "solubility", title: "Solubility chart", description: "Cations by anions, with the legend" },
];

export function isSheetId(value: unknown): value is SheetId {
  return typeof value === "string" && (SHEET_IDS as readonly string[]).includes(value);
}

/** The known sheets among stored ids, in registry order; unknown ids are dropped. */
export function allowedSheets(ids: unknown): SheetId[] {
  if (!Array.isArray(ids)) return [];
  return SHEET_IDS.filter((id) => ids.includes(id));
}
