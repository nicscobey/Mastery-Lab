"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { dispense, fillBurette, formatReading, readBurette } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML } from "@/lib/labs/titration/constants";
import { INDICATORS, indicatorColor } from "@/lib/labs/titration/indicators";
import { flaskPH } from "@/lib/labs/titration/ph";
import { logEvent, recordTrial, startAttempt, trialVolumeML, type AttemptRecord } from "@/lib/labs/titration/attempt";
import { AmbientSound } from "./ambient";
import { LabCanvas, clampOrbit, type Orbit, type View } from "./lab-canvas";
import type { Cell } from "./monitor";
import { initialQuality, type Quality } from "./quality";
import { TestPanel, type IndicatorChoice } from "./test-panel";

// 3D prototype of the titration bench (docs/titration-lab.md). Loaded in the
// browser only. The burette follows the slider at once; the flask (volume,
// pH, color) follows the drops as they land.

const VIEWS: { id: View; label: string }[] = [
  { id: "overview", label: "Bench" },
  { id: "burette", label: "Burette" },
  { id: "flask", label: "Flask" },
  { id: "monitor", label: "Computer" },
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
  // The attempt record (lib/labs/titration/attempt): the results table fills it.
  const [attempt, setAttempt] = useState<AttemptRecord>(() =>
    startAttempt({ unknown: { concentrationM: 0.1, seed: 0 }, mode: "free_play" }),
  );
  const [calculated, setCalculated] = useState<number[]>([]);
  const [selected, setSelected] = useState<Cell | null>({ column: 0, field: "initialReadingML" });
  const [gloved, setGloved] = useState(true);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });

  // Ambient sound: on by default (remembered), starting at the first click or key press.
  const [soundOn, setSoundOn] = useState(() => typeof window === "undefined" || window.localStorage.getItem("lab.sound") !== "off");
  const sound = useRef<AmbientSound | null>(null);
  useEffect(() => {
    window.localStorage.setItem("lab.sound", soundOn ? "on" : "off");
    if (!sound.current) sound.current = new AmbientSound();
    const s = sound.current;
    if (!soundOn) {
      s.stop();
      return;
    }
    const begin = () => s.start(0.5);
    window.addEventListener("pointerdown", begin, { once: true });
    window.addEventListener("keydown", begin, { once: true });
    return () => {
      window.removeEventListener("pointerdown", begin);
      window.removeEventListener("keydown", begin);
    };
  }, [soundOn]);
  useEffect(() => () => sound.current?.stop(), []);

  const onLookKey = (e: React.KeyboardEvent) => {
    const o = orbit.current;
    const keys: Record<string, Partial<Orbit>> = {
      ArrowLeft: { yaw: o.yaw + 0.08 },
      ArrowRight: { yaw: o.yaw - 0.08 },
      ArrowUp: { pitch: o.pitch + 0.06 },
      ArrowDown: { pitch: o.pitch - 0.06 },
      "+": { zoom: o.zoom * 0.9 },
      "=": { zoom: o.zoom * 0.9 },
      "-": { zoom: o.zoom / 0.9 },
      "0": { yaw: 0, pitch: 0, zoom: 1 },
    };
    const change = keys[e.key];
    if (!change) return;
    e.preventDefault();
    Object.assign(orbit.current, clampOrbit(view, { ...o, ...change }));
  };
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

  const onRecord = () => {
    if (!selected) return;
    const trial = selected.column + 1;
    setAttempt((a) =>
      logEvent(recordTrial(a, { trial, rough: selected.column === 0, [selected.field]: reading }), "record_reading", {
        trial,
        field: selected.field,
        readingML: reading,
      }),
    );
    setCalculated((c) => c.filter((n) => n !== trial));
    // Next: the final reading of the same trial.
    if (selected.field === "initialReadingML") setSelected({ column: selected.column, field: "finalReadingML" });
  };
  const onCalculate = () => {
    if (!selected) return;
    const trial = selected.column + 1;
    const t = attempt.trials.find((x) => x.trial === trial);
    const titre = t ? trialVolumeML(t) : null;
    if (titre === null) return;
    setAttempt((a) => logEvent(a, "calculate_titre", { trial, titreML: titre }));
    setCalculated((c) => (c.includes(trial) ? c : [...c, trial]));
    if (selected.column < 3) setSelected({ column: selected.column + 1, field: "initialReadingML" });
  };

  // For screenshots and checks: the current state.
  useEffect(() => {
    (window as unknown as { __labState?: object }).__labState = { reading, landedML, pH, color, view, quality, attempt };
  }, [reading, landedML, pH, color, view, quality, attempt]);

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
          gloved={gloved}
          onGloved={setGloved}
        />
      )}
      <div
        className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-xs"
        role="application"
        aria-label={`${description} Arrow keys look around, plus and minus zoom, 0 resets the view.`}
        tabIndex={0}
        onKeyDown={onLookKey}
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
            results={{ trials: attempt.trials, calculated, selected, onSelect: setSelected, onRecord, onCalculate }}
            orbit={orbit}
            gloved={gloved}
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
        <button
          type="button"
          onClick={() => setSoundOn((on) => !on)}
          aria-pressed={soundOn}
          className={`${secondaryButtonClass} absolute top-3 right-3`}
          data-testid="sound-toggle"
        >
          {soundOn ? "🔊 Sound on" : "🔇 Sound off"}
        </button>
        <p className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">
          Drag to look around · scroll to step closer · click the burette, flask or computer
        </p>
      </div>
    </div>
  );
}
