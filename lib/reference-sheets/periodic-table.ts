// The periodic table reference sheet, transcribed from the teacher's
// classroom sheet (docs/reference-sheets/sources/periodic-table.png).
// Masses are strings, exactly as printed (same precision, brackets kept).
// Corrected from the source, as the teacher asked:
//   - Rb 85.468 (printed 84.468), Kr 83.80 (printed 84.80);
//   - "Molybdenum" (printed "Molibdenum");
//   - 113, 115, 117, 118: current names and symbols (Nh, Mc, Ts, Og) with
//     masses [286], [290], [294], [294] (printed Uut, Uup, Uus, Uuo, "unknown");
//   - Fe 55.85 (printed 55.933), Ga 69.72 (printed 69.732), Se 78.97
//     (printed 78.09), Lv [293] (printed [298]).
// Everything else is as printed.

export type Element = {
  z: number;
  symbol: string;
  name: string;
  /** As printed, e.g. "1.008", "[261]". */
  mass: string;
};

// [atomic number, symbol, name, mass]
const ROWS: [number, string, string, string][] = [
  [1, "H", "Hydrogen", "1.008"],
  [2, "He", "Helium", "4.003"],
  [3, "Li", "Lithium", "6.941"],
  [4, "Be", "Beryllium", "9.012"],
  [5, "B", "Boron", "10.811"],
  [6, "C", "Carbon", "12.011"],
  [7, "N", "Nitrogen", "14.007"],
  [8, "O", "Oxygen", "15.999"],
  [9, "F", "Fluorine", "18.998"],
  [10, "Ne", "Neon", "20.180"],
  [11, "Na", "Sodium", "22.990"],
  [12, "Mg", "Magnesium", "24.305"],
  [13, "Al", "Aluminum", "26.982"],
  [14, "Si", "Silicon", "28.086"],
  [15, "P", "Phosphorus", "30.974"],
  [16, "S", "Sulfur", "32.066"],
  [17, "Cl", "Chlorine", "35.453"],
  [18, "Ar", "Argon", "39.948"],
  [19, "K", "Potassium", "39.098"],
  [20, "Ca", "Calcium", "40.078"],
  [21, "Sc", "Scandium", "44.956"],
  [22, "Ti", "Titanium", "47.88"],
  [23, "V", "Vanadium", "50.942"],
  [24, "Cr", "Chromium", "51.996"],
  [25, "Mn", "Manganese", "54.938"],
  [26, "Fe", "Iron", "55.85"],
  [27, "Co", "Cobalt", "58.933"],
  [28, "Ni", "Nickel", "58.693"],
  [29, "Cu", "Copper", "63.546"],
  [30, "Zn", "Zinc", "65.39"],
  [31, "Ga", "Gallium", "69.72"],
  [32, "Ge", "Germanium", "72.61"],
  [33, "As", "Arsenic", "74.922"],
  [34, "Se", "Selenium", "78.97"],
  [35, "Br", "Bromine", "79.904"],
  [36, "Kr", "Krypton", "83.80"],
  [37, "Rb", "Rubidium", "85.468"],
  [38, "Sr", "Strontium", "87.62"],
  [39, "Y", "Yttrium", "88.906"],
  [40, "Zr", "Zirconium", "91.224"],
  [41, "Nb", "Niobium", "92.906"],
  [42, "Mo", "Molybdenum", "95.94"],
  [43, "Tc", "Technetium", "98.907"],
  [44, "Ru", "Ruthenium", "101.07"],
  [45, "Rh", "Rhodium", "102.906"],
  [46, "Pd", "Palladium", "106.42"],
  [47, "Ag", "Silver", "107.868"],
  [48, "Cd", "Cadmium", "112.411"],
  [49, "In", "Indium", "114.818"],
  [50, "Sn", "Tin", "118.71"],
  [51, "Sb", "Antimony", "121.760"],
  [52, "Te", "Tellurium", "127.6"],
  [53, "I", "Iodine", "126.904"],
  [54, "Xe", "Xenon", "131.29"],
  [55, "Cs", "Cesium", "132.905"],
  [56, "Ba", "Barium", "137.327"],
  [57, "La", "Lanthanum", "138.906"],
  [58, "Ce", "Cerium", "140.115"],
  [59, "Pr", "Praseodymium", "140.908"],
  [60, "Nd", "Neodymium", "144.24"],
  [61, "Pm", "Promethium", "144.913"],
  [62, "Sm", "Samarium", "150.36"],
  [63, "Eu", "Europium", "151.966"],
  [64, "Gd", "Gadolinium", "157.25"],
  [65, "Tb", "Terbium", "158.925"],
  [66, "Dy", "Dysprosium", "162.50"],
  [67, "Ho", "Holmium", "164.930"],
  [68, "Er", "Erbium", "167.26"],
  [69, "Tm", "Thulium", "168.934"],
  [70, "Yb", "Ytterbium", "173.04"],
  [71, "Lu", "Lutetium", "174.967"],
  [72, "Hf", "Hafnium", "178.49"],
  [73, "Ta", "Tantalum", "180.948"],
  [74, "W", "Tungsten", "183.85"],
  [75, "Re", "Rhenium", "186.207"],
  [76, "Os", "Osmium", "190.23"],
  [77, "Ir", "Iridium", "192.22"],
  [78, "Pt", "Platinum", "195.08"],
  [79, "Au", "Gold", "196.967"],
  [80, "Hg", "Mercury", "200.59"],
  [81, "Tl", "Thallium", "204.383"],
  [82, "Pb", "Lead", "207.2"],
  [83, "Bi", "Bismuth", "208.980"],
  [84, "Po", "Polonium", "[208.982]"],
  [85, "At", "Astatine", "209.987"],
  [86, "Rn", "Radon", "222.018"],
  [87, "Fr", "Francium", "223.020"],
  [88, "Ra", "Radium", "226.025"],
  [89, "Ac", "Actinium", "227.028"],
  [90, "Th", "Thorium", "232.038"],
  [91, "Pa", "Protactinium", "231.036"],
  [92, "U", "Uranium", "238.029"],
  [93, "Np", "Neptunium", "237.048"],
  [94, "Pu", "Plutonium", "244.064"],
  [95, "Am", "Americium", "243.061"],
  [96, "Cm", "Curium", "247.070"],
  [97, "Bk", "Berkelium", "247.070"],
  [98, "Cf", "Californium", "251.080"],
  [99, "Es", "Einsteinium", "[254]"],
  [100, "Fm", "Fermium", "257.095"],
  [101, "Md", "Mendelevium", "258.1"],
  [102, "No", "Nobelium", "259.101"],
  [103, "Lr", "Lawrencium", "[262]"],
  [104, "Rf", "Rutherfordium", "[261]"],
  [105, "Db", "Dubnium", "[262]"],
  [106, "Sg", "Seaborgium", "[266]"],
  [107, "Bh", "Bohrium", "[264]"],
  [108, "Hs", "Hassium", "[269]"],
  [109, "Mt", "Meitnerium", "[268]"],
  [110, "Ds", "Darmstadtium", "[269]"],
  [111, "Rg", "Roentgenium", "[272]"],
  [112, "Cn", "Copernicium", "[277]"],
  [113, "Nh", "Nihonium", "[286]"],
  [114, "Fl", "Flerovium", "[289]"],
  [115, "Mc", "Moscovium", "[290]"],
  [116, "Lv", "Livermorium", "[293]"],
  [117, "Ts", "Tennessine", "[294]"],
  [118, "Og", "Oganesson", "[294]"],
];

export const ELEMENTS: Element[] = ROWS.map(([z, symbol, name, mass]) => ({ z, symbol, name, mass }));

export const elementBySymbol = new Map(ELEMENTS.map((e) => [e.symbol, e]));

/**
 * Where an element sits. `row` 1–7 are the periods; rows 8 and 9 are the
 * f-block rows printed below the table. `col` is 1–18 (the group) in the main
 * table, and 1–15 or 1–14 in the f-block rows.
 *
 * `lutetiumInGroup3`: the electronegativity sheet puts Lu and Lr in group 3
 * and La–Yb, Ac–No below (14 wide); the periodic table sheet puts La–Lu and
 * Ac–Lr below (15 wide) and labels group 3 "57-71" and "89-103".
 */
export function positionOf(z: number, lutetiumInGroup3 = false): { row: number; col: number } {
  if (z === 1) return { row: 1, col: 1 };
  if (z === 2) return { row: 1, col: 18 };
  if (z <= 18) {
    const row = z <= 10 ? 2 : 3;
    const i = z - (row === 2 ? 3 : 11); // 0..7
    return { row, col: i < 2 ? i + 1 : i + 11 };
  }
  if (z <= 54) {
    const row = z <= 36 ? 4 : 5;
    return { row, col: z - (row === 4 ? 18 : 36) };
  }
  const row = z <= 86 ? 6 : 7;
  const first = row === 6 ? 55 : 87; // Cs, Fr
  const i = z - first;
  if (i < 2) return { row, col: i + 1 };
  const fStart = first + 2; // La 57, Ac 89
  const fEnd = fStart + 14; // Lu 71, Lr 103
  if (z >= fStart && z <= fEnd) {
    if (lutetiumInGroup3 && z === fEnd) return { row, col: 3 };
    return { row: row + 2, col: z - fStart + 1 };
  }
  return { row, col: z - fEnd + 3 }; // Hf 72 / Rf 104 -> group 4
}
