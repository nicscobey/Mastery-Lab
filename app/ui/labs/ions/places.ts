import type { IonId } from "@/lib/labs/ions/chem";

// The spot plate's sizes, and the ions' colors.

/** The spot plate, and the middles of its wells. */
export const PLATE = { w: 0.112, h: 0.009, d: 0.076, well: 0.0135, apart: 0.034 };
/** Water, or a clear solution. */
export const CLEAR = "#dcebf4";

/** Every ball has its symbol and charge on it too, so color is never the only clue. */
export const ION_COLORS: Record<IonId, string> = {
  Na: "#7d4fd0",
  K: "#a83f94",
  NH4: "#2f5fe0",
  Ag: "#77838f",
  Mg: "#14808a",
  Ca: "#c8641b",
  Ba: "#6f7f1f",
  Zn: "#566779",
  Pb: "#3d4652",
  Cu: "#1f78c8",
  Fe: "#a8481a",
  Al: "#6a7fa3",
  Cl: "#25873d",
  Br: "#8e3b22",
  OH: "#d6332c",
  NO3: "#2f5fe0",
  CO3: "#2b3036",
  SO4: "#d9a90f",
  PO4: "#e87a1f",
};
