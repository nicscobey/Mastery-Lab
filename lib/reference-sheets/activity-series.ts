// The activity series reference sheet, transcribed from the teacher's
// classroom sheet (docs/reference-sheets/sources/activity-series-and-solubility.pdf,
// page 1). Most reactive first.

export type SeriesEntry = { symbol: string; name: string };

export const METALS: SeriesEntry[] = [
  { symbol: "Li", name: "Lithium" },
  { symbol: "K", name: "Potassium" },
  { symbol: "Ba", name: "Barium" },
  { symbol: "Sr", name: "Strontium" },
  { symbol: "Ca", name: "Calcium" },
  { symbol: "Na", name: "Sodium" },
  { symbol: "Mg", name: "Magnesium" },
  { symbol: "Al", name: "Aluminum" },
  { symbol: "Mn", name: "Manganese" },
  { symbol: "Zn", name: "Zinc" },
  { symbol: "Cr", name: "Chromium" },
  { symbol: "Fe", name: "Iron" },
  { symbol: "Cd", name: "Cadmium" },
  { symbol: "Co", name: "Cobalt" },
  { symbol: "Ni", name: "Nickel" },
  { symbol: "Sn", name: "Tin" },
  { symbol: "Pb", name: "Lead" },
  { symbol: "H", name: "Hydrogen" },
  { symbol: "Cu", name: "Copper" },
  { symbol: "Ag", name: "Silver" },
  { symbol: "Hg", name: "Mercury" },
  { symbol: "Pt", name: "Platinum" },
  { symbol: "Au", name: "Gold" },
];

export const HALOGENS: SeriesEntry[] = [
  { symbol: "F", name: "Fluorine" },
  { symbol: "Cl", name: "Chlorine" },
  { symbol: "Br", name: "Bromine" },
  { symbol: "I", name: "Iodine" },
  { symbol: "At", name: "Astatine" },
];

export const MOST_REACTIVE = "Most Reactive";
export const LEAST_REACTIVE = "Least reactive";
