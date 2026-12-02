"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { logEvent, recordTrial, startAttempt, trialVolumeML, type AttemptRecord } from "@/lib/labs/titration/attempt";
import { formatReading, readBurette, dispense, fillBurette } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML, BURETTE_CAPACITY_ML } from "@/lib/labs/titration/constants";
import { INDICATORS, indicatorColor } from "@/lib/labs/titration/indicators";
import { flaskPH } from "@/lib/labs/titration/ph";
import { AmbientSound } from "./ambient";
import { DROP_ML, flowLabel } from "./flow";
import { LabCanvas, clampOrbit, type Orbit, type View } from "./lab-canvas";
import type { Cell } from "./monitor";
import { initialQuality, stepDown, type GraphicsSetting, type Quality } from "./quality";
import { TestPanel, type IndicatorChoice } from "./test-panel";

// 3D prototype of the titration lab (docs/titration-lab.md), browser only.
// The lab runs in full screen. The stopcock sets the flow: liquid leaves the
// burette drop by drop (or as a stream) and lands in the flask a moment
// later, counted in whole 0.05 mL drops so the two always agree.

const VIEWS: { id: View; label: string }[] = [
  { id: "overview", label: "Bench" },
  { id: "burette", label: "Burette" },
  { id: "flask", label: "Flask" },
  { id: "monitor", label: "Computer" },
];
const CAPACITY_DROPS = Math.round(BURETTE_CAPACITY_ML / DROP_ML);

export default function TitrationPrototype() {
  const params = useSearchParams();
  const dev = params.get("dev") === "1";
  const forcedParam = dev ? params.get("quality") : null;
  const forced = forcedParam === "high" || forcedParam === "medium" || forcedParam === "low" ? forcedParam : null;
  // Graphics: Auto (starts from the device, steps down if frames are slow) or a fixed level (remembered).
  const [graphics, setGraphics] = useState<GraphicsSetting>(() => {
    const saved = typeof window === "undefined" ? null : window.localStorage.getItem("lab.graphics");
    return saved === "high" || saved === "medium" || saved === "low" ? saved : "auto";
  });
  const [autoQuality, setAutoQuality] = useState<Quality>(() => initialQuality());
  const quality: Quality = forced ?? (graphics === "auto" ? autoQuality : graphics);
  useEffect(() => {
    window.localStorage.setItem("lab.graphics", graphics);
  }, [graphics]);
  const enteredAt = useRef(0);
  const [view, setView] = useState<View>("overview");
  const [indicator, setIndicator] = useState<IndicatorChoice>("none");
  const [concentrationText, setConcentrationText] = useState("0.100");
  const [gloved, setGloved] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });

  // Liquid, in whole drops: left the burette, and landed in the flask.
  const [dispensedDrops, setDispensedDrops] = useState(0);
  const [landedDrops, setLandedDrops] = useState(0);
  const onFlow = useCallback((dispensed: number, landed: number) => {
    if (dispensed) setDispensedDrops((d) => Math.min(CAPACITY_DROPS, d + dispensed));
    if (landed) setLandedDrops((l) => l + landed);
  }, []);
  const jumpTo = (mL: number) => {
    const drops = Math.round(mL / DROP_ML);
    setDispensedDrops(drops);
    setLandedDrops(drops);
  };

  // Stopcock (0 closed … 1 fully open) and swirling, read every frame by the scene.
  const [opening, setOpening] = useState(0);
  const stopcock = useRef(0);
  const swirling = useRef(false);
  const [swirlingOn, setSwirlingOn] = useState(false);
  const setOpen = (v: number) => {
    const x = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
    stopcock.current = x;
    setOpening(x);
  };
  const setSwirl = (on: boolean) => {
    swirling.current = on;
    setSwirlingOn(on);
  };

  // The attempt record (lib/labs/titration/attempt): the results table fills it.
  const [attempt, setAttempt] = useState<AttemptRecord>(() => startAttempt({ unknown: { concentrationM: 0.1, seed: 0 }, mode: "free_play" }));
  const [calculated, setCalculated] = useState<number[]>([]);
  const [selected, setSelected] = useState<Cell | null>({ column: 0, field: "initialReadingML" });

  // Full screen: the lab only runs in full screen (or a full-window fallback).
  const shell = useRef<HTMLDivElement>(null);
  const [immersive, setImmersive] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const onChange = () => {
      const inside = document.fullscreenElement === shell.current;
      if (inside) enteredAt.current = performance.now();
      setImmersive(inside);
      if (!inside) setSwirl(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const enterLab = async () => {
    const el = shell.current;
    if (el && document.fullscreenEnabled) {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // fall through to the full-window fallback
      }
    }
    enteredAt.current = performance.now();
    setFallback(true);
    setImmersive(true);
  };
  const leaveLab = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setFallback(false);
    setImmersive(false);
    setSwirl(false);
  };

  // Ambient music: on by default (remembered), starting at the first click or key press.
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

  const parsed = Number(concentrationText);
  const concentrationValid = concentrationText.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= 1;
  const concentration = concentrationValid ? parsed : 0.1;
  const dispensedML = dispensedDrops * DROP_ML;
  const landedML = landedDrops * DROP_ML;
  const reading = readBurette(dispense(fillBurette(0), dispensedML).state);
  const pH = flaskPH({ acidConcentrationM: concentration, baseVolumeML: landedML });
  const color = indicator === "none" ? null : indicatorColor(indicator, pH);
  const flaskVolume = ANALYTE_VOLUME_ML + landedML;

  // Ignore the loading stutter: no step-down in the first 6 seconds in the lab.
  const onDecline = useCallback(() => {
    if (forced || graphics !== "auto") return;
    if (performance.now() - enteredAt.current < 6000) return;
    setAutoQuality((q) => stepDown(q));
  }, [forced, graphics]);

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

  // Keyboard: look around, stopcock, swirl.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, select, textarea, button")) return;
    const o = orbit.current;
    const look: Record<string, Partial<Orbit>> = {
      ArrowLeft: { yaw: o.yaw + 0.08 },
      ArrowRight: { yaw: o.yaw - 0.08 },
      ArrowUp: { pitch: o.pitch + 0.06 },
      ArrowDown: { pitch: o.pitch - 0.06 },
      "+": { zoom: o.zoom * 0.9 },
      "=": { zoom: o.zoom * 0.9 },
      "-": { zoom: o.zoom / 0.9 },
      "0": { yaw: 0, pitch: 0, zoom: 1 },
    };
    if (look[e.key]) {
      e.preventDefault();
      Object.assign(orbit.current, clampOrbit(view, { ...o, ...look[e.key] }));
    } else if (e.key === "]") {
      setOpen(stopcock.current + 0.05);
    } else if (e.key === "[") {
      setOpen(stopcock.current - 0.05);
    } else if (e.key === "\\") {
      setOpen(0);
    } else if (e.key === " ") {
      e.preventDefault();
      if (!swirling.current) setSwirl(true);
    }
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (e.key === " ") setSwirl(false);
  };

  // For screenshots and checks: the current state.
  useEffect(() => {
    (window as unknown as { __labState?: object }).__labState = { reading, dispensedML, landedML, pH, color, view, quality, attempt, opening, immersive };
  }, [reading, dispensedML, landedML, pH, color, view, quality, attempt, opening, immersive]);

  const description =
    `3D titration lab. The burette reads ${formatReading(reading)} mL. The stopcock is ${flowLabel(opening).toLowerCase()}. ` +
    `The flask holds ${flaskVolume.toFixed(2)} mL${indicator === "none" ? " with no indicator" : ` with ${INDICATORS[indicator].name.toLowerCase()}`}. ` +
    `Current view: ${VIEWS.find((v) => v.id === view)?.label}.`;

  return (
    <div
      ref={shell}
      className={
        immersive
          ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate bg-slate-900`
          : "flex min-h-0 flex-1 flex-col"
      }
      data-testid="lab-shell"
    >
      {!immersive ? (
        <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-gradient-to-b from-slate-800 to-brand-900 p-8 text-center">
          <div className="max-w-md">
            <h2 className="text-2xl font-semibold text-white">Acid–base titration</h2>
            <p className="mt-3 text-slate-200">
              The lab opens in full screen. Turn the stopcock to add NaOH, swirl the flask, and record your burette
              readings on the computer.
            </p>
            <button type="button" onClick={enterLab} className="mt-6 inline-flex items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-semibold text-brand-700 shadow-md transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" data-testid="enter-lab">
              Enter the lab
            </button>
            <p className="mt-3 text-xs text-slate-300">Press Esc to leave full screen at any time.</p>
          </div>
        </div>
      ) : (
        <div
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${description} Arrow keys look around; [ and ] open or close the stopcock; hold Space to swirl.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0">
            <LabCanvas
              readingML={reading}
              stopcock={stopcock}
              remainingDrops={CAPACITY_DROPS - dispensedDrops}
              flaskVolumeML={flaskVolume}
              swirling={swirling}
              liquidColor={color}
              swirls={indicator === "phenolphthalein"}
              view={view}
              onView={setView}
              quality={quality}
              onDecline={onDecline}
              onFlow={onFlow}
              fpsRef={fpsRef}
              results={{ trials: attempt.trials, calculated, selected, onSelect: setSelected, onRecord, onCalculate }}
              orbit={orbit}
              gloved={gloved}
            />
          </div>

          <nav aria-label="Camera views" className="absolute top-3 left-3 z-30 flex gap-2">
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
          <div className="absolute top-3 right-3 z-30 flex gap-2">
            {dev && (
              <button type="button" onClick={() => setPanelOpen((o) => !o)} className={secondaryButtonClass} data-testid="toggle-panel">
                {panelOpen ? "Hide test panel" : "Test panel"}
              </button>
            )}
            <label className={`${secondaryButtonClass} gap-2`}>
              Graphics
              <select
                value={graphics}
                onChange={(e) => {
                  const v = e.target.value as GraphicsSetting;
                  setGraphics(v);
                  if (v === "auto") setAutoQuality(initialQuality());
                }}
                className="bg-transparent font-semibold text-brand-700 outline-none"
                data-testid="graphics"
              >
                <option value="auto">Auto{graphics === "auto" ? ` (${quality})` : ""}</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
            <button type="button" onClick={() => setSoundOn((on) => !on)} aria-pressed={soundOn} className={secondaryButtonClass} data-testid="sound-toggle">
              {soundOn ? "🔊 Sound on" : "🔇 Sound off"}
            </button>
            <button type="button" onClick={leaveLab} className={secondaryButtonClass} data-testid="leave-lab">
              Leave lab
            </button>
          </div>
          {dev && panelOpen && (
            <div className="absolute top-16 right-3 left-3 z-30">
              <TestPanel
                baseML={dispensedML}
                onBaseML={jumpTo}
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
            </div>
          )}

          {/* Bench controls: stopcock and swirl */}
          <div className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-5 rounded-xl bg-white/92 px-5 py-3 shadow-lg ring-1 ring-slate-200">
            <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
              Stopcock
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(opening * 100)}
                onChange={(e) => setOpen(Number(e.target.value) / 100)}
                aria-valuetext={flowLabel(opening)}
                className="w-48 accent-brand-600"
                data-testid="stopcock"
              />
              <span className="w-24 font-semibold text-brand-700" data-testid="stopcock-label">
                {flowLabel(opening)}
              </span>
            </label>
            <button type="button" onClick={() => setOpen(0)} disabled={opening === 0} className={secondaryButtonClass} data-testid="close-stopcock">
              Close
            </button>
            <button
              type="button"
              onPointerDown={() => setSwirl(true)}
              onPointerUp={() => setSwirl(false)}
              onPointerLeave={() => setSwirl(false)}
              onKeyDown={(e) => {
                if (e.key === " " || e.key === "Enter") {
                  e.preventDefault();
                  setSwirl(true);
                }
              }}
              onKeyUp={() => setSwirl(false)}
              aria-pressed={swirlingOn}
              className={`${primaryButtonClass} ${swirlingOn ? "bg-brand-800" : ""}`}
              data-testid="swirl"
            >
              {swirlingOn ? "Swirling…" : "Hold to swirl"}
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-4 left-3 z-30 max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">
            Drag to look around · scroll to step closer · [ ] stopcock · hold Space to swirl
          </p>
        </div>
      )}
    </div>
  );
}
