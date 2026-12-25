"use client";

import { useEffect, useMemo } from "react";
import type { Row } from "@/lib/labs/density/model";
import { DataTable } from "../notebook/data-table";
import { SAMPLE_DISH } from "../equipment/sample-dish/index";
import { LabMonitor, SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";
import { labelTexture } from "../shell/stage/textures";
import { SAMPLE_GAP, SPOTS } from "./bench-layout";

// What stands on density's bench besides its equipment: the numbers in front
// of the samples, the small sink, and the room's computer with the readings.

/** A sign in front of the dish, tilted toward the student: 1, 2, 3, each in front of its sample. */
export function SampleSign() {
  return (
    <group position={[SPOTS.dish.x, 0.011, SPOTS.dish.z + SAMPLE_DISH.r + 0.016]} rotation={[-0.7, 0, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.136, 0.028, 0.003]} />
        <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <SignNumber key={i} i={i} />
      ))}
    </group>
  );
}

function SignNumber({ i }: { i: number }) {
  const tex = useMemo(() => labelTexture([{ text: String(i + 1), size: 190, weight: 800, color: "#003260" }], { width: 240, height: 200 }), [i]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[(i - 1) * SAMPLE_GAP, 0, 0.0017]}>
      <planeGeometry args={[0.03, 0.025]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  );
}

/** A round cup sink set into the bench, where the cylinder is poured out. */
export function CupSink() {
  return (
    <group position={SPOTS.sink}>
      <mesh position={[0, 0.0012, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[0.052, 40]} />
        <meshStandardMaterial color="#23272b" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.0016, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.012, 24]} />
        <meshStandardMaterial color="#08090a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <torusGeometry args={[0.055, 0.005, 12, 48]} />
        <meshStandardMaterial color="#c3c8cc" roughness={0.3} metalness={0.8} />
      </mesh>
    </group>
  );
}

export type RowId = "massG" | "initialML" | "finalML";
const COLUMNS = ["1", "2", "3"] as const;
const ROWS: { id: RowId; label: string }[] = [
  { id: "massG", label: "Mass (g)" },
  { id: "initialML", label: "Initial volume (mL)" },
  { id: "finalML", label: "Final volume (mL)" },
];
const written = (rows: Row[], id: RowId, n: number) => {
  const v = rows[n][id];
  return v === null ? null : v.toFixed(id === "massG" ? 2 : 1);
};

/** The readings, as a table to look at (they're typed beside the balance and the cylinder): in the notebook, and on the computer. */
export function ReadingsTable({ rows, where }: { rows: Row[]; where: "notebook" | "computer" }) {
  return (
    <DataTable<RowId>
      corner="Sample"
      columns={COLUMNS}
      rows={ROWS.map((r) => ({ ...r, computed: true }))}
      value={(c) => written(rows, c.row, c.column)}
      selected={null}
      onSelect={() => {}}
      cellLabel={(c) => `Sample ${c.column + 1} ${c.row === "massG" ? "mass" : c.row === "initialML" ? "initial volume" : "final volume"}`}
      testId={(c) => `${where === "computer" ? "screen" : "cell"}-${c.row}-${c.column + 1}`}
    />
  );
}

/** The room's computer, showing the readings so far. */
export function DensityMonitor({ live, rows }: { live: boolean; rows: Row[] }) {
  const table: ScreenTable = {
    title: "Density results",
    corner: "Sample",
    columns: COLUMNS,
    rows: ROWS.map((r) => ({ label: r.label, values: COLUMNS.map((_, n) => written(rows, r.id, n) ?? "") })),
  };
  return (
    <LabMonitor live={live} table={table}>
      <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
        <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">Density results</p>
        <div className="flex-1 px-5 pt-4">
          <ReadingsTable rows={rows} where="computer" />
          <p className="mt-4 text-sm text-slate-600">Readings go in where you take them: click the balance or the cylinder, and a box opens beside it.</p>
          <p className="mt-1 text-sm text-slate-600">Calculations and questions are in the notebook (N).</p>
        </div>
      </div>
    </LabMonitor>
  );
}
