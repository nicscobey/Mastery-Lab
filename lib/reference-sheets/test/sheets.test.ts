// Reference sheet data: transcribed values, the teacher's corrections, layout
// positions and the registry. Run with the lab tests' loader:
//   node --import ./lib/labs/titration/test/register.mjs --test "lib/reference-sheets/test/*.test.ts"
import test from "node:test";
import assert from "node:assert/strict";
import { ELEMENTS, elementBySymbol, positionOf } from "../periodic-table";
import { ELECTRONEGATIVITY_SYMBOLS, NO_VALUE, electronegativityOf } from "../electronegativity";
import { HALOGENS, LEAST_REACTIVE, METALS, MOST_REACTIVE } from "../activity-series";
import { IONS, formulaParts } from "../polyatomic-ions";
import { ANIONS, LEGEND, SOLUBILITY, solubilityOf } from "../solubility";
import { SHEETS, SHEET_IDS, allowedSheets, isSheetId } from "../registry";

test("periodic table: 118 elements, numbered 1 to 118, unique symbols", () => {
  assert.equal(ELEMENTS.length, 118);
  ELEMENTS.forEach((e, i) => assert.equal(e.z, i + 1));
  assert.equal(new Set(ELEMENTS.map((e) => e.symbol)).size, 118);
  for (const e of ELEMENTS) assert.match(e.mass, /^(\d+\.\d+|\[\d+(\.\d+)?\])$/, e.symbol);
});

test("periodic table: the teacher's corrections", () => {
  assert.equal(elementBySymbol.get("Rb")?.mass, "85.468");
  assert.equal(elementBySymbol.get("Kr")?.mass, "83.80");
  assert.equal(elementBySymbol.get("Mo")?.name, "Molybdenum");
  const late = [113, 115, 117, 118].map((z) => ELEMENTS[z - 1]);
  assert.deepEqual(
    late.map((e) => [e.symbol, e.name, e.mass]),
    [
      ["Nh", "Nihonium", "[286]"],
      ["Mc", "Moscovium", "[290]"],
      ["Ts", "Tennessine", "[294]"],
      ["Og", "Oganesson", "[294]"],
    ],
  );
});

test("periodic table: printed precision and brackets kept", () => {
  const mass = (s: string) => elementBySymbol.get(s)?.mass;
  assert.equal(mass("H"), "1.008");
  assert.equal(mass("Ti"), "47.88");
  assert.equal(mass("Te"), "127.6");
  assert.equal(mass("Pb"), "207.2");
  assert.equal(mass("Po"), "[208.982]");
  assert.equal(mass("Rf"), "[261]");
  assert.equal(mass("Es"), "[254]");
  assert.equal(mass("Lv"), "[298]");
  assert.equal(mass("Md"), "258.1");
  // As printed, not "corrected": the teacher decides these.
  assert.equal(mass("Fe"), "55.933");
  assert.equal(mass("Ga"), "69.732");
  assert.equal(mass("Se"), "78.09");
});

test("positions: no two elements share a box, on either layout", () => {
  for (const lu of [false, true]) {
    const seen = new Set<string>();
    for (const e of ELEMENTS) {
      const p = positionOf(e.z, lu);
      const key = `${p.row}:${p.col}`;
      assert.ok(!seen.has(key), `${e.symbol} at ${key}`);
      seen.add(key);
    }
  }
  assert.deepEqual(positionOf(1), { row: 1, col: 1 });
  assert.deepEqual(positionOf(2), { row: 1, col: 18 });
  assert.deepEqual(positionOf(5), { row: 2, col: 13 });
  assert.deepEqual(positionOf(26), { row: 4, col: 8 });
  assert.deepEqual(positionOf(57), { row: 8, col: 1 });
  assert.deepEqual(positionOf(71), { row: 8, col: 15 });
  assert.deepEqual(positionOf(71, true), { row: 6, col: 3 });
  assert.deepEqual(positionOf(72), { row: 6, col: 4 });
  assert.deepEqual(positionOf(103, true), { row: 7, col: 3 });
  assert.deepEqual(positionOf(118), { row: 7, col: 18 });
});

test("electronegativity: every element, the Co correction, values as printed", () => {
  assert.equal(ELECTRONEGATIVITY_SYMBOLS.length, 118);
  for (const e of ELEMENTS) assert.ok(electronegativityOf(e.symbol), e.symbol);
  assert.equal(electronegativityOf("Fe"), "1.83");
  assert.equal(electronegativityOf("Co"), "1.88");
  assert.equal(electronegativityOf("Nb"), "1.6");
  assert.equal(electronegativityOf("Fr"), ">0.79");
  assert.equal(electronegativityOf("F"), "3.98");
  assert.equal(electronegativityOf("Lu"), "1.27");
  assert.equal(electronegativityOf("Lr"), "1.30");
  assert.equal(electronegativityOf("Og"), NO_VALUE);
  assert.equal(electronegativityOf("He"), NO_VALUE);
});

test("activity series: the sheet's order, most reactive first", () => {
  assert.deepEqual(
    METALS.map((m) => m.symbol),
    ["Li", "K", "Ba", "Sr", "Ca", "Na", "Mg", "Al", "Mn", "Zn", "Cr", "Fe", "Cd", "Co", "Ni", "Sn", "Pb", "H", "Cu", "Ag", "Hg", "Pt", "Au"],
  );
  assert.deepEqual(HALOGENS.map((h) => h.symbol), ["F", "Cl", "Br", "I", "At"]);
  assert.equal(MOST_REACTIVE, "Most Reactive");
  assert.equal(LEAST_REACTIVE, "Least reactive");
});

test("polyatomic ions: 19, in the sheet's order, charges match the formulas", () => {
  assert.equal(IONS.length, 19);
  assert.equal(IONS[0].name, "Acetate");
  assert.equal(IONS[18].name, "Sulfite");
  for (const ion of IONS) {
    const sup = formulaParts(ion.formula).filter((p) => p.shift === "super").map((p) => p.text).join("");
    const n = sup.replace(/[+−]/, "") || "1";
    const sign = sup.endsWith("+") ? "+" : "–";
    assert.equal(ion.charge, `${sign}${n}`, ion.name);
  }
  assert.deepEqual(formulaParts("Cr₂O₇²⁻"), [
    { text: "Cr", shift: "base" },
    { text: "2", shift: "sub" },
    { text: "O", shift: "base" },
    { text: "7", shift: "sub" },
    { text: "2−", shift: "super" },
  ]);
});

test("solubility: 20 cations by 14 anions, only legend codes or a dash", () => {
  assert.equal(ANIONS.length, 14);
  assert.equal(SOLUBILITY.length, 20);
  const codes = new Set([...LEGEND.map((l) => l.code), "-"]);
  for (const row of SOLUBILITY) {
    assert.equal(row.cells.length, 14, row.cation);
    for (const c of row.cells) assert.ok(codes.has(c), `${row.cation}: ${c}`);
  }
  assert.equal(solubilityOf("silver", "chloride"), "a");
  assert.equal(solubilityOf("silver", "iodide"), "I");
  assert.equal(solubilityOf("barium", "sulfate"), "a");
  assert.equal(solubilityOf("aluminum", "silicate"), "I");
  assert.equal(solubilityOf("tin (II)", "acetate"), "d");
  assert.equal(solubilityOf("tin (IV)", "chloride"), "-");
  assert.equal(solubilityOf("mercury (II)", "sulfate"), "d");
  assert.equal(solubilityOf("calcium", "sulfide"), "P");
});

test("registry: ids are unique, valid for the database, and each has a title", () => {
  assert.equal(new Set(SHEET_IDS).size, SHEET_IDS.length);
  for (const id of SHEET_IDS) assert.match(id, /^[a-z0-9-]{1,40}$/);
  assert.deepEqual(SHEETS.map((s) => s.id), [...SHEET_IDS]);
  assert.ok(isSheetId("solubility"));
  assert.ok(!isSheetId("nope"));
  assert.deepEqual(allowedSheets(["solubility", "nope", "periodic-table"]), ["periodic-table", "solubility"]);
  assert.deepEqual(allowedSheets(null), []);
});
