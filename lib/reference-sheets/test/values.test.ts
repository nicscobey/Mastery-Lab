// Clickable values on the reference sheets (lib/reference-sheets/values.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { insertable, nextCell, valueCells } from "../values";

test("which printed values can be inserted, and what goes in", () => {
  assert.equal(insertable("22.990"), "22.990", "as printed, trailing zero kept");
  assert.equal(insertable("1.6"), "1.6");
  assert.equal(insertable("[261]"), "261", "a mass number in brackets");
  assert.equal(insertable(">0.79"), null, "a bound isn't a value");
  assert.equal(insertable("–"), null, "no value");
  assert.equal(insertable(undefined), null);
});

test("only the periodic table and electronegativity have values; one per element with a number", () => {
  const pt = valueCells("periodic-table");
  assert.equal(pt.length, 118);
  const na = pt.find((c) => c.key === "Na")!;
  assert.deepEqual([na.name, na.insert, na.what, na.row, na.col], ["Sodium", "22.990", "atomic mass", 3, 1]);
  assert.equal(pt.find((c) => c.key === "La")!.row, 8, "lanthanides below");
  assert.equal(pt.find((c) => c.key === "La")!.col, 3, "starting under group 3");

  const en = valueCells("electronegativity");
  assert.ok(!en.some((c) => c.key === "He" || c.key === "Fr" || c.key === "Og"), "no dash or bound");
  assert.equal(en.find((c) => c.key === "Cl")!.insert, "3.16");
  assert.equal(en.find((c) => c.key === "Lu")!.col, 3, "Lu in group 3, as printed");

  for (const id of ["polyatomic-ions", "activity-series", "solubility"] as const) assert.deepEqual(valueCells(id), []);
});

test("arrow keys move around the table like the printed layout", () => {
  const pt = valueCells("periodic-table");
  assert.equal(nextCell(pt, "H", "ArrowRight"), "He", "across the gap in row 1");
  assert.equal(nextCell(pt, "He", "ArrowRight"), "He", "end of the row");
  assert.equal(nextCell(pt, "H", "ArrowDown"), "Li");
  assert.equal(nextCell(pt, "He", "ArrowDown"), "Ne");
  assert.equal(nextCell(pt, "B", "ArrowUp"), "He", "nearest across in the row above");
  assert.equal(nextCell(pt, "Na", "ArrowRight"), "Mg");
  assert.equal(nextCell(pt, "Mg", "ArrowRight"), "Al", "across the transition-metal gap");
  assert.equal(nextCell(pt, "Fe", "ArrowDown"), "Ru");
  assert.equal(nextCell(pt, "Fe", "ArrowUp"), "Al", "nearest in row 3 (Al is closest to group 8)");
  assert.equal(nextCell(pt, "Hf", "ArrowDown"), "Rf");
  assert.equal(nextCell(pt, "Rf", "ArrowDown"), "Ce", "into the f-block below");
  assert.equal(nextCell(pt, "Lu", "ArrowDown"), "Lr");
  assert.equal(nextCell(pt, "Lr", "ArrowDown"), "Lr", "bottom edge");
  assert.equal(nextCell(pt, "Fe", "Home"), "K");
  assert.equal(nextCell(pt, "Fe", "End"), "Kr");
  assert.equal(nextCell(pt, "Zz", "ArrowRight"), "H", "unknown: the first cell");
});
