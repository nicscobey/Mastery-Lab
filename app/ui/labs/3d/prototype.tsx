"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { logEvent, recordTrial, startAttempt, trialVolumeML, type AttemptRecord } from "@/lib/labs/titration/attempt";
import { formatReading, readBurette, dispense, fillBurette } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML, BURETTE_CAPACITY_ML, TITRANT_CONCENTRATION_M } from "@/lib/labs/titration/constants";
import { currentLine, currentTask, resolve, type Highlight, type LabSnapshot, type Target } from "@/lib/labs/titration/guide";
import { INDICATORS, indicatorColor, type IndicatorId } from "@/lib/labs/titration/indicators";
import { INDICATOR_ALREADY_IN, SALTY_SCRIPT, WRONG_INDICATOR, stageOf } from "@/lib/labs/titration/salty-script";
import { generateUnknown } from "@/lib/labs/titration/unknown";
import { flaskPH } from "@/lib/labs/titration/ph";
import { DROP_ML, flowLabel } from "./flow";
import { createGuideStore } from "./guide-store";
import { LabCanvas, clampOrbit, type Orbit, type View } from "./lab-canvas";
import { LabLoading } from "./lab-loading";
import { CHANNELS, LabRadio, isChannel, measureChannel, type ChannelId } from "./radio";
import type { Cell } from "./monitor";
import { initialQuality, stepDown, type GraphicsSetting, type Quality } from "./quality";
import { SaltyPanel } from "./salty-panel";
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

type Mode = "guided" | "free_play";

/** Where Salty keeps his eye while the student works on a task. */
const WATCH: Record<Highlight, Target> = {
  "view-overview": "student",
  "view-burette": "burette",
  "view-flask": "flask",
  "view-monitor": "computer",
  stopcock: "stopcock",
  swirl: "flask",
  "new-trial": "flask",
};

/** A pulsing amber ring round the control a task is about. */
const HIGHLIGHT = "relative after:pointer-events-none after:absolute after:-inset-1.5 after:rounded-xl after:ring-4 after:ring-amber-400 after:animate-pulse";

export default function TitrationPrototype() {
  const params = useSearchParams();
  const dev = params.get("dev") === "1";
  const forcedParam = dev ? params.get("quality") : null;
  // Salty's fur: plush (default, light) or strands (?fur=strands: detailed, heavy).
  const furStyle = params.get("fur") === "strands" ? "strands" : "plush";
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
  // A random unknown for each visit (the dev test panel can override it).
  const [unknown] = useState(() => generateUnknown());
  const [concentrationText, setConcentrationText] = useState(() => unknown.concentrationM.toFixed(3));
  const [mode, setMode] = useState<Mode>("guided");
  const guided = mode === "guided";
  const [goggles, setGoggles] = useState(false);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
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
  const [attempt, setAttempt] = useState<AttemptRecord>(() => startAttempt({ unknown, mode: "guided" }));
  const [calculated, setCalculated] = useState<number[]>([]);
  const [selected, setSelected] = useState<Cell | null>({ column: 0, field: "initialReadingML" });

  // Full screen: the lab only runs in full screen (or a full-window fallback).
  const shell = useRef<HTMLDivElement>(null);
  const [immersive, setImmersive] = useState(false);
  const [fallback, setFallback] = useState(false);
  // Loading: the lab is drawn (hidden under a card) until it's ready; then the student starts.
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const labRef = useRef<HTMLDivElement>(null);
  const onReady = useCallback(() => setReady(true), []);
  const startLab = () => {
    setStarted(true);
    enteredAt.current = performance.now();
    labRef.current?.focus();
  };
  useEffect(() => {
    const onChange = () => {
      const inside = document.fullscreenElement === shell.current;
      if (inside) enteredAt.current = performance.now();
      setImmersive(inside);
      if (!inside) {
        setSwirl(false);
        setReady(false);
        setStarted(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const enterLab = async (chosen: Mode) => {
    if (chosen !== mode || attempt.events.length === 0) {
      setMode(chosen);
      setAttempt(startAttempt({ unknown, mode: chosen }));
    }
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
    setReady(false);
    setStarted(false);
  };

  // The radio: the student's channel is remembered for future labs. It plays
  // only while they're in the lab (from Start), and stops when they leave.
  const [channel, setChannel] = useState<ChannelId>(() => {
    if (typeof window === "undefined") return "lab-mix";
    const saved = window.localStorage.getItem("lab.radio");
    if (isChannel(saved)) return saved;
    // Before the radio there was an on/off switch.
    return window.localStorage.getItem("lab.sound") === "off" ? "off" : "lab-mix";
  });
  const [radio] = useState(() => new LabRadio());
  useEffect(() => {
    window.localStorage.setItem("lab.radio", channel);
  }, [channel]);
  useEffect(() => {
    if (immersive && started) radio.tune(channel);
    else radio.stop();
  }, [radio, channel, immersive, started]);
  useEffect(() => () => radio.close(), [radio]);
  // For checks (test panel only): render a channel offline and measure its loudness.
  useEffect(() => {
    if (dev) (window as unknown as { __labRadioMeasure?: typeof measureChannel }).__labRadioMeasure = measureChannel;
  }, [dev]);
  const channelName = CHANNELS.find((c) => c.id === channel)?.name ?? "Off";
  const nextChannel = () => {
    const i = CHANNELS.findIndex((c) => c.id === channel);
    const next = CHANNELS[(i + 1) % CHANNELS.length];
    setChannel(next.id);
    showToast(next.id === "off" ? "Radio off" : `📻 ${next.name}: ${next.style.toLowerCase()}`);
  };

  const parsed = Number(concentrationText);
  const concentrationValid = concentrationText.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= 1;
  const concentration = concentrationValid ? parsed : 0.1;
  const dispensedML = dispensedDrops * DROP_ML;
  const landedML = landedDrops * DROP_ML;
  const reading = readBurette(dispense(fillBurette(0), dispensedML).state);
  const pH = flaskPH({ acidConcentrationM: concentration, baseVolumeML: landedML });
  const color = indicator === "none" ? null : indicatorColor(indicator, pH);
  const flaskVolume = ANALYTE_VOLUME_ML + landedML;

  // ---------------------------------------------------------------- Salty (guided mode)
  const snapshot = useMemo<LabSnapshot>(
    () => ({
      view,
      goggles,
      indicator: indicator === "none" ? null : indicator,
      stopcockOpen: opening > 0,
      swirling: swirlingOn,
      landedML,
      equivalenceML: (concentration * ANALYTE_VOLUME_ML) / TITRANT_CONCENTRATION_M,
      readingML: reading,
      trials: attempt.trials,
      calculated,
    }),
    [view, goggles, indicator, opening, swirlingOn, landedML, concentration, reading, attempt.trials, calculated],
  );
  const [store] = useState(() => createGuideStore(SALTY_SCRIPT, snapshot));
  const { guide, said } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  useEffect(() => {
    if (guided && immersive && started) store.observe(snapshot);
  }, [store, snapshot, guided, immersive, started]);
  // Each reaction (mistakes included) goes in the attempt record, for scoring.
  const logged = useRef(0);
  useEffect(() => {
    const fresh = guide.fired.slice(logged.current);
    logged.current = guide.fired.length;
    if (fresh.length) setAttempt((a) => fresh.reduce((r, id) => logEvent(r, "salty_reaction", { id }), a));
  }, [guide.fired]);
  const line = guided ? currentLine(SALTY_SCRIPT, guide) : null;
  const task = guided ? currentTask(SALTY_SCRIPT, guide) : null;
  const voice = useRef(0);
  const portraitSlot = useRef<HTMLButtonElement>(null);
  const highlight = (id: Highlight) => (task?.highlight === id ? HIGHLIGHT : "");
  const watch: Target | null = opening > 0 ? "flask" : (task?.at ?? (task?.highlight ? WATCH[task.highlight] : null));

  const onGoggles = () => {
    setGoggles(true);
    setAttempt((a) => logEvent(a, "put_on_goggles"));
    if (!guided) showToast("Goggles on.");
  };
  const onIndicator = (id: IndicatorId) => {
    if (guided && id !== "phenolphthalein") {
      store.say(WRONG_INDICATOR);
      return;
    }
    if (indicator !== "none") {
      if (guided) store.say(INDICATOR_ALREADY_IN);
      else showToast(`This flask already has ${INDICATORS[indicator].name.toLowerCase()}. Start a new trial for a fresh flask.`);
      return;
    }
    setIndicator(id);
    setAttempt((a) => logEvent(a, "add_indicator", { indicator: id, drops: 2 }));
    showToast(`Added 2 drops of ${INDICATORS[id].name.toLowerCase()}.`);
  };
  // A fresh 25.00 mL sample in a clean flask, and the burette refilled to 0.00 mL.
  const newTrial = () => {
    setOpen(0);
    setDispensedDrops(0);
    setLandedDrops(0);
    setIndicator("none");
    setAttempt((a) => logEvent(a, "new_trial"));
    showToast("Fresh 25.00 mL sample in a clean flask; burette refilled to 0.00 mL.");
  };

  // Ignore the loading stutter: no step-down while loading, or in the first 6 seconds after.
  const onDecline = useCallback(() => {
    if (forced || graphics !== "auto" || !started) return;
    if (performance.now() - enteredAt.current < 6000) return;
    setAutoQuality((q) => stepDown(q));
  }, [forced, graphics, started]);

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
              Find the concentration of an unknown hydrochloric acid by titrating it with 0.100 M sodium hydroxide. The
              lab opens in full screen.
            </p>
            <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => enterLab("guided")}
                className="inline-flex flex-col items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-semibold text-brand-700 shadow-md transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                data-testid="enter-lab"
              >
                Guided, with Salty
                <span className="text-xs font-normal text-slate-500">Step by step with your lab partner</span>
              </button>
              <button
                type="button"
                onClick={() => enterLab("free_play")}
                className="inline-flex flex-col items-center justify-center rounded-lg px-6 py-3 text-base font-semibold text-white ring-1 ring-white/60 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                data-testid="enter-free-play"
              >
                Free play
                <span className="text-xs font-normal text-slate-300">Choose your own indicator</span>
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-300">Press Esc to leave full screen at any time.</p>
          </div>
        </div>
      ) : (
        <div
          ref={labRef}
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
              onReady={onReady}
              gloved
              bench={{
                gogglesOnBench: !goggles,
                onGoggles,
                onIndicator,
                onHover: setHoverLabel,
                mark: task?.at === "goggles" ? "goggles" : task?.at === "indicator" ? "indicator" : null,
                radio: { channel: channelName, on: channel !== "off", onNext: nextChannel },
              }}
              salty={
                guided
                  ? {
                      furStyle,
                      mood: said?.line.mood ?? "happy",
                      gesture: said?.line.gesture ?? "rest",
                      at: said?.line.at ?? null,
                      speaking: line !== null,
                      lineKey: said?.seq ?? 0,
                      watch,
                      voice,
                      onClick: store.replay,
                      slot: portraitSlot,
                    }
                  : null
              }
            />
          </div>

          {/* Looking through safety goggles: a faint frame at the edges. */}
          {goggles && <div aria-hidden className="pointer-events-none absolute inset-0 z-20 rounded-[3rem] shadow-[inset_0_0_90px_rgba(70,110,170,0.28)]" />}
          {(hoverLabel || toast) && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-30 -translate-x-1/2" role="status">
              <p key={toast?.id} className="rounded-full bg-slate-900/80 px-4 py-1.5 text-sm text-white shadow-lg" data-testid="lab-toast">
                {hoverLabel ?? toast?.text}
              </p>
            </div>
          )}

          <nav aria-label="Camera views" className="absolute top-3 left-3 z-30 flex gap-2">
            {view !== "overview" && (
              <button type="button" onClick={() => setView("overview")} className={`${primaryButtonClass} ${highlight("view-overview")}`} data-testid="view-back">
                ← Back
              </button>
            )}
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                aria-pressed={view === v.id}
                className={`${secondaryButtonClass} ${view === v.id ? "border-brand-500 text-brand-700" : ""} ${view !== v.id ? highlight(`view-${v.id}`) : ""}`}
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
            <label className={`${secondaryButtonClass} gap-2`}>
              <span aria-hidden>📻</span>
              Radio
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChannelId)}
                className="bg-transparent font-semibold text-brand-700 outline-none"
                data-testid="radio"
              >
                {CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id === "off" ? "Off" : `${c.name} (${c.style})`}
                  </option>
                ))}
              </select>
            </label>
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
              />
            </div>
          )}

          {/* Bench controls: stopcock and swirl */}
          <div
            className={`absolute bottom-4 z-30 flex items-center gap-4 rounded-xl bg-white/92 px-5 py-3 shadow-lg ring-1 ring-slate-200 ${guided ? "right-4" : "left-1/2 -translate-x-1/2"}`}
          >
            <label className={`flex items-center gap-3 rounded-lg text-sm font-medium text-slate-700 ${highlight("stopcock")}`}>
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
              className={`${primaryButtonClass} ${swirlingOn ? "bg-brand-800" : ""} ${highlight("swirl")}`}
              data-testid="swirl"
            >
              {swirlingOn ? "Swirling…" : "Hold to swirl"}
            </button>
            <button type="button" onClick={newTrial} className={`${secondaryButtonClass} ${highlight("new-trial")}`} data-testid="new-trial">
              New trial
            </button>
          </div>
          {!started && <LabLoading ready={ready} guided={guided} onStart={startLab} />}
          {!started ? null : guided ? (
            <SaltyPanel
              text={line && said ? said.text : null}
              lastText={said?.text ?? null}
              seq={said?.seq ?? 0}
              task={task ? resolve(task.label, snapshot) : null}
              stage={stageOf(SALTY_SCRIPT.steps[guide.step]?.id)}
              finished={guide.step >= SALTY_SCRIPT.steps.length - 1 && guide.phase !== "task"}
              onNext={store.next}
              onReplay={store.replay}
              voice={voice}
              slot={portraitSlot}
            />
          ) : (
            <p className="pointer-events-none absolute bottom-4 left-3 z-30 max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">
              Drag to look around · scroll to step closer · [ ] stopcock · hold Space to swirl
            </p>
          )}
        </div>
      )}
    </div>
  );
}
