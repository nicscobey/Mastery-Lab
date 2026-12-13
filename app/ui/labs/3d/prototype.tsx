"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { labPageHref } from "@/lib/labs/registry";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { endAttempt, logEvent, recordTrial, setAnswer, startAttempt, trialVolumeML, type AnswerValue, type AttemptRecord } from "@/lib/labs/titration/attempt";
import { formatReading } from "@/lib/labs/titration/burette";
import { ANALYTE_VOLUME_ML, BURETTE_CAPACITY_ML, LAB_VERSION, TITRANT_CONCENTRATION_M } from "@/lib/labs/titration/constants";
import { BRIEFING_STEP, currentLine, currentTask, resolve, startGuide, type Highlight, type LabSnapshot, type Target } from "@/lib/labs/titration/guide";
import { benchAtStep, snapshotOf } from "@/lib/labs/titration/jump";
import { INDICATORS, indicatorColor, type IndicatorId } from "@/lib/labs/titration/indicators";
import {
  ALREADY_FILLED,
  FILL_STOPCOCK_OPEN,
  INDICATOR_ALREADY_IN,
  NO_SAMPLE_YET,
  READING_OFF_SCALE,
  READING_OUT_OF_ORDER,
  READING_REPLIES,
  REPLIES,
  ACID_TOO_EARLY,
  BURETTE_EMPTY,
  CALCULATE_NOT_YET,
  DRAIN_LIMIT_ML,
  DRAINED_TOO_FAR,
  HAND_BUSY,
  NEW_TRIAL_NOT_YET,
  NOTHING_TO_SWIRL,
  SALTY_QUESTIONS,
  SALTY_SCRIPT,
  SAMPLE_ALREADY_IN,
  TITRE_NOT_POSITIVE,
  WRONG_INDICATOR,
  WELCOME_BACK,
  WRONG_READING,
  restartStep,
  restarted,
  stageOf,
  stopcockReply,
} from "@/lib/labs/titration/salty-script";
import { ANSWER_IDS, CALCULATION_IDS, accurateTitres, checkAnswer, checkState, scoreAttempt, type Score } from "@/lib/labs/titration/scoring";
import { freePlayReport } from "@/lib/labs/titration/report";
import { recordOf, type ResumeState, type SavedAttempt } from "@/lib/labs/titration/saved";
import { getLabAttempt, handInLabAttempt, startLabAttempt } from "@/lib/lab-attempt-actions";
import { createAttemptSync, type AttemptSync, type SyncSnapshot, type SyncStatus } from "./attempt-sync";
import { generateUnknown } from "@/lib/labs/titration/unknown";
import { flaskPH } from "@/lib/labs/titration/ph";
import { DROP_ML, flowLabel } from "./flow";
import { createCheckpoints } from "./checkpoints";
import { createGuideStore, type GuideView } from "./guide-store";
import { ACTION_TIMES, type HandAction, type HandActionKind } from "./hand-actions";
import { BOTTLE_ORDER } from "./bench-props";
import { LabCanvas, clampOrbit, type Orbit, type View, type ViewMark } from "./lab-canvas";
import { picks, type PickItem } from "./pick";
import { LabLoading } from "./lab-loading";
import { FreePlayReportView, LabReport } from "./lab-report";
import type { LabAccess } from "@/lib/labs/access";
import { CHANNELS, LabRadio, isChannel, measureChannel, channelWav, type ChannelId } from "./radio";
import type { Cell } from "./monitor";
import { initialQuality, stepDown, type GraphicsSetting, type Quality } from "./quality";
import { ObjectiveTracker, type TrialDot } from "./objective-tracker";
import { SaltyPanel } from "./salty-panel";
import { TestPanel, type IndicatorChoice } from "./test-panel";

// 3D prototype of the titration lab (docs/titration-lab.md), browser only.
// The lab runs in full screen. The stopcock sets the flow: liquid leaves the
// burette drop by drop (or as a stream) and lands in the flask a moment
// later, counted in whole 0.05 mL drops so the two always agree.

/** What each view is called (for screen readers). */
const VIEW_NAMES: Record<View, string> = {
  overview: "the bench",
  burette: "the burette, close up",
  flask: "the flask, close up",
  monitor: "the computer",
  titrate: "the flask and burette tip, close up",
  indicators: "the indicator bottles, close up",
};
/** Number keys straight to a view. */
const VIEW_KEYS: Record<string, View> = { "1": "overview", "2": "burette", "3": "flask", "4": "monitor" };
/** A task about a view: its object is marked in the lab (it used to be a view button). */
const VIEW_TASKS: Partial<Record<Highlight, { view: View; mark: ViewMark }>> = {
  "view-burette": { view: "burette", mark: "burette" },
  "view-flask": { view: "flask", mark: "flask" },
  "view-monitor": { view: "monitor", mark: "computer" },
};
/** Every key, for the Controls screen (? opens it). */
const CONTROLS: [string, string][] = [
  ["Click an object", "Use it, or take a closer look (its name and what it does show when you point at it)"],
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ["B", "Back to the bench"],
  ["1 2 3 4", "The bench, the burette, the flask, the computer"],
  ["Drag, or arrow keys", "Look around"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Look straight ahead again"],
  ["[ and ]", "Close or open the stopcock a little"],
  ["\\", "Close the stopcock"],
  ["Space or S", "Start or stop swirling the flask"],
  ["Enter", "Salty's next line (guided)"],
  ["?", "This list"],
  ["Esc", "Leave full screen"],
];
const CAPACITY_DROPS = Math.round(BURETTE_CAPACITY_ML / DROP_ML);
const briefing = SALTY_SCRIPT.briefing;
/** Each guided step's name, for the test panel's jump (worded for the bench as that step finds it). */
const STEP_NAMES = SALTY_SCRIPT.steps.map((st, i) => {
  const name = st.task
    ? resolve(st.task.label, snapshotOf(benchAtStep(SALTY_SCRIPT, i, 24), 24))
    : st.id === BRIEFING_STEP
      ? "Briefing"
      : st.id === "welcome"
        ? "Welcome"
        : "Wrap-up";
  return `${stageOf(st.id)}: ${name}`;
});

type Mode = "guided" | "free_play";
/** Events saved at once (a reading, New trial, a restart, coming back); others within 10 seconds. */
const SAVE_AT_ONCE = new Set(["record_reading", "reading_rejected", "new_trial", "trial_restarted", "calculate_titre", "answer_checked", "resumed"]);
/** How the student knows a trial (record trial 1 is the Rough column). */
const trialTitle = (trial: number) => (trial === 1 ? "the rough trial" : `Trial ${trial - 1}`);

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
/**
 * The control for the student's next step: a solid amber ring with a glow,
 * a ring that keeps spreading out from it (outline-offset, so it suits any
 * size of control) and a bouncing "Your turn" tag pointing at it (`Nudge`).
 */
const HIGHLIGHT =
  "relative z-10 ring-4 ring-amber-400 shadow-[0_0_24px_6px_rgba(251,191,36,0.6)] outline-4 outline-amber-400 [animation:lab-nudge-ring_1.3s_ease-out_infinite] motion-reduce:[animation:none]";
const NUDGE_CSS = `@keyframes lab-nudge-ring { from { outline-offset: 2px; outline-color: rgb(251 191 36 / 0.95); } to { outline-offset: 18px; outline-color: rgb(251 191 36 / 0); } }`;

/** A bouncing "Your turn" tag pointing at the highlighted control, from above or below it. */
function Nudge({ from }: { from: "above" | "below" }) {
  const arrow = (
    <svg viewBox="0 0 16 10" className={`h-2.5 w-4 fill-amber-400 ${from === "below" ? "rotate-180" : ""}`} aria-hidden>
      <path d="M0 0h16L8 10z" />
    </svg>
  );
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center animate-bounce motion-reduce:animate-none ${from === "above" ? "bottom-full mb-2" : "top-full mt-2"}`}
    >
      {from === "below" && arrow}
      <span className="rounded-full bg-amber-400 px-3 py-1 text-xs font-bold whitespace-nowrap text-brand-900 shadow-lg">Your turn</span>
      {from === "above" && arrow}
    </span>
  );
}

/** A small dialog over the lab (the Controls list, Leave lab's confirmation). */
function LabDialog({ title, onClose, closeLabel = "Close", testId, children }: { title: string; onClose: () => void; closeLabel?: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-full w-full max-w-lg overflow-auto rounded-2xl bg-white p-5 shadow-2xl" data-testid={testId}>
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} autoFocus className={secondaryButtonClass} data-testid={`${testId}-close`}>
            {closeLabel}
          </button>
        </div>
        <div className="mt-2">{children}</div>
      </div>
    </div>
  );
}

export default function TitrationPrototype({ access }: { access: LabAccess }) {
  const params = useSearchParams();
  // The test panel and debug hooks: development builds and a teacher's Preview only (lib/labs/access.ts).
  const dev = access.devTools && params.get("dev") === "1";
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
  // The unknown: the server's for a saved attempt (docs/lab-attempts-design.md §5.1);
  // a random one in Preview or when the lab can't save (the dev test panel can override it).
  const [unknown, setUnknown] = useState(() => generateUnknown());
  const [concentrationText, setConcentrationText] = useState(() => unknown.concentrationM.toFixed(3));
  // The lab page sends the student here in one mode (?mode=guided|free);
  // ?new=1 starts a new attempt in that mode instead of resuming. Without a
  // mode (the test tools), both are offered.
  const modeParam = params.get("mode");
  const onlyMode: Mode | null = modeParam === "guided" ? "guided" : modeParam === "free" ? "free_play" : null;
  // An assigned lab (?assignment=, phase 7): its attempt belongs to that assignment, guided only.
  const assignmentParam = params.get("assignment");
  const assignmentId =
    onlyMode === "guided" && assignmentParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assignmentParam)
      ? assignmentParam
      : null;
  const startNew = useRef(params.get("new") === "1");
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(onlyMode ?? "guided");
  const guided = mode === "guided";
  const [goggles, setGoggles] = useState(false);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const [panelOpen, setPanelOpen] = useState(true);
  // The Menu (top right), the Controls screen, and Leave lab's confirmation.
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // New trial (or the NaOH bottle) mid-trial: the trial to start over, while its confirmation is open.
  const [confirmRestart, setConfirmRestart] = useState<number | null>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });

  // Liquid, in whole drops: left the burette (since it was filled), and
  // landed in the flask (since the sample went in) or the waste beaker.
  const [dispensedDrops, setDispensedDrops] = useState(0);
  const [landedDrops, setLandedDrops] = useState(0);
  const [wasteDrops, setWasteDrops] = useState(0);
  // The setup. The lab starts with an empty burette and an empty flask
  // beside the stand (a waste beaker under the burette): the student fills
  // the burette, runs a little out so the meniscus is on the scale, and
  // pipettes the acid into the flask, which then goes under the burette.
  // `fillDrops` is the reading just after filling, in drops (negative: above
  // the 0.00 line); null while the burette is empty.
  const [fillDrops, setFillDrops] = useState<number | null>(null);
  const [sampleIn, setSampleIn] = useState(false);
  const sampleInRef = useRef(false);
  const fillRef = useRef<number | null>(null);
  const putSample = (on: boolean) => {
    sampleInRef.current = on;
    setSampleIn(on);
  };
  const fill = (drops: number) => {
    fillRef.current = drops;
    setFillDrops(drops);
    setDispensedDrops(0);
  };

  // Checks on what's run out (set below, each render, so they see the lab as it is now).
  const flowChecks = useRef<(dispensed: number) => void>(() => {});
  const onFlow = useCallback((dispensed: number, landed: number) => {
    if (dispensed) setDispensedDrops((d) => Math.min(CAPACITY_DROPS - (fillRef.current ?? 0), d + dispensed));
    if (landed && sampleInRef.current) setLandedDrops((l) => l + landed);
    else if (landed) setWasteDrops((w) => w + landed);
    if (dispensed) flowChecks.current(dispensed);
  }, []);
  const jumpTo = (mL: number) => {
    const drops = Math.round(mL / DROP_ML);
    if (fillRef.current === null) fill(0);
    putSample(true);
    setDispensedDrops(drops - (fillRef.current ?? 0));
    setLandedDrops(drops);
  };

  // The right hand's bench actions (goggles, indicator, filling, pipetting):
  // one at a time; the change in the lab happens when the hand does it.
  const [action, setAction] = useState<HandAction | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const runAction = (kind: HandActionKind, commit: () => void, extra: Partial<HandAction> = {}, steps: [number, () => void][] = []) => {
    if (busy.current) return;
    busy.current = true;
    setAction({ kind, startedAt: performance.now(), ...extra });
    const t = ACTION_TIMES[kind];
    const at = (s: number, f: () => void) => timers.current.push(window.setTimeout(f, s * 1000));
    at(t.commit, commit);
    for (const [s, f] of steps) at(s, f);
    at(t.end, () => {
      busy.current = false;
      setAction(null);
    });
  };

  // Stopcock (0 closed … 1 fully open) and swirling, read every frame by the scene.
  const [opening, setOpening] = useState(0);
  const stopcock = useRef(0);
  const swirling = useRef(false);
  const [swirlingOn, setSwirlingOn] = useState(false);
  const setOpen = (v: number) => {
    const x = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
    // Opening it from the bench eases in close, to see the drops and the color.
    if (x > 0 && stopcock.current === 0 && view === "overview") setView("titrate");
    stopcock.current = x;
    setOpening(x);
  };
  const setSwirl = (on: boolean) => {
    // Only a flask under the burette, and not while the hand is busy.
    if (on && (!sampleInRef.current || busy.current)) return;
    swirling.current = on;
    setSwirlingOn(on);
  };

  // The attempt record (lib/labs/titration/attempt): the results table fills it.
  const [attempt, setRecord] = useState<AttemptRecord>(() => startAttempt({ unknown, mode: "guided" }));
  /** Adds to the attempt record. Once handed in (ended), it no longer changes. */
  const setAttempt = useCallback((add: (a: AttemptRecord) => AttemptRecord) => setRecord((a) => (a.header.endedAt === null ? add(a) : a)), []);
  // The end of a guided run (lab-report.tsx): the results sheet's answers so far, and whether it's open.
  const [draft, setDraft] = useState<Record<string, AnswerValue>>({});
  const [reportOpen, setReportOpen] = useState(false);
  const [calculated, setCalculated] = useState<number[]>([]);
  const [selected, setSelected] = useState<Cell | null>({ column: 0, field: "initialReadingML" });
  // Readings Salty has questioned (picks his next "Are you sure?"; saved with the bench).
  const misreads = useRef(0);

  // Saving (docs/lab-attempts-design.md): a student's attempt is saved as they
  // go and comes back where they left it. A teacher's Preview, the test panel,
  // or a server that can't be reached run the lab unsaved, with a note saying so.
  const saving = access.saves && !dev && !access.preview;
  const syncRef = useRef<AttemptSync | null>(null);
  const [saveNote, setSaveNote] = useState<"preview" | "unsaved" | null>(saving ? null : "preview");
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("saved");
  const [connecting, setConnecting] = useState(false);
  const [resumed, setResumed] = useState(false);
  // The score the server worked out and stored (a saved guided attempt), and handing in.
  const [serverScore, setServerScore] = useState<Score | null>(null);
  const [scoring, setScoring] = useState(false);
  const [handInError, setHandInError] = useState<string | null>(null);
  // Free play: Finish (in the Menu), then its report.
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [freeReportOpen, setFreeReportOpen] = useState(false);
  useEffect(() => () => syncRef.current?.stop(), []);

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
        void syncRef.current?.saveOnLeave();
        setSwirl(false);
        setReady(false);
        setStarted(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  // Test panel checkpoints (see below), cleared for a new attempt.
  const [checkpoints] = useState(() => createCheckpoints<Saved>());
  /** An unsaved attempt, kept in the page only (Preview, the test panel, or no server). */
  const startLocal = (chosen: Mode) => {
    setMode(chosen);
    setRecord(startAttempt({ unknown, mode: chosen }));
    setDraft({});
    setResumed(false);
    setServerScore(null);
    setFreeReportOpen(false);
    checkpoints.clear();
  };
  /** The student's attempt in this mode from the server: resumed, or a new one (`startNew` abandons the old one). */
  const begin = async (chosen: Mode, startNew: boolean) => {
    setConnecting(true);
    syncRef.current?.stop();
    syncRef.current = null;
    const r = await startLabAttempt(chosen, startNew, chosen === "guided" ? assignmentId : null).catch(() => ({ error: "unavailable" as const }));
    if ("error" in r) {
      setSaveNote(r.error === "not_student" ? "preview" : "unsaved");
      startLocal(chosen);
    } else {
      setSaveNote(null);
      applySaved(r.attempt);
    }
    setConnecting(false);
  };
  const goFullScreen = async () => {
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
  const enterLab = async (chosen: Mode) => {
    const fresh = chosen !== mode || attempt.events.length === 0 || attempt.header.endedAt !== null;
    // Full screen first: the browser allows it only straight after the click.
    await goFullScreen();
    if (saving && (fresh || !syncRef.current)) {
      // "Start a new attempt instead" (on the lab page) applies to the first entry only.
      const abandon = startNew.current;
      startNew.current = false;
      await begin(chosen, abandon);
    }
    else if (fresh) startLocal(chosen);
  };
  const leaveLab = () => {
    void syncRef.current?.saveOnLeave();
    // Back to the lab page (your attempts, the report); the test tools' page stays.
    if (onlyMode) router.push(labPageHref("titration", assignmentId));
    setConfirmLeave(false);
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
    if (dev) Object.assign(window, { __labRadioMeasure: measureChannel, __labRadioWav: channelWav });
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
  // The scale reading (to the drop): where it was filled to, plus what's run out since.
  const reading = fillDrops === null ? 0 : Math.round((fillDrops + dispensedDrops) * DROP_ML * 100) / 100;
  const remainingDrops = fillDrops === null ? 0 : CAPACITY_DROPS - fillDrops - dispensedDrops;
  const pH = flaskPH({ acidConcentrationM: concentration, baseVolumeML: landedML });
  const color = indicator === "none" ? null : indicatorColor(indicator, pH);
  const flaskVolume = sampleIn ? ANALYTE_VOLUME_ML + landedML : 0;
  const wasteML = wasteDrops * DROP_ML;

  // ---------------------------------------------------------------- Salty (guided mode)
  const snapshot = useMemo<LabSnapshot>(
    () => ({
      view,
      goggles,
      indicator: indicator === "none" ? null : indicator,
      stopcockOpen: opening > 0,
      buretteFilled: fillDrops !== null,
      sampleIn,
      swirling: swirlingOn,
      landedML,
      equivalenceML: (concentration * ANALYTE_VOLUME_ML) / TITRANT_CONCENTRATION_M,
      readingML: reading,
      buretteEmpty: fillDrops !== null && remainingDrops <= 0,
      trials: attempt.trials,
      calculated,
    }),
    [view, goggles, indicator, opening, fillDrops, sampleIn, swirlingOn, landedML, concentration, reading, remainingDrops, attempt.trials, calculated],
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
  }, [guide.fired, setAttempt]);

  // ---------------------------------------------------------------- The end: results sheet, then the report
  // When Salty has finished (guided), the results sheet opens: the student's
  // calculations and his questions. Handing it in ends the attempt; the score
  // comes from the scoring module, by area, with what lost points.
  const runOver = guided && started && guide.phase === "end";
  const [sheetShown, setSheetShown] = useState(false);
  if (runOver !== sheetShown) {
    setSheetShown(runOver);
    if (runOver) setReportOpen(true);
  }
  /**
   * Ends the attempt. A saved one ends on the server, which reveals the
   * unknown and (guided) scores it there (docs/lab-attempts-design.md §5.2);
   * an unsaved one ends here. False if it didn't go through.
   */
  const finish = async (final: AttemptRecord): Promise<boolean> => {
    const sync = syncRef.current;
    if (!sync) {
      setRecord(endAttempt(final));
      return true;
    }
    setScoring(true);
    setHandInError(null);
    await sync.settle();
    const input = {
      attemptId: final.header.attemptId,
      revision: sync.revision,
      tabId: sync.tabId,
      events: final.events.filter((e) => e.seq > sync.lastSeq),
      trials: final.trials,
      answers: final.answers,
    };
    const failed = { error: "unavailable" as const };
    let r = await handInLabAttempt(input).catch(() => failed);
    // Already handed in (the reply to an earlier try was lost): fetch it.
    if ("error" in r && r.error === "ended") r = await getLabAttempt(input.attemptId).catch(() => failed);
    setScoring(false);
    if ("error" in r) {
      setHandInError(
        r.error === "elsewhere"
          ? "This lab is open in another tab or window, so it can't be handed in here."
          : "That didn't go through. Check your connection and try again.",
      );
      return false;
    }
    sync.stop();
    syncRef.current = null;
    setRecord(recordOf(r.attempt, LAB_VERSION));
    setServerScore(r.score);
    return true;
  };
  // "Check my answers" (results sheet): each calculation filled in, changed
  // since its last check and not locked gets a check, logged for scoring.
  const checks = Object.fromEntries(CALCULATION_IDS.map((id) => [id, checkState(attempt, id)])) as Record<(typeof CALCULATION_IDS)[number], ReturnType<typeof checkState>>;
  const checkAnswers = () => {
    setAttempt((a) =>
      CALCULATION_IDS.reduce((r, id) => {
        const st = checkState(r, id);
        const text = String(draft[ANSWER_IDS[id]] ?? "").trim();
        if (st.locked || !text || text === st.lastText) return r;
        const { ok, off } = checkAnswer(r, draft, id);
        return logEvent(r, "answer_checked", { answer: id, text, ok, off });
      }, a),
    );
  };
  const handIn = () => {
    if (attempt.header.endedAt !== null || scoring) return;
    void finish(Object.entries(draft).reduce((r, [id, v]) => setAnswer(r, id, v), logEvent(attempt, "hand_in")));
  };
  // The server's score for a saved attempt; worked out here for an unsaved one
  // (the same module, the same record, so the same result).
  const score = attempt.header.endedAt !== null ? (serverScore ?? scoreAttempt(attempt, SALTY_QUESTIONS)) : null;
  /** Free play's end (the Menu's Finish): no score, a report of the readings and results. */
  const finishFreePlay = async () => {
    if (scoring) return;
    if (attempt.header.endedAt === null && !(await finish(logEvent(attempt, "finish")))) return;
    setConfirmFinish(false);
    setFreeReportOpen(true);
  };
  const closeReport = () => {
    setReportOpen(false);
    labRef.current?.focus({ preventScroll: true });
  };

  // ---------------------------------------------------------------- Jump to a step (test panel)
  // Any step of the guided lab, past or future. A step already reached comes
  // back as the student left it (saved at the start of each step); any other
  // is set up as if every step before it had been done right (jump.ts).
  type Saved = {
    view: View;
    goggles: boolean;
    indicator: IndicatorChoice;
    fillDrops: number | null;
    dispensedDrops: number;
    landedDrops: number;
    wasteDrops: number;
    sampleIn: boolean;
    trials: AttemptRecord["trials"];
    calculated: number[];
    selected: Cell | null;
    guide: GuideView;
    snapshot: LabSnapshot;
  };
  const latest = useRef<Saved | null>(null);
  useEffect(() => {
    latest.current = { view, goggles, indicator, fillDrops, dispensedDrops, landedDrops, wasteDrops, sampleIn, trials: attempt.trials, calculated, selected, guide: store.getState(), snapshot };
  });
  // What a save sends (attempt-sync.ts): the record, the answers so far, and the bench to resume from.
  const syncNow = useRef<SyncSnapshot | null>(null);
  useEffect(() => {
    const ended = guide.phase === "end";
    const resume: ResumeState = {
      v: 1,
      stepId: guided && !ended ? (SALTY_SCRIPT.steps[guide.step]?.id ?? null) : null,
      fired: guide.fired,
      goggles,
      indicator: indicator === "none" ? null : indicator,
      fillDrops,
      dispensedDrops,
      landedDrops,
      wasteDrops,
      sampleIn,
      calculated,
      selected,
      misreads: misreads.current,
    };
    syncNow.current = { events: attempt.events, trials: attempt.trials, answers: guided ? draft : {}, resume };
  });
  // When to save (§4.2): at once for the moments a student would hate to
  // repeat; anything else within 10 seconds.
  const seenEvents = useRef(0);
  useEffect(() => {
    const fresh = attempt.events.slice(seenEvents.current);
    seenEvents.current = attempt.events.length;
    const sync = syncRef.current;
    if (!sync || !fresh.length) return;
    if (fresh.some((e) => SAVE_AT_ONCE.has(e.type))) void sync.saveNow();
    else sync.changed();
  }, [attempt.events]);
  useEffect(() => {
    if (syncRef.current && started) void syncRef.current.saveNow();
  }, [guide.step, reportOpen, started]);
  useEffect(() => {
    syncRef.current?.changed();
  }, [draft, goggles, indicator, fillDrops, dispensedDrops, landedDrops, wasteDrops, sampleIn, calculated, selected, guide.fired]);
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === "hidden") void syncRef.current?.saveOnLeave();
    };
    const gone = () => void syncRef.current?.saveOnLeave();
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", gone);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", gone);
    };
  }, []);

  const markKey = dev && immersive && started && guided ? `step-${guide.step}` : null;
  useEffect(() => {
    if (markKey && latest.current) checkpoints.mark(markKey, () => markKey, latest.current);
  }, [markKey, checkpoints]);
  const stepOf = (key: string) => Number(key.split("-")[1]);
  const jumpToStep = (index: number) => {
    const eq = snapshot.equivalenceML;
    const reached = guided ? checkpoints.getState().find((c) => stepOf(c.key) === index) : undefined;
    let x: Saved;
    if (reached) {
      checkpoints.rewind(reached.id);
      x = reached.state;
    } else {
      // Not reached yet (or free play): set up as if every earlier step was done right.
      checkpoints.keep((c) => stepOf(c.key) < index);
      const b = benchAtStep(SALTY_SCRIPT, index, eq);
      const s = snapshotOf(b, eq);
      const g = { ...startGuide(), step: index };
      const first = currentLine(SALTY_SCRIPT, g);
      x = {
        view: "overview",
        goggles: b.goggles,
        indicator: b.indicator ?? "none",
        fillDrops: b.fillDrops,
        dispensedDrops: b.dispensedDrops,
        landedDrops: b.landedDrops,
        wasteDrops: b.wasteDrops,
        sampleIn: b.sampleIn,
        trials: b.trials,
        calculated: b.calculated,
        selected: b.selected,
        guide: { guide: g, said: first ? { seq: 0, line: first, text: resolve(first.text, s) } : null },
        snapshot: s,
      };
    }
    applyBench(x);
    setAttempt((a) => logEvent({ ...a, trials: x.trials }, "test_jump", { step: SALTY_SCRIPT.steps[index]?.id ?? "end" }));
    if (guided) {
      logged.current = x.guide.guide.fired.length;
      store.restore(x.guide, x.snapshot);
    }
    showToast(`Jumped to step ${index + 1}: ${STEP_NAMES[index] ?? "the end"}`);
  };
  /** Puts the bench as `x` has it, stopping whatever's going on (a hand action, the flow, swirling). */
  const applyBench = (x: Omit<Saved, "trials" | "guide" | "snapshot">) => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    busy.current = false;
    setAction(null);
    setOpen(0);
    setSwirl(false);
    setView(x.view);
    setGoggles(x.goggles);
    setIndicator(x.indicator);
    fillRef.current = x.fillDrops;
    setFillDrops(x.fillDrops);
    setDispensedDrops(x.dispensedDrops);
    setLandedDrops(x.landedDrops);
    setWasteDrops(x.wasteDrops);
    putSample(x.sampleIn);
    setCalculated(x.calculated);
    setSelected(x.selected);
  };

  // ---------------------------------------------------------------- A saved attempt (docs/lab-attempts-design.md §4)
  /**
   * Opens an attempt from the server: its record, the bench as last saved
   * (anything in motion stops), and Salty at the saved step, from its first
   * line, after "Welcome back". A new attempt starts at the beginning.
   */
  const applySaved = (saved: SavedAttempt) => {
    const sim = saved.sim ?? unknown.concentrationM;
    setUnknown({ concentrationM: sim, seed: 0 });
    setConcentrationText(sim.toFixed(3));
    setMode(saved.mode);
    checkpoints.clear();
    setServerScore(null);
    setHandInError(null);
    setFreeReportOpen(false);
    const back = saved.events.length > 0;
    setResumed(back);
    seenEvents.current = 0;
    const record = recordOf(saved, LAB_VERSION, sim);
    setRecord(back ? logEvent(record, "resumed", { revision: saved.revision }) : record);
    setDraft(saved.answers);

    const eq = (sim * ANALYTE_VOLUME_ML) / TITRANT_CONCENTRATION_M;
    const r = saved.resume;
    const start = benchAtStep(SALTY_SCRIPT, 0, eq);
    const b = r
      ? { goggles: r.goggles, fillDrops: r.fillDrops, dispensedDrops: r.dispensedDrops, sampleIn: r.sampleIn, landedDrops: r.landedDrops, wasteDrops: r.wasteDrops, indicator: r.indicator, trials: saved.trials, calculated: r.calculated, selected: r.selected }
      : { ...start, trials: saved.trials };
    applyBench({ ...b, view: "overview", indicator: b.indicator ?? "none" });
    misreads.current = r?.misreads ?? 0;
    if (saved.mode === "guided") {
      const steps = SALTY_SCRIPT.steps;
      // By step id, so a script change between visits can't land on the wrong step.
      // A step that no longer exists: that trial's first step (or the start).
      let index = 0;
      if (r?.stepId) {
        index = steps.findIndex((st) => st.id === r.stepId);
        const trial = /-(\d+)$/.exec(r.stepId)?.[1];
        if (index < 0) index = Math.max(0, trial ? steps.findIndex((st) => st.id.endsWith(`-${trial}`)) : 0);
      }
      const finished = r !== null && r.stepId === null;
      const g = finished
        ? { ...startGuide(), step: steps.length - 1, phase: "end" as const, fired: r.fired }
        : { ...startGuide(), step: index, fired: r?.fired ?? [] };
      const s = snapshotOf(b, eq);
      const first = currentLine(SALTY_SCRIPT, g);
      logged.current = g.fired.length;
      store.restore({ guide: g, said: first ? { seq: 0, line: first, text: resolve(first.text, s) } : null }, s);
      if (back && !finished) store.say(WELCOME_BACK);
    }
    syncRef.current = createAttemptSync({
      attemptId: saved.attemptId,
      revision: saved.revision,
      lastSeq: saved.lastEventSeq,
      read: () => syncNow.current!,
      onStatus: setSyncStatus,
    });
    setSyncStatus("saved");
  };

  const line = guided ? currentLine(SALTY_SCRIPT, guide) : null;
  // An object tabbed to takes Enter (so Salty's bubble doesn't offer it).
  const pickFocused = useSyncExternalStore(picks.subscribe, () => picks.getState().focused !== null, () => false);
  const task = guided ? currentTask(SALTY_SCRIPT, guide) : null;
  const voice = useRef(0);
  const portraitSlot = useRef<HTMLButtonElement>(null);
  // 3D Salty in view (his portrait shows only when he isn't).
  const [saltyVisible, setSaltyVisible] = useState(true);
  // The tracker: where the student is, a dot per trial (Rough = trial 1, then 2–4), and the task.
  const stepId = SALTY_SCRIPT.steps[guide.step]?.id;
  const trialNow = stepId === undefined || stepId === "wrap-up" ? 5 : Number(stepId.split("-")[1]) || 0;
  const dots: TrialDot[] = ["Rough", "1", "2", "3"].map((label, i) => ({ label, state: i + 1 < trialNow ? "done" : i + 1 === trialNow ? "current" : "todo" }));
  // A task on something on the bench (a bottle, the goggles) while looking
  // closely at something else: the way back to the bench is the next step.
  const onBench = task?.at === "goggles" || task?.at === "naoh" || task?.at === "hcl" || task?.at === "indicator";
  const benchInView = view === "overview" || (view === "indicators" && task?.at === "indicator");
  const next: Highlight | undefined = task?.highlight ?? (onBench && !benchInView ? "view-overview" : undefined);
  const highlight = (id: Highlight) => (next === id ? HIGHLIGHT : "");
  const nudge = (id: Highlight, from: "above" | "below") => (next === id ? <Nudge from={from} /> : null);
  // A view to go to: an arrow on its object when it's in view (from the
  // bench, or the flask from the titration close-up); otherwise the way
  // there is back to the bench first.
  const viewTask = next ? VIEW_TASKS[next] : undefined;
  const viewMark = viewTask && view !== viewTask.view && (view === "overview" || (viewTask.mark === "flask" && view === "titrate")) ? viewTask.mark : null;
  const backNext = next === "view-overview" || (viewTask !== undefined && view !== viewTask.view && viewMark === null);
  const watch: Target | null = opening > 0 ? "flask" : (task?.at ?? (task?.highlight ? WATCH[task.highlight] : null));

  /** Salty replies at once (guided; a newer reply replaces an older one), or a short note does (free play). */
  const tell = (lines: Parameters<typeof store.say>[0], note: string) => (guided ? store.say(lines, REPLIES) : showToast(note));
  const handBusy = () => tell(HAND_BUSY, "One thing at a time: let your hand finish.");

  // The controls, with a reason when a step isn't ready yet (never a click that does nothing).
  const stopcockTries = useRef(0);
  const lastRefusal = useRef(0);
  const tryOpen = (v: number) => {
    if (v > 0 && stopcock.current === 0 && fillDrops === null) return tell(BURETTE_EMPTY, "The burette is empty. Click the NaOH bottle to fill it first.");
    // Guided: the stopcock opens only to bring the meniscus onto the scale, and to titrate.
    const reply = guided && v > 0 && stopcock.current === 0 ? stopcockReply(stepId, stopcockTries.current) : null;
    if (reply) {
      // A drag on the slider is many tries in one: one reply (and one mistake, scoring.ts) per go.
      const now = performance.now();
      if (now - lastRefusal.current > 1500) {
        stopcockTries.current += 1;
        setAttempt((a) => logEvent(a, "stopcock_refused", { step: stepId }));
        store.say(reply, REPLIES);
      }
      lastRefusal.current = now;
      return;
    }
    setOpen(v);
  };
  // At the computer both hands are on the keyboard: no swirling there.
  const atComputer = view === "monitor";
  const goToView = (v: View) => {
    if (v === "monitor") setSwirl(false);
    setView(v);
    // The keys stay with the lab (the Back chip goes, and the results table's reading box is left behind).
    // At the computer, the reading box takes them.
    if (v !== "monitor") labRef.current?.focus({ preventScroll: true });
  };
  const trySwirl = () => {
    if (swirling.current) return setSwirl(false);
    if (atComputer) return;
    if (!sampleIn) return tell(NOTHING_TO_SWIRL, "The flask is empty: nothing to swirl yet. Pipette the acid in first.");
    if (busy.current) return handBusy();
    setSwirl(true);
  };
  /**
   * The trial under way and not finished (no final reading yet), which New
   * trial would start over rather than leave behind. Guided: the trial of
   * the step Salty is on, once its flask is set up (before New trial in an
   * accurate trial's first step, the bench still holds the last trial).
   * Free play: a trial with an initial reading and no final one.
   */
  const openTrial = (): number | null => {
    if (guided) {
      const m = /^([a-z]+)-(\d+)$/.exec(SALTY_SCRIPT.steps[guide.step]?.id ?? "");
      if (!m || m[1] === "fresh" || !sampleIn) return null;
      const n = Number(m[2]);
      return attempt.trials.find((t) => t.trial === n)?.finalReadingML != null ? null : n;
    }
    return attempt.trials.find((t) => t.initialReadingML !== null && t.finalReadingML === null)?.trial ?? null;
  };
  useEffect(() => {
    flowChecks.current = (dispensed: number) => {
      if (fillDrops === null || stopcock.current === 0) return;
      const nowML = (fillDrops + dispensedDrops + dispensed) * DROP_ML;
      // The burette runs dry with the stopcock open: it closes, and the run
      // can't give a titre. Guided, Salty asks for the trial to start over
      // ("ran-out", from the snapshot); free play, a note.
      if (remainingDrops - dispensed <= 0) {
        setOpen(0);
        const trial = openTrial();
        setAttempt((a) => logEvent(a, "burette_ran_out", { trial }));
        if (!guided) showToast(trial !== null ? "The burette's run dry. Click New trial to start this trial over." : "The burette's run dry. Click New trial for a refill.");
        return;
      }
      // Guided, bringing the meniscus onto the scale: well past the 0.00 line
      // is NaOH wasted (enough of it empties the burette), so the stopcock
      // closes and Salty says so. It counts as opening the stopcock too early (scoring.ts).
      if (guided && stepId === "drain-1" && nowML > DRAIN_LIMIT_ML + 1e-9) {
        setOpen(0);
        setAttempt((a) => logEvent(a, "drained_too_far", { readingML: Math.round(nowML * 100) / 100 }));
        store.say(DRAINED_TOO_FAR, REPLIES);
      }
    };
  });
  const tryNewTrial = () => {
    // Guided: the rough trial is set up by hand first.
    if (guided && !sampleIn) return tell(NEW_TRIAL_NOT_YET, "");
    const open = openTrial();
    if (open !== null) return setConfirmRestart(open);
    newTrial();
  };

  const onGoggles = () =>
    busy.current ? handBusy() : runAction("goggles", () => {
      setGoggles(true);
      setAttempt((a) => logEvent(a, "put_on_goggles"));
      if (!guided) showToast("Goggles on.");
    });
  const onIndicator = (id: IndicatorId) => {
    if (busy.current) return handBusy();
    // From further away, the first click takes a closer look (the labels are small).
    if (view !== "indicators") {
      setView("indicators");
      return;
    }
    if (guided && id !== "phenolphthalein") {
      store.say(WRONG_INDICATOR, REPLIES);
      return;
    }
    if (!sampleIn) {
      // A technique check (scoring.ts): indicator goes in after the sample.
      setAttempt((a) => logEvent(a, "action_refused", { reason: "indicator_no_sample" }));
      return tell(NO_SAMPLE_YET, "The flask is empty. Pipette the acid in first.");
    }
    if (indicator !== "none") {
      if (guided) store.say(INDICATOR_ALREADY_IN, REPLIES);
      else showToast(`This flask already has ${INDICATORS[indicator].name.toLowerCase()}. Start a new trial for a fresh flask.`);
      return;
    }
    runAction(
      "indicator",
      () => {
        setIndicator(id);
        setAttempt((a) => logEvent(a, "add_indicator", { indicator: id, drops: 2 }));
        showToast(`Added 2 drops of ${INDICATORS[id].name.toLowerCase()}.`);
      },
      { indicator: id },
      // Once the dropper is out of the bottle, follow it to the flask.
      [[1.0, () => setView((v) => (v === "indicators" ? "titrate" : v))]],
    );
  };
  // Filling the burette: poured through a funnel to just above the 0.00 line.
  const onNaOH = () => {
    if (busy.current) return handBusy();
    if (fillDrops !== null) {
      // Mid-trial, a refill means starting the trial over (or its initial reading would no longer hold).
      const open = openTrial();
      if (open !== null) return setConfirmRestart(open);
      // Run dry between trials (free play): filled again, as from empty.
      if (remainingDrops > 0) return tell(ALREADY_FILLED, "The burette is already filled. Click New trial for a refill.");
    }
    if (opening > 0) {
      // A technique check (scoring.ts): the stopcock is closed while filling.
      setAttempt((a) => logEvent(a, "action_refused", { reason: "fill_stopcock_open" }));
      return tell(FILL_STOPCOCK_OPEN, "Close the stopcock first, or the NaOH will run straight through.");
    }
    runAction("naoh", () => {
      const above = -(6 + Math.floor(Math.random() * 12));
      fill(above);
      setAttempt((a) => logEvent(a, "fill_burette", { readingML: above * DROP_ML }));
    });
  };
  // Pipetting exactly 25.00 mL of the unknown into the flask, which then goes under the burette.
  const onHCl = () => {
    if (busy.current) return handBusy();
    if (sampleIn) return tell(SAMPLE_ALREADY_IN, "The flask already has its sample. Click New trial for a fresh one.");
    // Guided rough trial: the acid goes in last (burette filled, on the scale, starting reading recorded), so nothing run out lands in it.
    const initialIn = attempt.trials.some((t) => t.trial === 1 && t.initialReadingML !== null);
    if (guided && (fillDrops === null || reading < 0 || !initialIn)) return tell(ACID_TOO_EARLY, "");
    runAction("hcl", () => {
      putSample(true);
      setLandedDrops(0);
      setAttempt((a) => logEvent(a, "pipette_sample", { volumeML: ANALYTE_VOLUME_ML }));
    });
  };
  // A fresh 25.00 mL sample in a clean flask, and the burette refilled to 0.00 mL (done for the student, to save time).
  const newTrial = () => {
    setOpen(0);
    fill(0);
    putSample(true);
    setLandedDrops(0);
    setIndicator("none");
    setAttempt((a) => logEvent(a, "new_trial"));
    showToast("Fresh 25.00 mL sample in a clean flask; burette refilled to 0.00 mL.");
  };
  /**
   * Starts an unfinished trial over: its readings are cleared, the flask
   * gets a fresh 25.00 mL sample and the burette is refilled to 0.00 mL. The
   * trial keeps its number, and costs nothing by itself (mistakes made
   * before it still count). Guided: Salty goes back to that trial's initial
   * reading.
   */
  const restartTrial = (trial: number) => {
    setConfirmRestart(null);
    // Whatever the hand was doing stops (its change would land on the fresh flask).
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    busy.current = false;
    setAction(null);
    setOpen(0);
    setSwirl(false);
    fill(0);
    putSample(true);
    setLandedDrops(0);
    setIndicator("none");
    const clear = (trials: AttemptRecord["trials"]) => trials.map((t) => (t.trial === trial ? { ...t, initialReadingML: null, finalReadingML: null } : t));
    setAttempt((a) => logEvent({ ...a, trials: clear(a.trials) }, "trial_restarted", { trial }));
    const left = calculated.filter((n) => n !== trial);
    setCalculated(left);
    setSelected({ column: trial - 1, field: "initialReadingML" });
    if (guided) {
      store.restart(
        restartStep(trial),
        { ...snapshot, indicator: null, stopcockOpen: false, buretteFilled: true, sampleIn: true, swirling: false, landedML: 0, readingML: 0, trials: clear(attempt.trials), calculated: left },
        restarted(trial),
      );
    } else {
      const name = trialTitle(trial);
      showToast(`${name[0].toUpperCase()}${name.slice(1)} started over: fresh 25.00 mL sample, burette refilled to 0.00 mL.`);
    }
    labRef.current?.focus({ preventScroll: true });
  };

  // The things to click in the lab (pick.tsx), in Tab order: what each is called and does.
  useEffect(() => {
    const items: Record<string, PickItem> = {
      ...(goggles ? {} : { goggles: { label: "Safety goggles: put them on", activate: onGoggles } }),
      naoh: { label: "0.100 M NaOH: fill the burette", activate: onNaOH },
      hcl: { label: "Unknown HCl: pipette 25.00 mL into the flask", activate: onHCl },
      // Not from their own close-ups (there's nowhere closer to go).
      ...(view === "burette" ? {} : { burette: { label: "Burette: read the volume", activate: () => goToView("burette") } }),
      ...(view === "flask" ? {} : { flask: { label: "Flask: take a closer look", activate: () => goToView("flask") } }),
      ...Object.fromEntries(
        BOTTLE_ORDER.map((id) => [`indicator-${id}`, { label: `${INDICATORS[id].name}: ${view === "indicators" ? "add 2 drops" : "take a closer look"}`, activate: () => onIndicator(id) }]),
      ),
      ...(view === "monitor" ? {} : { computer: { label: "Computer: record your readings", activate: () => goToView("monitor") } }),
      radio: { label: `Radio (${channel === "off" ? "off" : channelName}): next channel`, activate: nextChannel },
      ...(guided ? { salty: { label: "Salty: hear that again", activate: store.replay } } : {}),
    };
    picks.setItems(items);
  });

  // For checks (test panel only): the bench actions, without clicking the 3D objects.
  useEffect(() => {
    if (dev) Object.assign(window, { __labAct: { goggles: onGoggles, naoh: onNaOH, hcl: onHCl, indicator: onIndicator, open: setOpen, newTrial: tryNewTrial }, __labPicks: picks });
  });

  // Ignore the loading stutter: no step-down while loading, or in the first 6 seconds after.
  const onDecline = useCallback(() => {
    if (forced || graphics !== "auto" || !started) return;
    if (performance.now() - enteredAt.current < 6000) return;
    setAutoQuality((q) => stepDown(q));
  }, [forced, graphics, started]);

  // Typed readings. Guided: one more than a drop off (or off the scale) isn't
  // recorded; Salty asks the student to look again. Free play: what's typed
  // is recorded. Every entry is logged, for scoring.
  const onRecord = (typed: number) => {
    if (!selected) return false;
    const trial = selected.column + 1;
    const detail = { trial, field: selected.field, typedML: typed, readingML: reading, buretteFilled: fillDrops !== null };
    if (guided) {
      const offScale = fillDrops === null || reading < 0;
      const wrong = offScale || Math.abs(typed - reading) > DROP_ML + 1e-9;
      if (wrong) {
        setAttempt((a) => logEvent(a, "reading_rejected", { ...detail, reason: offScale ? "off_scale" : "misread" }));
        store.say(offScale ? READING_OFF_SCALE : WRONG_READING[misreads.current++ % WRONG_READING.length], REPLIES);
        return false;
      }
    }
    // A final reading must be past the initial one (and an initial one before the final), or the titre would be zero or less.
    const row = attempt.trials.find((t) => t.trial === trial);
    const outOfOrder =
      selected.field === "finalReadingML"
        ? row?.initialReadingML != null && typed <= row.initialReadingML + 1e-9
        : row?.finalReadingML != null && typed >= row.finalReadingML - 1e-9;
    if (outOfOrder) {
      setAttempt((a) => logEvent(a, "reading_refused", { ...detail, reason: "out_of_order" }));
      tell(READING_OUT_OF_ORDER, "The final reading must be bigger than the initial one. Check the burette again.");
      return false;
    }
    // Right now: no more "are you sure?" about the earlier tries.
    if (guided) store.say([], READING_REPLIES);
    setAttempt((a) =>
      logEvent(recordTrial(a, { trial, rough: selected.column === 0, [selected.field]: typed }), "record_reading", {
        ...detail,
        correct: fillDrops !== null && Math.abs(typed - reading) <= DROP_ML + 1e-9,
        // For scoring the endpoint: what's in the flask as the final reading goes in, against what it needed.
        ...(selected.field === "finalReadingML" ? { flaskML: landedML, equivalenceML: snapshot.equivalenceML } : {}),
      }),
    );
    setCalculated((c) => c.filter((n) => n !== trial));
    if (selected.field === "initialReadingML") setSelected({ column: selected.column, field: "finalReadingML" });
    // Free play: too little NaOH left for this trial (the expected endpoint, with 3.00 mL to spare)?
    // Guided runs can't get there: the drain step stops at 2.00 mL, and each accurate trial starts full.
    if (!guided && selected.field === "initialReadingML" && remainingDrops * DROP_ML < snapshot.equivalenceML + 3) {
      showToast("Heads up: there may not be enough NaOH left for this trial. New trial starts it over with a full burette.");
    }
    return true;
  };
  const onCalculate = () => {
    if (!selected) return;
    const trial = selected.column + 1;
    const t = attempt.trials.find((x) => x.trial === trial);
    const titre = t ? trialVolumeML(t) : null;
    if (titre === null && t?.initialReadingML != null && t.finalReadingML !== null) {
      return tell(TITRE_NOT_POSITIVE, "Those readings would give a titre of zero or less: the final reading must be bigger than the initial one.");
    }
    if (titre === null) return tell(CALCULATE_NOT_YET, "Record both readings first: the titre is final minus initial.");
    setAttempt((a) => logEvent(a, "calculate_titre", { trial, titreML: titre }));
    setCalculated((c) => (c.includes(trial) ? c : [...c, trial]));
    if (selected.column < 3) setSelected({ column: selected.column + 1, field: "initialReadingML" });
  };

  // Keyboard: the objects (Tab, Enter), views, look around, stopcock, swirl.
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    // Typing goes to the field; on a button, Space, Enter and Tab do what they do there.
    if (target.closest("input, select, textarea")) return;
    if (target.closest("button") && (e.key === " " || e.key === "Enter" || e.key === "Tab")) return;
    // A dialog is open: only ? (to close the controls) gets through.
    if ((helpOpen || confirmLeave || reportOpen || confirmRestart !== null) && e.key !== "?") return;
    if (e.key === "Tab") {
      // Through the objects in view; past the last (or before the first), on to the page's controls.
      const list = picks.tabbable();
      const at = picks.getState().focused;
      const i = at ? list.indexOf(at) : -1;
      const j = e.shiftKey ? (i === -1 ? list.length - 1 : i - 1) : i + 1;
      if (e.target === labRef.current && j >= 0 && j < list.length) {
        e.preventDefault();
        picks.focus(list[j]);
      } else picks.focus(null);
      return;
    }
    if (e.key === "Enter") {
      const at = picks.getState().focused;
      if (at) {
        // Taken here, so Salty's panel doesn't also move on.
        e.preventDefault();
        picks.activate(at);
      }
      return;
    }
    if (e.key === "?") {
      e.preventDefault();
      setHelpOpen((o) => !o);
      return;
    }
    if (e.key === "b" || e.key === "B") {
      if (view !== "overview") goToView("overview");
      return;
    }
    if (VIEW_KEYS[e.key]) {
      goToView(VIEW_KEYS[e.key]);
      return;
    }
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
      tryOpen(stopcock.current + 0.05);
    } else if (e.key === "[") {
      setOpen(stopcock.current - 0.05);
    } else if (e.key === "\\") {
      setOpen(0);
    } else if (e.key === " " || e.key === "s" || e.key === "S") {
      // Swirling is on until turned off, so the right hand keeps swirling while the left works the stopcock.
      e.preventDefault();
      if (!e.repeat) trySwirl();
    }
  };

  // The keys work wherever the focus is in the lab (after clicking Next, it's on the page itself).
  const keys = useRef(onKeyDown);
  useEffect(() => {
    keys.current = onKeyDown;
  });
  useEffect(() => {
    if (!immersive || !started) return;
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive, started]);

  // For screenshots and checks (test tools only: it holds the attempt record, unknown included).
  useEffect(() => {
    if (!dev) return;
    (window as unknown as { __labState?: object }).__labState = { reading, dispensedML, landedML, wasteML, sampleIn, filled: fillDrops !== null, pH, color, view, quality, attempt, opening, immersive };
  }, [dev, reading, dispensedML, landedML, wasteML, sampleIn, fillDrops, pH, color, view, quality, attempt, opening, immersive]);

  const description =
    `3D titration lab. ${fillDrops === null ? "The burette is empty" : reading < 0 ? "The burette's meniscus is above the 0.00 line" : `The burette reads ${formatReading(reading)} mL`}. ` +
    `The stopcock is ${flowLabel(opening).toLowerCase()}. ` +
    (sampleIn
      ? `The flask holds ${flaskVolume.toFixed(2)} mL${indicator === "none" ? " with no indicator" : ` with ${INDICATORS[indicator].name.toLowerCase()}`}. `
      : "The flask is empty, beside the stand; a waste beaker is under the burette. ") +
    `Looking at ${VIEW_NAMES[view]}.`;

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
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-white">Acid–base titration</h2>
            {/* The briefing every lab gives before its procedure (Salty says it too, in guided mode). */}
            <p className="mt-3 text-slate-100">{briefing.goal.text}</p>
            <div className="mt-4 rounded-lg bg-white/10 p-4 text-left text-sm text-slate-200" data-testid="lab-briefing">
              <p>{briefing.why.map((p) => p.text).join(" ")}</p>
              <dl className="mt-3 space-y-1.5">
                {briefing.ideas.map((idea) => (
                  <div key={idea.term}>
                    <dt className="inline font-semibold text-white">{idea.term}: </dt>
                    <dd className="inline">{idea.text}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3">{briefing.plan.map((p) => p.text).join(" ")}</p>
            </div>
            <p className="mt-3 text-sm text-slate-300">The lab opens in full screen.</p>
            <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              {onlyMode !== "free_play" && (
                <button
                  type="button"
                  onClick={() => enterLab("guided")}
                  className="inline-flex flex-col items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-semibold text-brand-700 shadow-md transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  data-testid="enter-lab"
                >
                  Guided, with Salty
                  <span className="text-xs font-normal text-slate-500">Step by step with your lab partner</span>
                </button>
              )}
              {onlyMode !== "guided" && (
                <button
                  type="button"
                  onClick={() => enterLab("free_play")}
                  className="inline-flex flex-col items-center justify-center rounded-lg px-6 py-3 text-base font-semibold text-white ring-1 ring-white/60 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  data-testid="enter-free-play"
                >
                  Free play
                  <span className="text-xs font-normal text-slate-300">Choose your own indicator</span>
                </button>
              )}
            </div>
            <p className="mt-3 text-xs text-slate-300">Press Esc to leave full screen at any time.</p>
            {onlyMode && (
              <a href={labPageHref("titration", assignmentId)} className="mt-4 inline-block text-sm font-medium text-white underline-offset-2 hover:underline" data-testid="back-to-lab-page">
                ← Back to the lab page
              </a>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${description} Tab moves between the things you can use, Enter uses one; B goes back to the bench; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            // The pointer takes over from Tab; clicking the lab gives it the keys.
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) labRef.current?.focus({ preventScroll: true });
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0">
            <LabCanvas
              readingML={reading}
              buretteFilled={fillDrops !== null}
              sampleIn={sampleIn}
              wasteML={wasteML}
              action={action}
              reagents={{ mark: task?.at === "naoh" ? "naoh" : task?.at === "hcl" ? "hcl" : null }}
              stopcock={stopcock}
              remainingDrops={remainingDrops}
              flaskVolumeML={flaskVolume}
              swirling={swirling}
              liquidColor={color}
              swirls={indicator === "phenolphthalein"}
              view={view}
              quality={quality}
              onDecline={onDecline}
              onFlow={onFlow}
              fpsRef={fpsRef}
              results={{ trials: attempt.trials, calculated, selected, onSelect: setSelected, onRecord, onCalculate, showMean: !guided }}
              orbit={orbit}
              onReady={onReady}
              gloved
              bench={{
                gogglesOnBench: !goggles,
                mark: task?.at === "goggles" ? "goggles" : task?.at === "indicator" ? "indicator" : null,
                radio: { channel: channelName, on: channel !== "off" },
              }}
              viewMark={viewMark}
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
                      slot: portraitSlot,
                      onVisible: setSaltyVisible,
                      keepClear: task ? (task.at ?? (task.highlight ? WATCH[task.highlight] : null)) : null,
                    }
                  : null
              }
            />
          </div>

          <style>{NUDGE_CSS}</style>
          {/* Looking through safety goggles: a faint frame at the edges. */}
          {goggles && <div aria-hidden className="pointer-events-none absolute inset-0 z-20 rounded-[3rem] shadow-[inset_0_0_90px_rgba(70,110,170,0.28)]" />}
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-30 -translate-x-1/2" role="status">
              <p key={toast.id} className="rounded-full bg-slate-900/80 px-4 py-1.5 text-sm text-white shadow-lg" data-testid="lab-toast">
                {toast.text}
              </p>
            </div>
          )}

          {/* In any close-up: back to the bench (or press B). Esc is left alone: it leaves full screen. */}
          {view !== "overview" && (
            <div className="absolute top-3 left-1/2 z-30 -translate-x-1/2">
              <button
                type="button"
                onClick={() => goToView("overview")}
                className={`inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-sm font-semibold text-brand-700 shadow-lg ring-1 ring-slate-200 hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-500 ${backNext ? HIGHLIGHT : ""}`}
                data-testid="view-back"
              >
                ← Back to bench
                <kbd className="rounded bg-slate-100 px-1.5 font-sans text-xs text-slate-600">B</kbd>
                {backNext && <Nudge from="below" />}
              </button>
            </div>
          )}
          <div className="absolute top-3 right-3 z-40 flex gap-2">
            {/* Next to the menu, not top center: there it covered "Back to bench" in a close-up. */}
            {started && (saveNote || syncStatus === "elsewhere" || syncStatus === "ended") && (
              <div className="flex max-w-md items-center self-center gap-3 rounded-full bg-amber-50 px-4 py-1.5 text-sm text-amber-900 shadow ring-1 ring-amber-200" role="status" data-testid="save-note">
                {syncStatus === "elsewhere" ? (
                  <>
                    This lab is open in another tab or window, so this one has stopped saving.
                    <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
                      Continue here
                    </button>
                  </>
                ) : syncStatus === "ended" ? (
                  "This attempt has already been handed in, so changes here aren't saved."
                ) : saveNote === "preview" ? (
                  "Preview: nothing is saved."
                ) : (
                  "Can't reach the server: your progress isn't being saved."
                )}
              </div>
            )}
            {dev && (
              <button type="button" onClick={() => setPanelOpen((o) => !o)} className={secondaryButtonClass} data-testid="toggle-panel">
                {panelOpen ? "Hide test panel" : "Test panel"}
              </button>
            )}
            {runOver && !reportOpen && (
              <button type="button" onClick={() => setReportOpen(true)} className={primaryButtonClass} data-testid="open-report">
                {score ? "Your report" : "Results sheet"}
              </button>
            )}
            <div className="relative">
              <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-controls="lab-menu" className={`${secondaryButtonClass} gap-2`} data-testid="menu">
                <svg viewBox="0 0 16 12" className="h-3 w-4 fill-current" aria-hidden>
                  <path d="M0 0h16v2H0zM0 5h16v2H0zM0 10h16v2H0z" />
                </svg>
                Menu
              </button>
              {menuOpen && (
                <>
                  {/* A click anywhere else closes it. */}
                  <div className="fixed inset-0" onPointerDown={() => setMenuOpen(false)} aria-hidden />
                  <div id="lab-menu" role="group" aria-label="Menu" className="absolute top-full right-0 mt-2 w-80 space-y-3 rounded-xl bg-white p-4 shadow-xl ring-1 ring-slate-200" data-testid="menu-panel">
                    <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-700">
                      Graphics
                      <select
                        value={graphics}
                        onChange={(e) => {
                          const v = e.target.value as GraphicsSetting;
                          setGraphics(v);
                          if (v === "auto") setAutoQuality(initialQuality());
                        }}
                        className="rounded-md border border-slate-300 px-2 py-1 font-semibold text-brand-700"
                        data-testid="graphics"
                      >
                        <option value="auto">Auto{graphics === "auto" ? ` (${quality})` : ""}</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </label>
                    <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-700">
                      Radio
                      <select
                        value={channel}
                        onChange={(e) => setChannel(e.target.value as ChannelId)}
                        className="max-w-52 rounded-md border border-slate-300 px-2 py-1 font-semibold text-brand-700"
                        data-testid="radio"
                      >
                        {CHANNELS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.id === "off" ? "Off" : `${c.name} (${c.style})`}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!guided && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          if (attempt.header.endedAt !== null) setFreeReportOpen(true);
                          else setConfirmFinish(true);
                        }}
                        className={`${secondaryButtonClass} w-full`}
                        data-testid="finish-free-play"
                      >
                        {attempt.header.endedAt !== null ? "Your results" : "Finish free play"}
                      </button>
                    )}
                    <div className="flex gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setHelpOpen(true);
                        }}
                        className={`${secondaryButtonClass} flex-1`}
                        data-testid="menu-controls"
                      >
                        Controls
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setConfirmLeave(true);
                        }}
                        className={`${secondaryButtonClass} flex-1`}
                        data-testid="leave-lab"
                      >
                        Leave lab
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
          {dev && panelOpen && (
            <div className={`absolute right-3 left-3 z-30 ${guided && started ? "top-28" : "top-16"}`}>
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
                steps={STEP_NAMES}
                currentStep={guided ? guide.step : null}
                onJump={jumpToStep}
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
                onChange={(e) => tryOpen(Number(e.target.value) / 100)}
                aria-valuetext={flowLabel(opening)}
                className="w-48 accent-brand-600"
                data-testid="stopcock"
              />
              <span className="w-24 font-semibold text-brand-700" data-testid="stopcock-label">
                {flowLabel(opening)}
              </span>
              {nudge("stopcock", "above")}
            </label>
            <button type="button" onClick={() => setOpen(0)} disabled={opening === 0} className={secondaryButtonClass} data-testid="close-stopcock">
              Close
            </button>
            <button
              type="button"
              onClick={trySwirl}
              // Off at the computer, where it makes no sense. Before the flask has its
              // sample it only looks unavailable, so a click can still say why.
              disabled={atComputer}
              title={atComputer ? "Go back to the bench to swirl the flask" : undefined}
              aria-disabled={!sampleIn && !swirlingOn}
              aria-pressed={swirlingOn}
              className={`${swirlingOn ? secondaryButtonClass : primaryButtonClass} w-36 aria-disabled:opacity-60 disabled:cursor-not-allowed ${highlight("swirl")}`}
              data-testid="swirl"
            >
              {swirlingOn ? "Stop swirling" : "Swirl"}
              {nudge("swirl", "above")}
            </button>
            <button
              type="button"
              onClick={tryNewTrial}
              aria-disabled={guided && !sampleIn}
              className={`${secondaryButtonClass} aria-disabled:opacity-60 ${highlight("new-trial")}`}
              data-testid="new-trial"
            >
              New trial
              {nudge("new-trial", "above")}
            </button>
          </div>
          {helpOpen && (
            <LabDialog title="Controls" onClose={() => setHelpOpen(false)} testId="controls-help">
              <p className="text-sm text-slate-600">Everything works with a trackpad alone: no right-click or mouse wheel needed.</p>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {CONTROLS.map(([keys, does]) => (
                  <div key={keys} className="contents">
                    <dt className="font-semibold whitespace-nowrap text-slate-900">{keys}</dt>
                    <dd className="text-slate-700">{does}</dd>
                  </div>
                ))}
              </dl>
            </LabDialog>
          )}
          {confirmLeave && (
            <LabDialog title="Leave the lab?" onClose={() => setConfirmLeave(false)} testId="leave-confirm" closeLabel="Stay">
              <p className="text-sm text-slate-700">
                {saveNote === "preview"
                  ? "This is a preview, so nothing is saved."
                  : saveNote === "unsaved" || syncStatus === "elsewhere"
                    ? "Your progress isn't being saved right now."
                    : attempt.header.endedAt !== null
                      ? "You've finished this lab."
                      : "Your progress is saved. You'll come back to where you left off."}
              </p>
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={leaveLab} className={primaryButtonClass} data-testid="leave-yes">
                  Leave lab
                </button>
              </div>
            </LabDialog>
          )}
          {confirmRestart !== null && (
            <LabDialog title={`Start ${trialTitle(confirmRestart)} over?`} onClose={() => setConfirmRestart(null)} testId="restart-confirm" closeLabel="Keep going">
              <p className="text-sm text-slate-700">
                Its readings will be cleared, and you&apos;ll get a fresh 25.00 mL sample and a refilled burette. Your other trials stay as they are.
              </p>
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={() => restartTrial(confirmRestart)} className={primaryButtonClass} data-testid="restart-yes">
                  Start over
                </button>
              </div>
            </LabDialog>
          )}
          {confirmFinish && (
            <LabDialog title="Finish free play?" onClose={() => setConfirmFinish(false)} testId="finish-confirm" closeLabel="Keep going">
              <p className="text-sm text-slate-700">You can still view your readings, and you&apos;ll find out the unknown.</p>
              {handInError && (
                <p className="mt-2 text-sm text-red-700" role="alert">
                  {handInError}
                </p>
              )}
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={() => void finishFreePlay()} disabled={scoring} className={primaryButtonClass} data-testid="finish-yes">
                  {scoring ? "Finishing…" : "Finish"}
                </button>
              </div>
            </LabDialog>
          )}
          {freeReportOpen && attempt.header.endedAt !== null && (
            <FreePlayReportView
              report={freePlayReport(attempt)}
              onClose={() => {
                setFreeReportOpen(false);
                labRef.current?.focus({ preventScroll: true });
              }}
              onLeave={() => {
                setFreeReportOpen(false);
                leaveLab();
              }}
            />
          )}
          {!started && (
            <LabLoading
              ready={ready && !connecting}
              guided={guided}
              onStart={startLab}
              resumed={resumed}
              onStartNew={() => void begin(mode, true)}
            />
          )}
          {runOver && reportOpen && (
            <LabReport
              titres={accurateTitres(attempt)}
              questions={SALTY_QUESTIONS}
              draft={draft}
              onDraft={(id, v) => setDraft((d) => ({ ...d, [id]: v }))}
              checks={checks}
              onCheck={checkAnswers}
              onHandIn={handIn}
              score={score}
              scoring={scoring}
              error={handInError}
              unknownM={attempt.header.unknown.concentrationM}
              onClose={closeReport}
              onLeave={() => {
                setReportOpen(false);
                leaveLab();
              }}
            />
          )}
          {started && guided && <ObjectiveTracker stage={stageOf(stepId)} dots={dots} task={task ? resolve(task.label, snapshot) : null} />}
          {!started ? null : guided ? (
            <SaltyPanel
              text={line && said ? said.text : null}
              lastText={said?.text ?? null}
              seq={said?.seq ?? 0}
              task={task ? resolve(task.label, snapshot) : null}
              portrait={!saltyVisible}
              finished={guide.step >= SALTY_SCRIPT.steps.length - 1 && guide.phase !== "task"}
              onNext={store.next}
              onReplay={store.replay}
              enterTaken={pickFocused}
              onKeysBack={() => {
                picks.focus(null);
                // At the computer the reading box keeps the keys (digits type a reading).
                if (view !== "monitor") labRef.current?.focus({ preventScroll: true });
              }}
              voice={voice}
              slot={portraitSlot}
            />
          ) : (
            <p className="pointer-events-none absolute bottom-4 left-3 z-30 max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">
              Click things to use them · drag to look around · press ? for all the controls
            </p>
          )}
        </div>
      )}
    </div>
  );
}
