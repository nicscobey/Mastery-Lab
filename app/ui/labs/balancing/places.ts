import type { PieceId } from "@/lib/labs/balancing/chem";

/** The usual model colors. Every ball has its letters on it too, so color is never the only clue. */
const COLORS: Record<PieceId, string> = { H: "#f3f5f7", C: "#4a5560", N: "#3f6fe0", O: "#e0453a", F: "#a6d86a", Na: "#a77be8", Mg: "#4fae8c", Al: "#b9c2cc", P: "#f09035", S: "#f2d13d", Cl: "#4fc15a", K: "#c06ad0", Ca: "#7ec8a0", Mn: "#b48ac8", Fe: "#d57a3a", Zn: "#8f9fc4", Ag: "#d4d9de", I: "#9a55c0", Ba: "#58b8a8", Pb: "#7d8794", NO3: "#5b8def", SO4: "#e8c43a", PO4: "#f0a050" };
export const colorOf = (p: PieceId) => COLORS[p];
