"use client";

import { FREE_HALOGENS, FREE_METALS, SOLUTIONS, SOLUTION_IDS, alone, cap, elementOf, forHalogens, pairKey, type SolutionId } from "@/lib/labs/metals/chem";
import type { StageAction } from "@/lib/labs/metals/stage";
import { beakersOut, itemsOut, type MetalsApi } from "./scene";

// Everything the bench can do, as buttons, so nothing has to be done by
// clicking a small 3D thing. Only what works right now shows.

export const hasButtons = (api: MetalsApi) => !api.guided || api.need !== null;

const ring = "ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500";
const tab = (on: boolean) => `min-h-9 rounded-lg px-2.5 text-sm font-semibold ${ring} ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`;
const FOR_METALS = SOLUTION_IDS.filter((s) => !forHalogens(s));
const FOR_HALOGENS = SOLUTION_IDS.filter(forHalogens);

export function MetalsButtons({ api, act, also }: { api: MetalsApi; act: (a: StageAction) => void; also?: React.ReactNode }) {
  const { guided } = api;
  const { stage, tried } = api.bench;
  const beakers = beakersOut(api);
  const halogens = forHalogens(stage.solution);
  const items = guided ? itemsOut(api) : halogens ? FREE_HALOGENS : FREE_METALS;
  const options = (ids: readonly SolutionId[]) =>
    ids.map((id) => (
      <option key={id} value={id}>
        {SOLUTIONS[id].formula}, {SOLUTIONS[id].name}
      </option>
    ));
  return (
    <div className="space-y-2">
      {(!guided || beakers.length > 1) && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-slate-200 pb-2" role="group" aria-label="Beaker">
          <span className="text-xs font-semibold text-slate-700">Beaker:</span>
          {guided ? (
            beakers.map((id) => (
              <button key={id} type="button" aria-pressed={stage.solution === id} title={SOLUTIONS[id].name} onClick={() => stage.solution !== id && act({ type: "beaker", id })} className={tab(stage.solution === id)} data-testid={`beaker-${id}`}>
                {SOLUTIONS[id].formula}
              </button>
            ))
          ) : (
            <select aria-label="Solution in the beaker" className="min-h-9 max-w-full rounded-lg border border-slate-400 bg-white px-2 text-sm font-medium text-slate-900" value={stage.solution} onChange={(e) => act({ type: "beaker", id: e.target.value as SolutionId })} data-testid="free-solution">
              <optgroup label="For metals">{options(FOR_METALS)}</optgroup>
              <optgroup label="For halogens">{options(FOR_HALOGENS)}</optgroup>
            </select>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label={halogens ? "Add a halogen" : "Put in a metal strip"}>
        <span className="text-xs font-semibold text-slate-700">{halogens ? "Add:" : "Put in:"}</span>
        {items.map((id) => {
          const inIt = stage.element === id;
          const tested = api.need?.to === "grid" && tried.includes(pairKey(id, stage.solution));
          return (
            <button key={id} type="button" aria-label={`${cap(elementOf(id).name)}, ${alone(id)}${inIt ? ", in the beaker now" : tested ? ", tested in this beaker" : ""}`} onClick={() => act({ type: "dip", id })} className={tab(inIt)} data-testid={`dip-${id}`}>
              {guided ? `${cap(elementOf(id).name)}, ${alone(id)}` : alone(id)}
              {tested && " ✓"}
            </button>
          );
        })}
        {also}
      </div>
    </div>
  );
}
