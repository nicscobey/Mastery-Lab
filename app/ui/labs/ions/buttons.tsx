"use client";

import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { FREE_BOTTLES, SOLUTIONS, SOLUTION_IDS, type SolutionId } from "@/lib/labs/ions/chem";
import { onStage, type StageAction } from "@/lib/labs/ions/stage";
import { bottlesOut, type IonsApi } from "./scene";

// Everything the bench can do, as buttons, so nothing has to be done by
// clicking a small 3D thing. Only what works right now shows.

export const hasButtons = (api: IonsApi) => !api.guided || api.need !== null;

const ring = "ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500";
const tab = (on: boolean) => `min-h-9 rounded-lg px-2.5 text-sm font-semibold ${ring} ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`;

export function IonsButtons({ api, act, also }: { api: IonsApi; act: (a: StageAction) => void; also?: React.ReactNode }) {
  const { guided } = api;
  const { stage } = api.bench;
  const bottles = guided ? bottlesOut(api) : FREE_BOTTLES;
  return (
    <div className="space-y-2">
      {!guided && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-slate-200 pb-2">
          <button type="button" aria-pressed={stage.kind === "well"} onClick={() => stage.kind !== "well" && act({ type: "show", stage: onStage.well() })} className={tab(stage.kind === "well")} data-testid="free-well">
            Mix two solutions
          </button>
          <button type="button" aria-pressed={stage.kind === "crystal"} onClick={() => stage.kind !== "crystal" && act({ type: "show", stage: onStage.crystal("NaCl") })} className={tab(stage.kind === "crystal")} data-testid="free-crystal">
            Dissolve a crystal
          </button>
          {stage.kind === "crystal" && (
            <select aria-label="Crystal" className="min-h-9 rounded-lg border border-slate-400 bg-white px-2 text-sm font-medium text-slate-900" value={stage.id} onChange={(e) => act({ type: "show", stage: onStage.crystal(e.target.value as SolutionId) })} data-testid="free-crystal-id">
              {SOLUTION_IDS.map((id) => (
                <option key={id} value={id}>
                  {SOLUTIONS[id].formula}, {SOLUTIONS[id].name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {stage.kind === "crystal" ? (
        <div className="flex items-center justify-center gap-2">
          <button type="button" role="switch" aria-checked={stage.dissolved} onClick={() => act({ type: "dissolve" })} className={stage.dissolved ? smallSecondaryButtonClass : primaryButtonClass} data-testid="dissolve">
            {stage.dissolved ? "Take the water away" : "Add water"}
          </button>
          {also}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Add two drops">
          <span className="text-xs font-semibold text-slate-700">Add two drops:</span>
          {bottles.map((id) => {
            const inIt = stage.drops.length === 1 && stage.drops[0] === id;
            return (
              <button key={id} type="button" title={SOLUTIONS[id].name} aria-label={`${SOLUTIONS[id].formula}, ${SOLUTIONS[id].name}${inIt ? ", already in the well" : ""}`} onClick={() => act({ type: "drop", id })} className={tab(inIt)} data-testid={`drop-${id}`}>
                {SOLUTIONS[id].formula}
              </button>
            );
          })}
          {also}
        </div>
      )}
    </div>
  );
}
