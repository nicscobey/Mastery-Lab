// The solubility chart reference sheet, transcribed cell by cell from the
// teacher's classroom sheet (docs/reference-sheets/sources/
// activity-series-and-solubility.pdf, page 2). "-" is a cell with a dash.

export const ANIONS = [
  "acetate",
  "bromide",
  "carbonate",
  "chlorate",
  "chloride",
  "chromate",
  "hydroxide",
  "iodide",
  "nitrate",
  "oxide",
  "phosphate",
  "silicate",
  "sulfate",
  "sulfide",
] as const;

export type SolubilityCode = "S" | "P" | "A" | "a" | "I" | "d" | "-";

export const LEGEND: { code: Exclude<SolubilityCode, "-">; meaning: string }[] = [
  { code: "S", meaning: "soluble in water" },
  { code: "P", meaning: "partially soluble in water, soluble in dilute acids" },
  { code: "A", meaning: "soluble in acids, insoluble in water" },
  { code: "a", meaning: "slightly soluble in acids, insoluble in water" },
  { code: "I", meaning: "insoluble in dilute acids and in water" },
  { code: "d", meaning: "decomposes in water" },
];

// One string per cation, its 14 cells in ANIONS order.
const GRID: [string, string][] = [
  ["aluminum", "S S - S S - A S S a A I S d"],
  ["ammonium", "S S S S S S - S S - S - S S"],
  ["barium", "S S P S S A S S S S A S a d"],
  ["calcium", "S S P S S S P S S P P P P P"],
  ["copper (II)", "S S - S S - A - - A A A S A"],
  ["hydrogen", "S S - S S - - S S - S I S S"],
  ["iron (II)", "S S P S S - A S S A A - S A"],
  ["iron (III)", "S S - S S A A S S A P - P d"],
  ["lead (II)", "S S A S P A P P S P A A P A"],
  ["magnesium", "S S P S S S A S S A P A S d"],
  ["manganese (II)", "S S P S S - A S S A P I S A"],
  ["mercury (I)", "P A A S a P - A S A A - P I"],
  ["mercury (II)", "S S - S S P A P S P A - d I"],
  ["potassium", "S S S S S S S S S S S S S S"],
  ["silver", "P a A S a P - I S P A - P A"],
  ["sodium", "S S S S S S S S S S S S S S"],
  ["strontium", "S S P S S P S S S S A A P S"],
  ["tin (II)", "d S - S S A A S d A A - S A"],
  ["tin (IV)", "S S - - - S P d - A - - S A"],
  ["zinc", "S S P S S P A S S P A A S A"],
];

export const SOLUBILITY: { cation: string; cells: SolubilityCode[] }[] = GRID.map(([cation, row]) => ({
  cation,
  cells: row.split(" ") as SolubilityCode[],
}));

/** The printed code for a cation and anion, e.g. solubilityOf("silver", "chloride") === "a". */
export function solubilityOf(cation: string, anion: (typeof ANIONS)[number]): SolubilityCode | undefined {
  return SOLUBILITY.find((r) => r.cation === cation)?.cells[ANIONS.indexOf(anion)];
}
