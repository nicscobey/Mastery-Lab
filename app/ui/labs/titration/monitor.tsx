"use client";

import { useEffect, useRef, useState } from "react";
import { formatReading } from "@/lib/labs/titration/burette";
import { trialVolumeML, type TrialData } from "@/lib/labs/titration/attempt";
import { DataTable, type DataCell, type DataRow } from "../notebook/data-table";
import { LabMonitor, SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";

// Titration's results table on the room's computer (shell/monitor.tsx). Columns: Rough,
// then trials 1–3 (attempt-record trials 1–4; the first is the rough one).

export const COLUMNS = ["Rough", "1", "2", "3"] as const;
export type CellField = "initialReadingML" | "finalReadingML";
export type Cell = { column: number; field: CellField };

export type ResultsProps = {
  trials: TrialData[];
  calculated: number[];
  selected: Cell | null;
  onSelect: (cell: Cell) => void;
  /** The reading the student typed for the selected cell; false if it wasn't recorded (so the entry stays to fix). */
  onRecord: (typedML: number) => boolean;
  onCalculate: () => void;
  /** Show the mean of the concordant titres (free play only: in guided mode the student works it out on the results sheet). */
  showMean: boolean;
};

/** Mean of the precise titres that agree within 0.10 mL (concordant), or null. */
export function concordantMean(trials: TrialData[], calculated: number[]): number | null {
  const titres = trials
    .filter((t) => !t.rough && calculated.includes(t.trial))
    .map(trialVolumeML)
    .filter((v): v is number => v !== null);
  let best: number[] = [];
  for (const a of titres) {
    const group = titres.filter((b) => Math.abs(a - b) <= 0.1 + 1e-9);
    if (group.length > best.length) best = group;
  }
  if (best.length < 2) return null;
  return best.reduce((s, v) => s + v, 0) / best.length;
}

export function Monitor({ show, results }: { show: boolean; results: ResultsProps }) {
  const { trials, calculated } = results;
  const cells = (text: (t: TrialData, trial: number) => string) =>
    COLUMNS.map((_, i) => {
      const t = trials.find((tr) => tr.trial === i + 1);
      return t ? text(t, i + 1) : "";
    });
  const table: ScreenTable = {
    title: "Titration results",
    corner: "Trial",
    columns: COLUMNS,
    rows: [
      { label: "Initial burette reading (mL)", values: cells((t) => (t.initialReadingML === null ? "" : formatReading(t.initialReadingML))) },
      { label: "Final burette reading (mL)", values: cells((t) => (t.finalReadingML === null ? "" : formatReading(t.finalReadingML))) },
      { label: "Titre (mL)", values: cells((t, n) => (calculated.includes(n) ? formatReading(trialVolumeML(t) ?? 0) : "")), strong: true },
    ],
  };
  return (
    <LabMonitor live={show} table={table}>
      <ResultsScreen {...results} />
    </LabMonitor>
  );
}

/** A typed burette reading: a number from 0 to 50 with at most two decimals ("12.3", "12.35"). */
export function parseReading(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,2}(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 && v <= 50 ? v : null;
}

function ResultsScreen({ trials, calculated, selected, onSelect, onRecord, onCalculate, showMean }: ResultsProps) {
  const [entry, setEntry] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Selecting a cell puts the cursor in the reading box.
  useEffect(() => {
    if (selected) input.current?.focus({ preventScroll: true });
  }, [selected]);
  const submit = () => {
    if (!selected) return;
    if (entry.trim() === "") {
      setProblem("Type the reading in the box first, then press Record.");
      input.current?.focus();
      return;
    }
    const v = parseReading(entry);
    if (v === null) {
      setProblem("Type a reading from 0.00 to 50.00 mL, like 12.35");
      return;
    }
    setProblem(null);
    if (onRecord(v)) setEntry("");
  };
  const trial = (column: number) => trials.find((t) => t.trial === column + 1);
  const mean = concordantMean(trials, calculated);
  const cellLabel = (c: Cell) => `${COLUMNS[c.column]} ${c.field === "initialReadingML" ? "initial" : "final"} reading`;
  const rows: DataRow<CellField | "titre">[] = [
    { id: "initialReadingML", label: "Initial burette reading (mL)" },
    { id: "finalReadingML", label: "Final burette reading (mL)" },
    { id: "titre", label: "Titre (mL)", computed: true },
  ];
  const value = ({ row, column }: DataCell<CellField | "titre">) => {
    const t = trial(column);
    const v = row === "titre" ? (t && calculated.includes(column + 1) ? trialVolumeML(t) : null) : (t?.[row] ?? null);
    return v === null ? null : formatReading(v);
  };
  const asCell = ({ row, column }: DataCell<CellField | "titre">): Cell => ({ column, field: row as CellField });
  return (
    <div
      style={{ width: SCREEN_W, height: SCREEN_H }}
      className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none"
      data-testid="results-screen"
    >
      <div className="flex items-center justify-between bg-brand-600 px-5 py-2.5 text-white">
        <p className="text-lg font-semibold tracking-wide">Titration results</p>
        <p className="text-sm text-brand-100">NaOH 0.100 M · HCl 25.00 mL</p>
      </div>
      <div className="flex-1 px-5 pt-4">
        <DataTable
          corner="Trial"
          columns={COLUMNS}
          rows={rows}
          value={value}
          selected={selected && { row: selected.field, column: selected.column }}
          onSelect={(c) => onSelect(asCell(c))}
          cellLabel={(c) => cellLabel(asCell(c))}
          testId={({ row, column }) => (row === "titre" ? `titre-${column}` : `cell-${column}-${row === "initialReadingML" ? "initial" : "final"}`)}
        />
        {showMean && (
          <p className="mt-3 text-sm text-slate-600" data-testid="concordant-mean">
            Mean of concordant titres (within 0.10 mL):{" "}
            <span className="font-mono font-semibold text-slate-900">{mean === null ? "—" : `${mean.toFixed(2)} mL`}</span>
          </p>
        )}
      </div>
      <form
        className="flex items-center gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Reading
          <input
            ref={input}
            value={entry}
            onChange={(e) => {
              setEntry(e.target.value);
              setProblem(null);
            }}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            disabled={!selected}
            aria-label={selected ? `Reading for the ${cellLabel(selected)}, mL` : "Reading, mL"}
            aria-invalid={problem !== null}
            className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-[15px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 disabled:bg-slate-100"
            // Empty, Enter moves Salty on instead (salty-panel.tsx): it's the student's natural key here.
            data-enter-continues
            data-testid="reading-input"
          />
          mL
        </label>
        <button
          type="submit"
          disabled={!selected}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          data-testid="record"
        >
          Record
        </button>
        <button
          type="button"
          onClick={onCalculate}
          disabled={!selected}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50"
          data-testid="calculate"
        >
          = Calculate titre
        </button>
        <p className={`ml-auto text-xs ${problem ? "font-medium text-red-700" : "text-slate-500"}`} role={problem ? "alert" : undefined}>
          {problem ?? (selected ? `Selected: ${cellLabel(selected)}` : "Select a cell, then type the burette reading.")}
        </p>
      </form>
    </div>
  );
}
