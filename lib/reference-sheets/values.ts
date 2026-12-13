// Values a student can click on a reference sheet to insert into the
// calculator (roadmap: "Click a value on a reference sheet to insert it";
// decisions in docs/review/sheet-insert.md). Only the numbers students
// calculate with: atomic masses on the periodic table and electronegativity
// values. Insert only: nothing here ever adds values up.

import { electronegativityOf } from "./electronegativity";
import { ELEMENTS, positionOf } from "./periodic-table";
import type { SheetId } from "./registry";

/** A clickable value: its element, the printed value, the number inserted, and its place in the table. */
export type ValueCell = {
  /** The element's symbol; unique on a sheet. */
  key: string;
  name: string;
  /** As printed ("22.990", "[261]"). */
  printed: string;
  /** What goes into the calculator ("22.990", "261"). */
  insert: string;
  /** What the value is, for screen readers ("atomic mass"). */
  what: string;
  /** Row and column as drawn (the f-block rows start under group 3). */
  row: number;
  col: number;
};

/**
 * The number to insert for a printed value, or null if it isn't one: a mass
 * number in brackets ("[261]") inserts 261; a dash (no value) or a bound
 * (">0.79") can't be inserted.
 */
export function insertable(printed: string | undefined): string | null {
  if (!printed) return null;
  const m = /^\[?(\d+(?:\.\d+)?)\]?$/.exec(printed.trim());
  return m ? m[1] : null;
}

/** The sheets with clickable values, and their cells; empty for the others. */
export function valueCells(sheet: SheetId): ValueCell[] {
  if (sheet !== "periodic-table" && sheet !== "electronegativity") return [];
  const electronegativity = sheet === "electronegativity";
  return ELEMENTS.flatMap((e) => {
    const printed = electronegativity ? electronegativityOf(e.symbol) : e.mass;
    const insert = insertable(printed);
    if (insert === null || printed === undefined) return [];
    const { row, col } = positionOf(e.z, electronegativity);
    return [
      {
        key: e.symbol,
        name: e.name,
        printed,
        insert,
        what: electronegativity ? "electronegativity" : "atomic mass",
        row,
        col: row > 7 ? col + 2 : col,
      },
    ];
  });
}

export type GridKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End";

export function isGridKey(key: string): key is GridKey {
  return ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key);
}

/**
 * The cell an arrow key moves to: the nearest cell that way (the same row or
 * column first, then the closest one across), or the same cell at an edge.
 * Home and End go to the first and last cell of the row.
 */
export function nextCell(cells: ValueCell[], from: string, key: GridKey): string {
  const here = cells.find((c) => c.key === from);
  if (!here) return cells[0]?.key ?? from;
  const sameRow = cells.filter((c) => c.row === here.row).sort((a, b) => a.col - b.col);
  if (key === "Home") return sameRow[0].key;
  if (key === "End") return sameRow[sameRow.length - 1].key;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  const ahead = cells.filter((c) => {
    const d = horizontal ? c.col - here.col : c.row - here.row;
    return d * sign > 0;
  });
  if (horizontal) {
    // Along the row only: Right at the end of a row stays put.
    const inRow = ahead.filter((c) => c.row === here.row);
    if (!inRow.length) return here.key;
    return inRow.reduce((best, c) => (Math.abs(c.col - here.col) < Math.abs(best.col - here.col) ? c : best)).key;
  }
  if (!ahead.length) return here.key;
  // Up and down: the nearest row that way, then the closest column in it.
  const nearestRow = ahead.reduce((r, c) => (Math.abs(c.row - here.row) < Math.abs(r - here.row) ? c.row : r), ahead[0].row);
  const inRow = ahead.filter((c) => c.row === nearestRow);
  return inRow.reduce((best, c) => (Math.abs(c.col - here.col) < Math.abs(best.col - here.col) ? c : best)).key;
}
