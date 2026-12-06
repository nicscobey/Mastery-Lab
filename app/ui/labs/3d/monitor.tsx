"use client";

import { Html, RoundedBox } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { formatReading } from "@/lib/labs/titration/burette";
import { trialVolumeML, type TrialData } from "@/lib/labs/titration/attempt";
import { usePick } from "./pick";

// A lab computer on the bench showing the results table. The table is real
// HTML placed on the screen (crisp text, keyboard-usable). Columns: Rough,
// then trials 1–3 (attempt-record trials 1–4; the first is the rough one).

export const MONITOR = {
  position: new THREE.Vector3(0.6, 0, -0.24),
  rotationY: -0.36,
  screenW: 0.5,
  screenH: 0.29,
  screenY: 0.3,
};

const HTML_W = 760; // CSS px across the screen
const HTML_H = Math.round((HTML_W * MONITOR.screenH) / MONITOR.screenW);
// drei's <Html transform> renders 40 CSS px per world unit at scale 1.
const HTML_SCALE = MONITOR.screenW / (HTML_W / 40);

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
  const { screenW, screenH, screenY } = MONITOR;
  const body = useRef<THREE.Group>(null);
  const pick = usePick("computer", body);
  return (
    <group position={MONITOR.position} rotation={[0, MONITOR.rotationY, 0]}>
      {/* Stand */}
      <RoundedBox args={[0.22, 0.01, 0.17]} radius={0.004} position={[0, 0.005, 0.01]} castShadow receiveShadow>
        <meshStandardMaterial color="#2a2d31" roughness={0.45} metalness={0.4} />
      </RoundedBox>
      <RoundedBox args={[0.05, 0.16, 0.018]} radius={0.006} position={[0, 0.09, -0.04]} rotation={[-0.08, 0, 0]} castShadow>
        <meshStandardMaterial color="#2f3337" roughness={0.4} metalness={0.5} />
      </RoundedBox>
      {/* Body and thin bezel */}
      <group
        ref={body}
        position={[0, screenY, -0.02]}
        {...pick}
      >
        <RoundedBox args={[screenW + 0.016, screenH + 0.03, 0.022]} radius={0.006} castShadow>
          <meshStandardMaterial color="#1b1d20" roughness={0.35} metalness={0.3} />
        </RoundedBox>
        <mesh position={[0, 0, 0.0112]}>
          <planeGeometry args={[screenW, screenH]} />
          <meshStandardMaterial color="#0b1220" emissive="#0b1220" roughness={0.2} />
        </mesh>
        <mesh position={[0, -screenH / 2 - 0.009, 0.0113]}>
          <circleGeometry args={[0.0018, 12]} />
          <meshBasicMaterial color="#7ce0a2" toneMapped={false} />
        </mesh>
        {show ? (
          <Html transform position={[0, 0, 0.0116]} scale={HTML_SCALE} zIndexRange={[20, 0]}>
            <ResultsScreen {...results} />
          </Html>
        ) : (
          <ScreenImage trials={results.trials} calculated={results.calculated} />
        )}
      </group>
    </group>
  );
}

/**
 * The same table drawn into a texture, for views other than the computer
 * (the live HTML version always draws above the 3D scene, so it's only used
 * when looking straight at the screen).
 */
function ScreenImage({ trials, calculated }: { trials: TrialData[]; calculated: number[] }) {
  const tex = useMemo(() => {
    const w = 2048;
    const h = Math.round((w * MONITOR.screenH) / MONITOR.screenW);
    const s = w / 1024; // drawn at 2× for a sharper screen from the bench
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.scale(s, s);
    const W = w / s;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, h / s);
    ctx.fillStyle = "#003260";
    ctx.fillRect(0, 0, W, 64);
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 30px ui-sans-serif, system-ui, Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("Titration results", 28, 33);
    const x0 = 28;
    const labelW = 330;
    const colW = (W - 56 - labelW) / COLUMNS.length;
    const rowH = 58;
    const y0 = 96;
    const rows = ["Trial", "Initial burette reading (mL)", "Final burette reading (mL)", "Titre (mL)"];
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    rows.forEach((label, r) => {
      const y = y0 + r * rowH;
      ctx.fillStyle = r === 0 ? "#f1f5f9" : "#f8fafc";
      ctx.fillRect(x0, y, labelW, rowH);
      ctx.strokeRect(x0, y, labelW, rowH);
      ctx.fillStyle = "#0f172a";
      ctx.font = `${r === 0 ? 600 : 500} 22px ui-sans-serif, system-ui, Arial, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(label, x0 + 12, y + rowH / 2);
      COLUMNS.forEach((col, ci) => {
        const x = x0 + labelW + ci * colW;
        if (r === 0) {
          ctx.fillStyle = "#fffbeb";
          ctx.fillRect(x, y, colW, rowH);
        }
        ctx.strokeRect(x, y, colW, rowH);
        const t = trials.find((tr) => tr.trial === ci + 1);
        let text = r === 0 ? col : "";
        if (t && r === 1 && t.initialReadingML !== null) text = formatReading(t.initialReadingML);
        if (t && r === 2 && t.finalReadingML !== null) text = formatReading(t.finalReadingML);
        if (t && r === 3 && calculated.includes(ci + 1)) text = formatReading(trialVolumeML(t) ?? 0);
        ctx.fillStyle = r === 3 ? "#002a52" : "#0f172a";
        ctx.font = `${r === 0 || r === 3 ? 600 : 500} 24px ui-monospace, Menlo, monospace`;
        ctx.textAlign = "center";
        ctx.fillText(text, x + colW / 2, y + rowH / 2);
      });
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
    return t;
  }, [trials, calculated]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[0, 0, 0.0114]}>
      <planeGeometry args={[MONITOR.screenW, MONITOR.screenH]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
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
  const rows: { label: string; field: CellField | "titre" }[] = [
    { label: "Initial burette reading (mL)", field: "initialReadingML" },
    { label: "Final burette reading (mL)", field: "finalReadingML" },
    { label: "Titre (mL)", field: "titre" },
  ];
  return (
    <div
      style={{ width: HTML_W, height: HTML_H }}
      className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none"
      data-testid="results-screen"
    >
      <div className="flex items-center justify-between bg-brand-600 px-5 py-2.5 text-white">
        <p className="text-lg font-semibold tracking-wide">Titration results</p>
        <p className="text-sm text-brand-100">NaOH 0.100 M · HCl 25.00 mL</p>
      </div>
      <div className="flex-1 px-5 pt-4">
        <table className="w-full table-fixed border-collapse text-[15px]">
          <thead>
            <tr>
              <th className="w-[38%] border border-slate-300 bg-slate-100 px-2 py-1.5 text-left font-semibold">Trial</th>
              {COLUMNS.map((c) => (
                <th key={c} className="border border-slate-300 bg-amber-50 px-2 py-1.5 text-center font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.field}>
                <th scope="row" className="border border-slate-300 bg-slate-50 px-2 py-2 text-left font-medium">
                  {row.label}
                </th>
                {COLUMNS.map((_, column) => {
                  const t = trial(column);
                  if (row.field === "titre") {
                    const v = t && calculated.includes(column + 1) ? trialVolumeML(t) : null;
                    return (
                      <td key={column} className="border border-slate-300 px-2 py-2 text-center font-mono font-semibold text-brand-700" data-testid={`titre-${column}`}>
                        {v === null ? "" : formatReading(v)}
                      </td>
                    );
                  }
                  const field = row.field;
                  const value = t?.[field] ?? null;
                  const isSelected = selected?.column === column && selected.field === field;
                  return (
                    <td key={column} className="border border-slate-300 p-0">
                      <button
                        type="button"
                        onClick={() => onSelect({ column, field })}
                        aria-pressed={isSelected}
                        aria-label={`${cellLabel({ column, field })}${value === null ? ", empty" : `, ${formatReading(value)}`}`}
                        className={`block h-10 w-full font-mono ${
                          isSelected ? "bg-brand-100 ring-2 ring-brand-500 ring-inset" : "hover:bg-slate-50"
                        }`}
                        data-testid={`cell-${column}-${field === "initialReadingML" ? "initial" : "final"}`}
                      >
                        {value === null ? (isSelected ? <span className="text-brand-500">●</span> : "") : formatReading(value)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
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
