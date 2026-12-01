"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { dispense, fillBurette, formatReading, readBurette } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML } from "@/lib/labs/titration/constants";
import { INDICATORS, indicatorColor } from "@/lib/labs/titration/indicators";
import { flaskPH } from "@/lib/labs/titration/ph";
import { LabCanvas, type View } from "./lab-canvas";
import { initialQuality, type Quality } from "./quality";
import { TestPanel, type IndicatorChoice } from "./test-panel";

// 3D prototype of the titration bench (docs/titration-lab.md). Loaded in the
// browser only. The burette follows the slider at once; the flask (volume,
// pH, color) follows the drops as they land.

const VIEWS: { id: View; label: string }[] = [
  { id: "overview", label: "Bench" },
  { id: "burette", label: "Burette" },
  { id: "flask", label: "Flask" },
];

export default function TitrationPrototype() {
  const params = useSearchParams();
  const dev = params.get("dev") === "1";
  const forced = dev ? (params.get("quality") as Quality | null) : null;
  const [quality, setQuality] = useState<Quality>(() =>
    forced === "high" || forced === "low" ? forced : initialQuality(),
  );
  const [view, setView] = useState<View>("overview");
  const [targetML, setTargetML] = useState(0);
  const [landedML, setLandedML] = useState(0);
  const [indicator, setIndicator] = useState<IndicatorChoice>("none");
  const [concentrationText, setConcentrationText] = useState("0.100");
  const fpsRef = useRef<HTMLSpanElement>(null);
  const targetRef = useRef(targetML);
  useEffect(() => {
    targetRef.current = targetML;
  }, [targetML]);

  const parsed = Number(concentrationText);
  const concentrationValid = concentrationText.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= 1;
  const concentration = concentrationValid ? parsed : 0.1;

  const reading = readBurette(dispense(fillBurette(0), targetML).state);
  const pH = flaskPH({ acidConcentrationM: concentration, baseVolumeML: landedML });
  const color = indicator === "none" ? null : indicatorColor(indicator, pH);
  const flaskVolume = ANALYTE_VOLUME_ML + landedML;

  const onLand = useCallback((mL: number, last: boolean) => {
    setLandedML((l) => (last ? targetRef.current : Math.min(targetRef.current, l + mL)));
  }, []);
  const onReset = useCallback(() => setLandedML(targetRef.current), []);
  const onDecline = useCallback(() => {
    if (!forced) setQuality("low");
  }, [forced]);

  // For screenshots and checks: the current state.
  useEffect(() => {
    (window as unknown as { __labState?: object }).__labState = { reading, landedML, pH, color, view, quality };
  }, [reading, landedML, pH, color, view, quality]);

  const description =
    `3D titration bench. The burette reads ${formatReading(reading)} mL. The flask holds ${flaskVolume.toFixed(2)} mL` +
    `${indicator === "none" ? " with no indicator" : ` with ${INDICATORS[indicator].name.toLowerCase()}`}, at pH ${pH.toFixed(2)}. ` +
    `Current view: ${VIEWS.find((v) => v.id === view)?.label}.`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {dev && (
        <TestPanel
          baseML={targetML}
          onBaseML={setTargetML}
          indicator={indicator}
          onIndicator={setIndicator}
          concentrationText={concentrationText}
          onConcentrationText={setConcentrationText}
          concentrationValid={concentrationValid}
          readingML={reading}
          pH={pH}
          landedML={landedML}
          quality={quality}
          fpsRef={fpsRef}
        />
      )}
      <div
        className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-xs"
        role="img"
        aria-label={description}
        data-testid="lab-3d"
      >
        <div className="absolute inset-0">
          <LabCanvas
            readingML={reading}
            targetML={targetML}
            landedML={landedML}
            flaskVolumeML={flaskVolume}
            liquidColor={color}
            swirls={indicator === "phenolphthalein"}
            view={view}
            onView={setView}
            quality={quality}
            onDecline={onDecline}
            onLand={onLand}
            onReset={onReset}
            fpsRef={fpsRef}
          />
        </div>
        <nav aria-label="Camera views" className="absolute top-3 left-3 flex gap-2">
          {view !== "overview" && (
            <button type="button" onClick={() => setView("overview")} className={primaryButtonClass} data-testid="view-back">
              ← Back
            </button>
          )}
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              aria-pressed={view === v.id}
              className={`${secondaryButtonClass} ${view === v.id ? "border-brand-500 text-brand-700" : ""}`}
              data-testid={`view-${v.id}`}
            >
              {v.label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
