"use client";

import { useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { TitrationScene } from "@/app/ui/labs/titration-scene";
import { dispense, fillBurette, formatReading, readBurette } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML, BURETTE_CAPACITY_ML, DROP_ML } from "@/lib/labs/titration/constants";
import { INDICATORS, indicatorColor, type IndicatorId, type RGBA } from "@/lib/labs/titration/indicators";
import { flaskPH } from "@/lib/labs/titration/ph";

// The titration bench wired to the chemistry engine. Static for now: the only
// controls are the temporary test panel, shown when the URL has ?dev=1 (in a
// development build or a teacher's Preview: lib/labs/access.ts).

type IndicatorChoice = IndicatorId | "none";

const DEFAULT_CONCENTRATION = "0.100";

/** Rounds to whole drops (0.05 mL) without floating-point drift. */
const toDrops = (mL: number) => Math.round(mL / DROP_ML) * DROP_ML;

/** A plain-language name for the flask's color. */
function colorName(choice: IndicatorChoice, color: RGBA | null): string {
  if (choice === "none" || !color) return "colorless";
  const ind = INDICATORS[choice];
  const first = ind.stops[0];
  const last = ind.stops[ind.stops.length - 1];
  const same = (a: RGBA, b: RGBA) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
  const names: Record<IndicatorId, [string, string, string]> = {
    phenolphthalein: ["colorless", "pale pink", "pink"],
    bromothymol_blue: ["yellow", "green", "blue"],
    methyl_orange: ["red", "orange", "yellow"],
  };
  const [low, mid, high] = names[choice];
  if (same(color, first)) return low;
  if (same(color, last)) return high;
  return mid;
}

export function TitrationBench({ devTools }: { devTools: boolean }) {
  const params = useSearchParams();
  const dev = devTools && params.get("dev") === "1";
  const [baseML, setBaseML] = useState(0);
  const [indicator, setIndicator] = useState<IndicatorChoice>("none");
  const [concentrationText, setConcentrationText] = useState(DEFAULT_CONCENTRATION);
  const ids = useId();

  const parsed = Number(concentrationText);
  const concentrationValid = concentrationText.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= 1;
  const concentration = concentrationValid ? parsed : Number(DEFAULT_CONCENTRATION);

  // Engine: burette → delivered volume → pH → indicator color.
  const { state: burette, deliveredML } = dispense(fillBurette(0), baseML);
  const reading = readBurette(burette);
  const pH = flaskPH({ acidConcentrationM: concentration, baseVolumeML: deliveredML });
  const color = indicator === "none" ? null : indicatorColor(indicator, pH);
  const flaskVolume = ANALYTE_VOLUME_ML + deliveredML;

  const description =
    `A lab bench with a ring stand holding a 50.00 mL burette of 0.100 M NaOH above a 250 mL Erlenmeyer flask on a white tile. ` +
    `The burette reads ${formatReading(reading)} mL. The flask holds ${flaskVolume.toFixed(2)} mL: 25.00 mL of hydrochloric acid` +
    `${deliveredML > 0 ? ` plus ${formatReading(deliveredML)} mL of NaOH` : ""}` +
    `${indicator === "none" ? ", with no indicator, and is colorless" : `, with ${INDICATORS[indicator].name.toLowerCase()}, and is ${colorName(indicator, color)}`}. ` +
    `A pH meter's probe is in the flask; it reads pH ${pH.toFixed(2)}. ` +
    `On the bench: a 0.100 M NaOH stock bottle, an Unknown HCl bottle, a 25.00 mL volumetric pipette, a wash bottle, ` +
    `and dropper bottles of phenolphthalein, bromothymol blue and methyl orange. A close-up shows the burette scale at the meniscus.`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {dev && (
        <section
          aria-label="Test panel"
          data-testid="dev-panel"
          className="flex flex-wrap items-end gap-x-5 gap-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm"
        >
          <p className="w-full text-xs font-semibold tracking-wide text-amber-800 uppercase">Test panel (temporary)</p>
          <div className="min-w-56 flex-1">
            <label htmlFor={`${ids}-naoh`} className="block font-medium text-slate-700">
              NaOH added: <span className="font-mono">{formatReading(baseML)} mL</span>
            </label>
            <input
              id={`${ids}-naoh`}
              type="range"
              min={0}
              max={BURETTE_CAPACITY_ML}
              step={DROP_ML}
              value={baseML}
              onChange={(e) => setBaseML(Number(toDrops(Number(e.target.value)).toFixed(2)))}
              aria-valuetext={`${formatReading(baseML)} mL`}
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
              value={indicator}
              onChange={(e) => setIndicator(e.target.value as IndicatorChoice)}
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
              value={concentrationText}
              onChange={(e) => setConcentrationText(e.target.value)}
              aria-invalid={!concentrationValid}
              aria-describedby={concentrationValid ? undefined : `${ids}-hcl-error`}
              className={`${inputClass} w-28`}
              data-testid="hcl-input"
            />
          </div>
          <dl className="flex gap-5 pb-2 font-mono" aria-live="polite">
            <div>
              <dt className="font-sans text-xs text-slate-500">Burette reading</dt>
              <dd className="text-base font-semibold text-slate-900" data-testid="dev-reading">
                {formatReading(reading)} mL
              </dd>
            </div>
            <div>
              <dt className="font-sans text-xs text-slate-500">pH</dt>
              <dd className="text-base font-semibold text-slate-900" data-testid="dev-ph">
                {pH.toFixed(2)}
              </dd>
            </div>
          </dl>
          {!concentrationValid && (
            <p id={`${ids}-hcl-error`} className="w-full text-xs text-red-700" role="alert">
              Enter an HCl concentration between 0.001 and 1. Using {DEFAULT_CONCENTRATION} M until then.
            </p>
          )}
        </section>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="absolute inset-0">
          <TitrationScene
            buretteReadingML={reading}
            flaskVolumeML={flaskVolume}
            indicatorColor={color}
            pH={pH}
            description={description}
          />
        </div>
      </div>
    </div>
  );
}
