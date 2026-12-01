"use client";

import { useId } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { formatReading } from "@/lib/labs/titration/burette";
import { BURETTE_CAPACITY_ML, DROP_ML } from "@/lib/labs/titration/constants";
import { INDICATORS, type IndicatorId } from "@/lib/labs/titration/indicators";
import type { Quality } from "./quality";

// The ?dev=1 test panel for the 3D prototype: the same controls as the 2D
// bench's panel (kept separate so the 2D bench stays untouched), plus the
// frame rate and quality level.

export type IndicatorChoice = IndicatorId | "none";

export function TestPanel({ fpsRef, ...props }: {
  baseML: number;
  onBaseML: (mL: number) => void;
  indicator: IndicatorChoice;
  onIndicator: (i: IndicatorChoice) => void;
  concentrationText: string;
  onConcentrationText: (s: string) => void;
  concentrationValid: boolean;
  readingML: number;
  pH: number;
  landedML: number;
  quality: Quality;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  gloved: boolean;
  onGloved: (on: boolean) => void;
}) {
  const ids = useId();
  return (
    <section
      aria-label="Test panel"
      data-testid="dev-panel"
      className="flex flex-wrap items-end gap-x-5 gap-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm"
    >
      <p className="w-full text-xs font-semibold tracking-wide text-amber-800 uppercase">Test panel (temporary)</p>
      <div className="min-w-56 flex-1">
        <label htmlFor={`${ids}-naoh`} className="block font-medium text-slate-700">
          Jump to NaOH added: <span className="font-mono">{formatReading(props.baseML)} mL</span>
        </label>
        <input
          id={`${ids}-naoh`}
          type="range"
          min={0}
          max={BURETTE_CAPACITY_ML}
          step={DROP_ML}
          value={props.baseML}
          onChange={(e) => props.onBaseML(Number((Math.round(Number(e.target.value) / DROP_ML) * DROP_ML).toFixed(2)))}
          aria-valuetext={`${formatReading(props.baseML)} mL`}
          className="mt-2 block w-full accent-brand-600"
          data-testid="naoh-slider"
        />
      </div>
      <div>
        <label htmlFor={`${ids}-indicator`} className="block font-medium text-slate-700">
          Indicator
        </label>
        <select
          id={`${ids}-indicator`}
          value={props.indicator}
          onChange={(e) => props.onIndicator(e.target.value as IndicatorChoice)}
          className={`${inputClass} w-44`}
          data-testid="indicator-select"
        >
          <option value="none">None</option>
          {Object.values(INDICATORS).map((ind) => (
            <option key={ind.id} value={ind.id}>
              {ind.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${ids}-hcl`} className="block font-medium text-slate-700">
          HCl (M)
        </label>
        <input
          id={`${ids}-hcl`}
          type="number"
          inputMode="decimal"
          min={0.001}
          max={1}
          step={0.001}
          value={props.concentrationText}
          onChange={(e) => props.onConcentrationText(e.target.value)}
          aria-invalid={!props.concentrationValid}
          className={`${inputClass} w-28`}
          data-testid="hcl-input"
        />
      </div>
      <label className="flex items-center gap-2 pb-2.5 font-medium text-slate-700">
        <input
          type="checkbox"
          checked={props.gloved}
          onChange={(e) => props.onGloved(e.target.checked)}
          className="size-4 accent-brand-600"
          data-testid="gloves-toggle"
        />
        Gloves
      </label>
      <dl className="flex gap-5 pb-2 font-mono" aria-live="polite">
        <div>
          <dt className="font-sans text-xs text-slate-500">Burette reading</dt>
          <dd className="text-base font-semibold text-slate-900" data-testid="dev-reading">
            {formatReading(props.readingML)} mL
          </dd>
        </div>
        <div>
          <dt className="font-sans text-xs text-slate-500">In flask</dt>
          <dd className="text-base font-semibold text-slate-900" data-testid="dev-landed">
            {formatReading(props.landedML)} mL
          </dd>
        </div>
        <div>
          <dt className="font-sans text-xs text-slate-500">pH</dt>
          <dd className="text-base font-semibold text-slate-900" data-testid="dev-ph">
            {props.pH.toFixed(2)}
          </dd>
        </div>
        <div>
          <dt className="font-sans text-xs text-slate-500">FPS · quality</dt>
          <dd className="text-base font-semibold text-slate-900">
            <span ref={fpsRef} data-testid="dev-fps">
              –
            </span>{" "}
            · <span data-testid="dev-quality">{props.quality}</span>
          </dd>
        </div>
      </dl>
      {!props.concentrationValid && (
        <p className="w-full text-xs text-red-700" role="alert">
          Enter an HCl concentration between 0.001 and 1. Using 0.100 M until then.
        </p>
      )}
    </section>
  );
}
