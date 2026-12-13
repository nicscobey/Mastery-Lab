import { memo, type ComponentType } from "react";
import { HALOGENS, LEAST_REACTIVE, METALS, MOST_REACTIVE, type SeriesEntry } from "@/lib/reference-sheets/activity-series";
import { electronegativityOf } from "@/lib/reference-sheets/electronegativity";
import { ELEMENTS, positionOf } from "@/lib/reference-sheets/periodic-table";
import { IONS, formulaParts } from "@/lib/reference-sheets/polyatomic-ions";
import type { SheetId } from "@/lib/reference-sheets/registry";
import type { ValueCell } from "@/lib/reference-sheets/values";
import { ANIONS, LEGEND, SOLUBILITY } from "@/lib/reference-sheets/solubility";

// The reference sheets, drawn as SVG from lib/reference-sheets so they stay
// sharp at any zoom. Each copies the layout of the teacher's classroom sheet
// (docs/reference-sheets/sources/). Text uses the page's font.

type SheetView = { width: number; height: number; Sheet: ComponentType };

const INK = "#111";

// -----------------------------------------------------------------------------
// Periodic table: black and white boxes, number, symbol, name, mass.

const PT = { cell: 80, height: 92, left: 20, top: 78, fGap: 36 };

function ptBox(row: number, col: number) {
  const fRow = row > 7;
  const x = PT.left + (col - 1 + (fRow ? 2 : 0)) * PT.cell;
  const y = PT.top + (row - 1) * PT.height + (fRow ? PT.fGap : 0);
  return { x, y };
}

function FitText({ x, y, text, size, max, weight }: { x: number; y: number; text: string; size: number; max: number; weight?: number }) {
  // Long names are squeezed to fit their box, as on the printed sheet.
  const tooLong = text.length * size * 0.56 > max;
  return (
    <text
      x={x}
      y={y}
      fontSize={size}
      fontWeight={weight}
      textAnchor="middle"
      {...(tooLong ? { textLength: max, lengthAdjust: "spacingAndGlyphs" } : {})}
    >
      {text}
    </text>
  );
}

const PeriodicTable = memo(function PeriodicTable() {
  const groupLabels: { group: number; row: number }[] = [
    { group: 1, row: 1 },
    { group: 18, row: 1 },
    { group: 2, row: 2 },
    ...[13, 14, 15, 16, 17].map((group) => ({ group, row: 2 })),
    ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((group) => ({ group, row: 4 })),
  ];
  const w = PT.cell - 4;
  const h = PT.height - 4;
  return (
    <svg viewBox={`0 0 ${SHEET_VIEWS["periodic-table"].width} ${SHEET_VIEWS["periodic-table"].height}`} fill={INK}>
      <rect width="100%" height="100%" fill="#fff" />
      <text x={PT.left + 9 * PT.cell} y={44} fontSize={34} fontWeight={700} textAnchor="middle">
        Periodic Table of the Elements
      </text>
      {groupLabels.map(({ group, row }) => {
        const { x, y } = ptBox(row, group);
        return (
          <text key={group} x={x + PT.cell / 2} y={y - 8} fontSize={16} textAnchor="middle">
            {group}
          </text>
        );
      })}
      {ELEMENTS.map((e) => {
        const { row, col } = positionOf(e.z);
        const { x, y } = ptBox(row, col);
        const cx = x + PT.cell / 2;
        return (
          <g key={e.z}>
            <rect x={x + 2} y={y + 2} width={w} height={h} fill="#fff" stroke={INK} strokeWidth={1.5} />
            <text x={x + 6} y={y + 17} fontSize={13}>
              {e.z}
            </text>
            <text x={cx} y={y + 50} fontSize={30} fontWeight={700} textAnchor="middle">
              {e.symbol}
            </text>
            <FitText x={cx} y={y + 66} text={e.name} size={10.5} max={w - 6} />
            <text x={cx} y={y + 82} fontSize={11} textAnchor="middle">
              {e.mass}
            </text>
          </g>
        );
      })}
      {[
        { row: 6, range: "57-71", label: "Lanthanides" },
        { row: 7, range: "89-103", label: "Actinides" },
      ].map(({ row, range, label }) => {
        const { x, y } = ptBox(row, 3);
        return (
          <g key={row}>
            <rect x={x + 2} y={y + 2} width={w} height={h} fill="#fff" stroke={INK} strokeWidth={1.5} />
            <text x={x + 6} y={y + 17} fontSize={13}>
              {range}
            </text>
            <FitText x={x + PT.cell / 2} y={y + 58} text={label} size={11} max={w - 6} />
          </g>
        );
      })}
    </svg>
  );
});

// -----------------------------------------------------------------------------
// Electronegativity: symbol and value; Lu and Lr in group 3, La–Yb and Ac–No below.

const EN = { cell: 72, left: 16, top: 80, split: 34, fGap: 40 };

function enBox(row: number, col: number) {
  const fRow = row > 7;
  const c = fRow ? col + 2 : col; // f-block rows start under group 3
  const x = EN.left + (c - 1) * EN.cell + (c >= 3 ? EN.split : 0);
  const y = EN.top + (row - 1) * EN.cell + (fRow ? EN.fGap : 0);
  return { x, y };
}

const Electronegativity = memo(function Electronegativity() {
  const { width, height } = SHEET_VIEWS.electronegativity;
  // "*" marks the lanthanides, "**" (stacked) the actinides, as printed.
  const star = (row: number, count: 1 | 2) => {
    const { x, y } = enBox(row, row > 7 ? 1 : 3);
    const ys = count === 1 ? [y + EN.cell / 2 + 12] : [y + EN.cell / 2 + 2, y + EN.cell / 2 + 22];
    return ys.map((ty) => (
      <text key={ty} x={x - EN.split / 2} y={ty} fontSize={26} fontWeight={700} textAnchor="middle">
        *
      </text>
    ));
  };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} fill={INK}>
      <rect width="100%" height="100%" fill="#fff" />
      <text x={width / 2} y={50} fontSize={36} fontWeight={700} textAnchor="middle">
        Electronegativity
      </text>
      {ELEMENTS.map((e) => {
        const { row, col } = positionOf(e.z, true);
        const { x, y } = enBox(row, col);
        return (
          <g key={e.z}>
            <rect x={x + 1.5} y={y + 1.5} width={EN.cell - 3} height={EN.cell - 3} fill="#fff" stroke={INK} strokeWidth={2} />
            <text x={x + EN.cell / 2} y={y + 38} fontSize={27} fontWeight={700} textAnchor="middle">
              {e.symbol}
            </text>
            <text x={x + EN.cell / 2} y={y + 60} fontSize={14} fontWeight={600} textAnchor="middle">
              {electronegativityOf(e.symbol)}
            </text>
          </g>
        );
      })}
      {star(6, 1)}
      {star(7, 2)}
      {star(8, 1)}
      {star(9, 2)}
    </svg>
  );
});

// -----------------------------------------------------------------------------
// Polyatomic ions: a three-column table.

const IONS_LAYOUT = { left: 20, top: 80, row: 36, cols: [190, 130, 100] };

function Formula({ formula, x, y, size }: { formula: string; x: number; y: number; size: number }) {
  // Explicit offsets rather than baseline-shift, which browsers draw differently.
  const offset = { base: 0, sub: size * 0.3, super: -size * 0.45 };
  const parts = formulaParts(formula);
  return (
    <text x={x} y={y} fontSize={size}>
      {parts.map((p, i) => {
        // dy is relative to the previous run's offset.
        const dy = offset[p.shift] - (i > 0 ? offset[parts[i - 1].shift] : 0);
        return (
          <tspan key={i} dy={dy} fontSize={p.shift === "base" ? size : size * 0.7}>
            {p.text}
          </tspan>
        );
      })}
    </text>
  );
}

const PolyatomicIons = memo(function PolyatomicIons() {
  const { width, height } = SHEET_VIEWS["polyatomic-ions"];
  const { left, top, row, cols } = IONS_LAYOUT;
  const total = cols.reduce((a, b) => a + b, 0);
  const xs = cols.map((_, i) => left + cols.slice(0, i).reduce((a, b) => a + b, 0));
  const rows = IONS.length + 1;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} fill={INK}>
      <rect width="100%" height="100%" fill="#fff" />
      <text x={width / 2} y={46} fontSize={28} fontWeight={700} textAnchor="middle">
        Common Polyatomic Ions
      </text>
      <rect x={left} y={top} width={total} height={row} fill="#f3f3f3" />
      {["Name", "Formula", "Charge"].map((h, i) => (
        <text key={h} x={xs[i] + cols[i] / 2} y={top + 23} fontSize={16} fontWeight={700} textAnchor="middle">
          {h}
        </text>
      ))}
      {IONS.map((ion, i) => {
        const y = top + (i + 1) * row + 24;
        return (
          <g key={ion.name}>
            <text x={xs[0] + 12} y={y} fontSize={16}>
              {ion.name}
            </text>
            <Formula formula={ion.formula} x={xs[1] + 12} y={y} size={16} />
            <text x={xs[2] + 12} y={y} fontSize={16}>
              {ion.charge}
            </text>
          </g>
        );
      })}
      <g fill="none" stroke={INK} strokeWidth={1.2}>
        <rect x={left} y={top} width={total} height={rows * row} />
        {Array.from({ length: rows - 1 }, (_, i) => (
          <line key={i} x1={left} x2={left + total} y1={top + (i + 1) * row} y2={top + (i + 1) * row} />
        ))}
        {xs.slice(1).map((x) => (
          <line key={x} x1={x} x2={x} y1={top} y2={top + rows * row} />
        ))}
      </g>
    </svg>
  );
});

// -----------------------------------------------------------------------------
// Activity series: metals on the left, a double arrow, halogens top right.

const ACT = { row: 33, top: 90 };

function SeriesBox({ entries, x, y, width }: { entries: SeriesEntry[]; x: number; y: number; width: number }) {
  return (
    <g>
      <rect x={x} y={y} width={width} height={entries.length * ACT.row + 14} fill="#fff" stroke={INK} strokeWidth={1.5} />
      {entries.map((e, i) => {
        const ty = y + 28 + i * ACT.row;
        return (
          <g key={e.symbol}>
            <text x={x + 52} y={ty} fontSize={17} fontWeight={700} textAnchor="end">
              {e.symbol}
            </text>
            <text x={x + 68} y={ty} fontSize={17}>
              {e.name}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const ActivitySeries = memo(function ActivitySeries() {
  const { width, height } = SHEET_VIEWS["activity-series"];
  const bottom = ACT.top + METALS.length * ACT.row + 14;
  const ax = 420;
  const head = 48;
  const shaft = 18;
  const top = ACT.top + 22;
  const end = bottom - 22;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} fill={INK}>
      <rect width="100%" height="100%" fill="#fff" />
      <text x={width / 2} y={50} fontSize={28} fontWeight={700} textAnchor="middle">
        Activity Series
      </text>
      <SeriesBox entries={METALS} x={40} y={ACT.top} width={170} />
      <SeriesBox entries={HALOGENS} x={620} y={ACT.top} width={140} />
      <text x={ax} y={ACT.top + 10} fontSize={16} fontWeight={700} textAnchor="middle">
        {MOST_REACTIVE}
      </text>
      <path
        d={`M ${ax} ${top} L ${ax + head / 2 + 15} ${top + head} L ${ax + shaft} ${top + head} L ${ax + shaft} ${end - head}
            L ${ax + head / 2 + 15} ${end - head} L ${ax} ${end} L ${ax - head / 2 - 15} ${end - head} L ${ax - shaft} ${end - head}
            L ${ax - shaft} ${top + head} L ${ax - head / 2 - 15} ${top + head} Z`}
      />
      <text x={ax} y={bottom + 4} fontSize={16} fontWeight={700} textAnchor="middle">
        {LEAST_REACTIVE}
      </text>
    </svg>
  );
});

// -----------------------------------------------------------------------------
// Solubility chart: dark blue frame, rotated anion headings, legend below.

const SOL = { frame: "#1d3f94", line: "#1c2f66", label: "#e8ecf5", left: 14, labelW: 236, cell: 49, header: 150, top: 54, row: 33 };

const Solubility = memo(function Solubility() {
  const { width, height } = SHEET_VIEWS.solubility;
  const { left, labelW, cell, header, top, row } = SOL;
  const gridX = left + labelW;
  const gridY = top + header;
  const gridW = ANIONS.length * cell;
  const gridH = SOLUBILITY.length * row;
  return (
    <svg viewBox={`0 0 ${width} ${height}`}>
      <rect width={width} height={height} rx={18} fill={SOL.frame} />
      <text x={width / 2} y={40} fontSize={34} fontWeight={800} fill="#fff" textAnchor="middle" letterSpacing={1}>
        SOLUBILITY CHART
      </text>
      <rect x={left} y={top} width={labelW + gridW} height={header + gridH} rx={12} fill="#fff" />
      <rect x={left} y={top} width={labelW} height={header} fill={SOL.label} />
      {ANIONS.map((a, i) => (
        <text
          key={a}
          transform={`translate(${gridX + i * cell + cell / 2 + 7} ${gridY - 10}) rotate(-90)`}
          fontSize={20}
          fill={INK}
        >
          {a}
        </text>
      ))}
      {SOLUBILITY.map((r, i) => {
        const y = gridY + i * row;
        return (
          <g key={r.cation}>
            <rect x={left} y={y} width={labelW} height={row} fill={SOL.label} />
            <text x={left + 12} y={y + 24} fontSize={20} fontWeight={600} fill={INK}>
              {r.cation}
            </text>
            {r.cells.map((c, j) => (
              <text key={j} x={gridX + j * cell + cell / 2} y={y + 24} fontSize={21} fontWeight={600} fill={INK} textAnchor="middle">
                {c}
              </text>
            ))}
          </g>
        );
      })}
      <g stroke={SOL.line} strokeWidth={2}>
        {Array.from({ length: ANIONS.length + 1 }, (_, i) => (
          <line key={`c${i}`} x1={gridX + i * cell} x2={gridX + i * cell} y1={top + 4} y2={gridY + gridH} />
        ))}
        {Array.from({ length: SOLUBILITY.length + 1 }, (_, i) => (
          <line key={`r${i}`} x1={left} x2={gridX + gridW} y1={gridY + i * row} y2={gridY + i * row} />
        ))}
      </g>
      {LEGEND.map((l, i) => (
        <text key={l.code} x={gridX} y={gridY + gridH + 36 + i * 26} fontSize={21} fontWeight={700} fill="#fff">
          {l.code} = {l.meaning}
        </text>
      ))}
    </svg>
  );
});

// -----------------------------------------------------------------------------

export const SHEET_VIEWS: Record<SheetId, SheetView> = {
  "periodic-table": { width: PT.left * 2 + 18 * PT.cell, height: PT.top + 9 * PT.height + PT.fGap + 16, Sheet: PeriodicTable },
  electronegativity: { width: EN.left * 2 + 18 * EN.cell + EN.split, height: EN.top + 9 * EN.cell + EN.fGap + 16, Sheet: Electronegativity },
  "polyatomic-ions": {
    width: IONS_LAYOUT.left * 2 + IONS_LAYOUT.cols.reduce((a, b) => a + b, 0),
    height: IONS_LAYOUT.top + (IONS.length + 1) * IONS_LAYOUT.row + 20,
    Sheet: PolyatomicIons,
  },
  "activity-series": { width: 800, height: ACT.top + METALS.length * ACT.row + 14 + 30, Sheet: ActivitySeries },
  solubility: {
    width: SOL.left * 2 + SOL.labelW + ANIONS.length * SOL.cell,
    height: SOL.top + SOL.header + SOLUBILITY.length * SOL.row + 36 + LEGEND.length * 26 + 6,
    Sheet: Solubility,
  },
};

/**
 * Where a clickable value's box is on its drawn sheet, in the sheet's own
 * units (lib/reference-sheets/values.ts): the whole element box, so it's an
 * easy target. Null for a sheet without values.
 */
export function valueBox(sheet: SheetId, cell: ValueCell): { x: number; y: number; w: number; h: number } | null {
  // The cell's column is as drawn; the layout functions take the f-block's own column.
  const col = cell.row > 7 ? cell.col - 2 : cell.col;
  if (sheet === "periodic-table") {
    const { x, y } = ptBox(cell.row, col);
    return { x: x + 2, y: y + 2, w: PT.cell - 4, h: PT.height - 4 };
  }
  if (sheet === "electronegativity") {
    const { x, y } = enBox(cell.row, col);
    return { x: x + 1.5, y: y + 1.5, w: EN.cell - 3, h: EN.cell - 3 };
  }
  return null;
}
