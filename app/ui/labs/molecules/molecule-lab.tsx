"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ELEMENTS, dipolesOf, hasPolarBonds, moleculeOf, type El } from "@/lib/labs/molecules/chem";
import { MOLECULE_BRIEFING, OPENING, WELCOME_BACK, asLine, moleculeGuide } from "@/lib/labs/molecules/guide";
import { apply, caughtUp, initialBench, isLocked, refusalText, stepOf, type Action, type Bench } from "@/lib/labs/molecules/model";
import { PARTS, makeSteps, type PartId } from "@/lib/labs/molecules/steps";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { isRefused } from "@/lib/labs/core/model";
import { HologramCanvas, hologramLimits } from "../guided/hologram-canvas";
import type { View } from "../guided/kit";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HandInButton, HandInDialog } from "../shell/hand-in";
import { HOLO_CSS } from "../shell/hologram/screen";
import { faceFront, nudge, resetTurntable } from "../shell/hologram/turntable";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { ControlsDialog, NUDGE_CSS } from "../shell/lab-dialog";
import { LabLoading } from "../shell/lab-loading";
import { LabMenu } from "../shell/lab-menu";
import { picks, type PickItem } from "../shell/pick";
import { prepareSalty } from "../shell/salty/load";
import { SaltyPanel } from "../shell/salty/salty-panel";
import { LeaveDialog, SaveNote } from "../shell/save-note";
import { preloadStage } from "../shell/stage/stage";
import { StartCard, type LabMode } from "../shell/start-card";
import { useFullScreen } from "../shell/use-full-screen";
import { useGraphics, useRadio } from "../shell/use-lab-settings";
import { MODEL_SCALE, outerR } from "./places";
import { ATOM_PAD, COLD, MoleculeScene, PAIR_PAD, displaysOf, targetsFor } from "./bench";
import { AnswerCard, CheckCard, FreeCard, ShownCard } from "./cards";
import { MoleculeControls } from "./controls";
import { MoleculeNotebook, recordedCount } from "./notebook";
import { reducedMotion } from "./parts";
import { MoleculeReport } from "./report";

// The molecule lab (docs/labs/molecule-lab.md) on the shared
// lab shell (docs/labs/unified-lab-ux.md) and at the hologram table
// (docs/labs/hologram-table.md): the same room, camera, Salty, radio, Menu,
// start card and hand-in as the other labs. What it shows is the pure
// model in lib/labs/molecules/model.ts; this page asks it and shows
// what it says. A first version: a run is kept by whatever `keep` is given
// (the playable demo keeps it in the browser), not yet on the server.

/** A guided run, as it's kept. */
export type SavedRun = { seed: number; bench: Bench; said: number; ended: boolean };
export type KeepRun = { load: () => SavedRun | null; save: (run: SavedRun) => void; clear: () => void };

const VIEW_NAMES: Record<View, string> = { overview: "the hologram table", viewer: "the model, close up", computer: "" };
const VIEW_KEYS: Record<string, View> = { "1": "overview", "2": "viewer" };
const CONTROLS: [string, string][] = [
  ["Drag a piece into the light, or click its pad", "Add an atom or a lone pair, or swap an atom in"],
  ["Drag an atom or a lone pair out", "Take it off"],
  ["Click a bond", "Draw its dipole arrow, flip it, or take it off"],
  ["Drag the table or the model, or Q and E", "Turn the table and what's on it"],
  ["Click the switch or the warmer", "Turn on the field, or warm up a pair"],
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ["B", "Back to the whole table"],
  ["1 2", "The whole table, or a closer look"],
  ["N", "Open or close the notebook"],
  ["Drag the room, or arrow keys", "Look around"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Look straight ahead again"],
  ["Enter", "Salty's next line (guided)"],
  ["Esc", "Close the notebook"],
  ["?", "This list"],
];

/** Wide enough for the controls to sit in the middle, beside Salty's portrait and bubble. */
const WIDE = "(min-width: 1280px)";
const onWide = (l: () => void) => {
  const q = window.matchMedia(WIDE);
  q.addEventListener("change", l);
  return () => q.removeEventListener("change", l);
};

const newSeed = () => 1 + Math.floor(Math.random() * 2 ** 30);
/** `again`: only that part, practiced again after handing in. */
function newRun(seed: number, bench: Bench, again: PartId | null = null) {
  const steps = makeSteps(seed).filter((s) => !again || s.part === again);
  const script = moleculeGuide(steps, again !== null);
  return { seed, steps, script, salty: createGuideStore(script, bench) };
}
/** The atoms on the pads in free play. */
const FREE_ATOMS: readonly El[] = ["H", "C", "F", "Cl", "K"];
const NO_ATOMS: readonly El[] = [];
const WARMING_MS = 2400;

export default function MoleculeLab({ onlyMode = null, keep = null, backHref = "/", onLeave, seed }: { onlyMode?: LabMode | null; keep?: KeepRun | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  const onExit = useRef(() => {});
  const screen = useFullScreen(onExit);
  const { shell, labRef, immersive, fallback, ready, started, onReady } = screen;
  const { graphics, quality, choose: chooseGraphics, onDecline } = useGraphics(null, started, screen.enteredAt);
  useEffect(() => {
    preloadStage(quality);
    if (onlyMode !== "free_play") prepareSalty(quality, "plush");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<LabMode>(onlyMode ?? "guided");
  const guided = mode === "guided";
  const [bench, setBench] = useState(initialBench);
  // Read at once by the next action, before the page redraws.
  const benchNow = useRef(bench);
  const [run, setRun] = useState(() => newRun(seed ?? newSeed(), bench));
  const { steps, script, salty } = run;
  /** The run that was handed in, while one of its parts is practiced again. */
  const [scored, setScored] = useState<{ run: ReturnType<typeof newRun>; bench: Bench } | null>(null);
  const [view, setView] = useState<View>("overview");
  /** °C, while a pair is being warmed. */
  const [temp, setTemp] = useState<number | null>(null);
  const warmer = useRef<number | undefined>(undefined);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [ended, setEnded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [resumed, setResumed] = useState(false);
  /** A mystery just checked: its answers stay up, explained, until Next. */
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [cardProblem, setCardProblem] = useState<string | null>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const { channel, setChannel } = useRadio(immersive && started);
  const focusLab = useCallback(() => labRef.current?.focus({ preventScroll: true }), [labRef]);

  // ---------------------------------------------------------------- Salty (guided)
  const { guide, said } = useSyncExternalStore(salty.subscribe, salty.getState, salty.getState);
  // Before the page is drawn, so the bench and Salty never show different steps.
  useLayoutEffect(() => {
    if (!reviewing) salty.observe(bench);
  }, [salty, bench, reviewing]);
  const opened = openingSaid(script, guide);
  const inOpening = guided && opened < OPENING.length;
  const replying = guide.interjecting !== null;
  const now = currentTask(script, guide);
  const task = now ? resolve(now.label, bench) : null;
  // The step Salty is on. The bench can be one ahead, while he's still saying the last one's closing lines.
  const step = guided && guide.step > 0 ? steps[guide.step - 1] : undefined;
  const working = guide.phase === "task";
  const benchStep = guided ? stepOf(steps, bench) : undefined;
  const target = said?.line.at ?? "student";
  const voice = useRef(0);
  const portraitSlot = useRef<HTMLButtonElement>(null);
  // Enter on the task's own line puts it aside (it stays, fainter): the task is what's next.
  const [heard, setHeard] = useState(0);
  const waiting = working && !replying && heard === said?.seq;
  const [saltyVisible, setSaltyVisible] = useState(true);
  const pickFocused = useSyncExternalStore(picks.subscribe, () => picks.getState().focused !== null, () => false);

  // ---------------------------------------------------------------- acting on the bench
  const lastReply = useRef<ReturnType<typeof asLine> | null>(null);
  const refuse = useCallback(
    (text: string) => {
      if (!guided) return showToast(text);
      const line = asLine({ text, mood: "worried" });
      salty.say([line], lastReply.current ? [lastReply.current] : []);
      lastReply.current = line;
    },
    [guided, salty, showToast],
  );
  const act = useCallback(
    (a: Action): Bench | null => {
      const res = apply(guided ? steps : [], benchNow.current, a);
      if (isRefused(res)) {
        const text = refusalText(res.refused, a);
        if (a.type === "answer") setCardProblem(text);
        else refuse(text);
        return null;
      }
      // A step done: Enter goes back to Salty, not to the dish the student tabbed to.
      if (res.state.done.length > benchNow.current.done.length) picks.focus(null);
      benchNow.current = res.state;
      setBench(res.state);
      if (guided && lastReply.current) {
        salty.say([], [lastReply.current]);
        lastReply.current = null;
      }
      return res.state;
    },
    [guided, steps, refuse, salty],
  );
  const stopWarming = useCallback(() => {
    window.clearInterval(warmer.current);
    setTemp(null);
  }, []);
  useEffect(() => () => window.clearInterval(warmer.current), []);
  const reset = useCallback((b: Bench) => {
    stopWarming();
    benchNow.current = b;
    setBench(b);
    setReviewing(null);
    setCardProblem(null);
  }, [stopWarming]);

  // A step's own model goes in as Salty starts on it.
  const entering = guided && started && step?.load && step.id === benchStep?.id && !bench.loaded.includes(step.id);
  useLayoutEffect(() => {
    if (!entering) return;
    act({ type: "load" });
    faceFront();
  }, [entering, act]);

  /** Something done to the bench. Not while Salty is still explaining the last step: the next one starts from its own model. */
  const doIt = (a: Action) => {
    if (ended || temp !== null) return;
    if (guided && (inOpening || step?.id !== benchStep?.id || !working)) {
      // He's asked for it, and the student is a step ahead of his words: let them.
      if (step?.id !== benchStep?.id || inOpening) return showToast(benchStep ? "Press Next first: Salty will say what comes next." : "You're done with the bench. Hand in when you're ready.");
    }
    return act(a);
  };
  /** Warms the pair for a moment, then they come apart. */
  const warm = () => {
    const s = benchNow.current.stage;
    if (temp !== null || s.kind !== "pair") return;
    const ok = apply(guided ? steps : [], benchNow.current, { type: "heat" });
    if (s.heated || isRefused(ok) || reducedMotion() || (guided && step?.id !== benchStep?.id)) return void doIt({ type: "heat" });
    const to = moleculeOf(s.id).boils!;
    const from = performance.now();
    setTemp(COLD);
    warmer.current = window.setInterval(() => {
      const part = (performance.now() - from) / WARMING_MS;
      if (part < 1) return setTemp(COLD + (to - COLD) * part);
      stopWarming();
      act({ type: "heat" });
    }, 90);
  };
  const turnModel = (by: 1 | -1) => nudge(by, reducedMotion());
  const checkAnswers = (given: Record<string, string>) => {
    if (!step?.fields) return;
    setCardProblem(null);
    const next = act({ type: "answer", given });
    if (!next) return;
    if (step.final) setReviewing(step.id);
    else if (next.done.includes(step.id)) {
      showToast("✓ Right!");
      focusLab();
    }
  };
  const nextMystery = () => {
    setReviewing(null);
    focusLab();
  };
  const check = () => {
    const next = act({ type: "check" });
    if (step && next?.done.includes(step.id)) showToast("✓ Right!");
  };
  const goToView = useCallback(
    (v: View) => {
      setView(v);
      focusLab();
    },
    [focusLab],
  );

  // ---------------------------------------------------------------- what's on the bench
  const { stage } = bench;
  const dishes = stage.kind !== "bond" ? NO_ATOMS : guided ? (step?.dishes ?? NO_ATOMS) : FREE_ATOMS;
  const targets = useMemo(() => targetsFor(bench, dishes), [bench, dishes]);
  const active = guided && step?.id === benchStep?.id && working ? step : undefined;
  const can = guided
    ? { arrows: active?.check?.what === "arrows", field: active?.need?.to === "field", face: active?.need?.to === "face", heat: active?.need?.to === "heat" }
    : { arrows: true, field: true, face: true, heat: true };

  // ---------------------------------------------------------------- what a click does (shell/pick.tsx)
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    const locked = ended || (guided && isLocked(benchStep));
    if (!locked && stage.kind === "shape") {
      items[ATOM_PAD] = { label: "Join one atom", activate: () => void doIt({ type: "add", what: "atoms" }) };
      items[PAIR_PAD] = { label: "Add one lone pair", activate: () => void doIt({ type: "add", what: "pairs" }) };
    }
    if (!locked) for (const el of dishes) items[el] = { label: `Swap in ${ELEMENTS[el].name}`, activate: () => void doIt({ type: "swap", to: el }) };
    if (!locked && stage.kind === "molecule" && can.arrows)
      stage.arrows.forEach((a, bond) => (items[`bond-${bond}`] = { label: a === 0 ? "Draw a bond dipole" : a === 1 ? "Flip the arrow" : "Take the arrow off", activate: () => void doIt({ type: "arrow", bond }) }));
    if (!locked && stage.kind === "molecule" && can.field) items.switch = { label: stage.field ? "Turn off the electric field" : "Turn on the electric field", activate: () => void doIt({ type: "field", on: !stage.field }) };
    if (!locked && stage.kind === "pair" && can.face) items.second = { label: "Turn this molecule", activate: () => void doIt({ type: "turn" }) };
    if (!locked && stage.kind === "pair" && can.heat && moleculeOf(stage.id).boils !== undefined) items.switch = { label: stage.heated ? "Cool them down" : "Warm them up", activate: warm };
    if (view !== "viewer") items.viewer = { label: "Drag to turn, click for a closer look", activate: () => goToView("viewer") };
    if (guided && !ended) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  useEffect(() => () => picks.putDown(), []);

  // ---------------------------------------------------------------- starting, keeping, handing in
  useEffect(() => {
    if (!keep || scored || !guided || !started || bench.done.length + opened === 0) return;
    keep.save({ seed: run.seed, bench, said: opened, ended });
  }, [keep, scored, guided, started, bench, opened, ended, run.seed]);
  const enterLab = async (chosen: LabMode) => {
    resetTurntable();
    setScored(null);
    await screen.enter();
    setMode(chosen);
    setView("overview");
    setNotebookOpen(false);
    const saved = chosen === "guided" ? (keep?.load() ?? null) : null;
    if (saved) {
      const kept = caughtUp(makeSteps(saved.seed), saved.bench);
      const next = newRun(saved.seed, kept);
      next.salty.resume(kept, saved.said);
      if (saved.said >= OPENING.length && !saved.ended) next.salty.say([asLine(WELCOME_BACK)]);
      setRun(next);
      reset(kept);
    } else {
      setRun(newRun(seed ?? newSeed(), initialBench()));
      reset(initialBench());
    }
    setResumed(saved !== null);
    setEnded(saved?.ended ?? false);
    setReportOpen(saved?.ended ?? false);
  };
  const startAgain = () => {
    setScored(null);
    keep?.clear();
    setRun(newRun(seed ?? newSeed(), initialBench()));
    reset(initialBench());
    setResumed(false);
    setEnded(false);
    setReportOpen(false);
  };
  const leaveLab = () => {
    if (onlyMode) onLeave?.();
    setConfirmLeave(false);
    setReportOpen(false);
    screen.exit();
  };
  const allDone = guided && !benchStep && !reviewing;
  const handIn = () => {
    setEnded(true);
    setConfirmHandIn(false);
    setNotebookOpen(false);
    setReportOpen(true);
  };

  const practiceAgain = (part: PartId) => {
    setScored({ run, bench });
    const next = newRun(run.seed, initialBench(), part);
    next.salty.resume(initialBench(), OPENING.length);
    setRun(next);
    reset(initialBench());
    setView("overview");
    setEnded(false);
    setReportOpen(false);
    focusLab();
  };
  const backToReport = () => {
    if (!scored) return;
    setRun(scored.run);
    reset(scored.bench);
    setScored(null);
    setView("overview");
    setNotebookOpen(false);
    setEnded(true);
    setReportOpen(true);
  };
  // While a part is practiced again, the notebook is still the whole run's.
  const written = scored?.bench ?? bench;

  // ---------------------------------------------------------------- keys
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("input, select, textarea")) return;
    if (t.closest("button") && (e.key === " " || e.key === "Enter" || e.key === "Tab")) return;
    if ((helpOpen || confirmLeave || confirmHandIn || reportOpen) && e.key !== "?") return;
    if (e.key === "Escape") return notebookOpen ? setNotebookOpen(false) : undefined;
    if (e.key === "Tab") {
      if (t.closest("[data-lab-panel]")) return;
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
        e.preventDefault();
        picks.activate(at);
      }
      return;
    }
    if (e.key === "?") {
      e.preventDefault();
      return setHelpOpen((o) => !o);
    }
    if (e.key === "b" || e.key === "B") return view !== "overview" ? goToView("overview") : undefined;
    if (e.key === "n" || e.key === "N") return ended || !guided ? undefined : setNotebookOpen((o) => !o);
    if (VIEW_KEYS[e.key]) {
      e.preventDefault();
      return goToView(VIEW_KEYS[e.key]);
    }
    if (/^[qe]$/i.test(e.key)) {
      e.preventDefault();
      return nudge(e.key.toLowerCase() === "q" ? -1 : 1, reducedMotion());
    }
    if (e.key === "0") faceFront();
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
      Object.assign(orbit.current, clampOrbit(hologramLimits(view), { ...o, ...look[e.key] }));
    }
  };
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

  // ---------------------------------------------------------------- what's on screen
  const live = started && !ended;
  const partAt = step ? PARTS.findIndex((p) => p.id === step.part) : PARTS.length;
  const dots: TrialDot[] = PARTS.map((p, i) => ({ label: String(i + 1), state: i < partAt ? "done" : i === partAt ? "current" : "todo" }));
  const mark = live && working && !replying && active?.need && view === "overview" && step?.line.at && step.line.at !== "viewer" ? step.line.at : null;
  const off = guided && step?.off && !bench.done.includes(step.id) ? step.off : [];
  // δ+ and δ− are there once a molecule's arrows have been drawn and checked, and on a bond unless it's the question.
  const signs =
    stage.kind === "bond" ? !off.includes("share") : stage.kind === "molecule" ? hasPolarBonds(moleculeOf(stage.id)) && dipolesOf(moleculeOf(stage.id)).every((d, i) => stage.arrows[i] === d) && !(active?.check?.what === "arrows") : true;
  const answers = step ? (bench.answers[step.id] ?? {}) : {};
  const card =
    !live || notebookOpen ? null : !guided ? (
      <FreeCard stage={stage} />
    ) : !step || inOpening || (step.load && !bench.loaded.includes(step.id)) ? null : step.fields ? (
      working ? (
        <AnswerCard key={step.id} step={step} answers={answers} problem={cardProblem} onCheck={checkAnswers} onHow={step.final ? null : () => void act({ type: "how" })} review={reviewing === step.id} onNext={nextMystery} />
      ) : step.card && step.card.show !== "forces" && !step.final && step.say.length > 0 && !bench.done.includes(step.id) ? (
        <ShownCard title={step.ask ?? step.task} card={step.card} />
      ) : null
    ) : step.check ? (
      <CheckCard step={step} help={bench.checks[step.id]?.help ?? null} done={bench.done.includes(step.id)} />
    ) : null;
  const answering = guided && !!step?.fields && working;
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true);
  const turnable = stage.kind === "molecule" || (stage.kind === "shape" && stage.domains.atoms + stage.domains.pairs > 0);
  // Below the wide layout, a card to answer needs the controls' room; the model can still be dragged.
  const controls = live && !inOpening && !(answering && !wide) && (!guided || turnable || active?.need || active?.check) && (
    <MoleculeControls
      stage={stage}
      locked={guided && (!active || isLocked(step))}
      onAct={(a) => void doIt(a)}
      onTurnModel={turnable ? turnModel : null}
      onWarm={warm}
      warming={temp !== null}
      can={can}
      dishes={dishes}
      onCheck={active?.check ? { what: active.check.what === "arrows" ? "arrows" : "shape", press: check } : null}
      onCloseUp={view === "viewer" ? null : () => goToView("viewer")}
      free={!guided}
      displays={answering ? null : displaysOf(bench, off, temp)}
    />
  );
  const description = `A hologram of a molecule. ${displaysOf(bench, off, temp !== null ? COLD : null)
    .map((d) => `${d.title}: ${d.value ?? "off"}`)
    .join(". ")}. Looking at ${VIEW_NAMES[view]}.`;
  const kept = keep && guided;

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene lab-holo bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title="Molecular shape, polarity and IMFs" briefing={MOLECULE_BRIEFING} onlyMode={onlyMode} freeHint="Any shape, bond, molecule or pair" backHref={backHref} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${description} Tab moves between the things you can use, Enter uses one; B goes back to the whole table; N opens the notebook; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) focusLab();
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="molecule-lab">
            <HologramCanvas
              view={view}
              piece={outerR(null) * MODEL_SCALE}
              targets={targets}
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              mark={mark}
              salty={
                guided
                  ? {
                      furStyle: "plush",
                      mood: said?.line.mood ?? "happy",
                      gesture: said?.line.gesture ?? "rest",
                      at: target,
                      speaking: replying || !working,
                      lineKey: said?.seq ?? 0,
                      watch: target === "student" ? null : target,
                      voice,
                      slot: portraitSlot,
                      onVisible: setSaltyVisible,
                      keepClear: task ? target : null,
                    }
                  : null
              }
            >
              <MoleculeScene
                bench={bench}
                off={off}
                atoms={dishes}
                temp={temp}
                signs={signs}
                drawing={live && can.arrows}
                locked={!live || (guided && isLocked(benchStep))}
                on={started}
                act={(a) => !!doIt(a)}
                onWarm={warm}
              />
            </HologramCanvas>
          </div>
          <style>{NUDGE_CSS + HOLO_CSS}</style>
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-40 -translate-x-1/2 max-sm:top-2" role="status">
              <p key={toast.id} className="rounded-full bg-slate-900/80 px-4 py-1.5 text-sm text-white shadow-lg" data-testid="lab-toast">
                {toast.text}
              </p>
            </div>
          )}
          {view !== "overview" && <BackToBench onClick={() => goToView("overview")} next={false} />}
          <div className="absolute top-3 right-3 z-40 flex gap-2">
            {started && <SaveNote note={kept ? null : "preview"} status="saved" />}
            {ended && !reportOpen && (
              <button type="button" onClick={() => setReportOpen(true)} className={primaryButtonClass} data-testid="open-report">
                Your report
              </button>
            )}
            <LabMenu
              graphics={graphics}
              quality={quality}
              onGraphics={chooseGraphics}
              channel={channel}
              onChannel={setChannel}
              items={() => null}
              onControls={() => setHelpOpen(true)}
              onLeave={() => setConfirmLeave(true)}
            />
          </div>
          {/* On a phone the close-up's Back to bench is under the task, so the card goes under that. */}
          {card && <div className={view === "overview" ? undefined : "max-sm:[&>section]:top-42"}>{card}</div>}
          {live && guided && !notebookOpen && (
            <div className={`absolute top-1/2 right-0 z-30 -translate-y-1/2 max-sm:right-auto max-sm:left-3 max-sm:translate-y-0 ${view === "overview" ? "max-sm:top-3" : "max-sm:hidden"}`} data-testid="notebook-tab">
              <button type="button" onClick={() => setNotebookOpen(true)} className="rounded-l-xl bg-white/95 px-2 py-4 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200 [writing-mode:vertical-rl] hover:bg-white max-sm:min-h-11 max-sm:rounded-lg max-sm:px-3 max-sm:py-1 max-sm:[writing-mode:horizontal-tb]" aria-expanded={false} data-testid="notebook-toggle">
                Notebook ({recordedCount(written)}) <span className="text-xs opacity-70 max-sm:hidden">N</span>
              </button>
            </div>
          )}
          {notebookOpen && live && (
            <MoleculeNotebook
              bench={written}
              onClose={() => {
                setNotebookOpen(false);
                focusLab();
              }}
            />
          )}
          {helpOpen && <ControlsDialog controls={CONTROLS} onClose={() => setHelpOpen(false)} />}
          {confirmLeave && <LeaveDialog note={kept ? null : "preview"} status="saved" ended={ended} onStay={() => setConfirmLeave(false)} onLeave={leaveLab} />}
          {confirmHandIn && <HandInDialog busy={false} error={null} onStay={() => setConfirmHandIn(false)} onHandIn={handIn} />}
          {!started && <LabLoading ready={ready} guided={guided} onStart={screen.start} resumed={resumed} onStartNew={startAgain} />}
          {live && guided && !inOpening && <ObjectiveTracker stage={PARTS[partAt]?.name ?? "All done"} dots={dots} task={task} />}
          {live && (
            <BottomDock
              salty={
                guided ? (
                  <SaltyPanel
                    text={waiting ? null : (said?.text ?? null)}
                    lastText={said?.text ?? null}
                    seq={said?.seq ?? 0}
                    task={task}
                    portrait={!saltyVisible}
                    finished={false}
                    onNext={() => (working && !replying ? setHeard(said?.seq ?? 0) : salty.next())}
                    onReplay={salty.replay}
                    enterTaken={pickFocused}
                    onKeysBack={() => {
                      picks.focus(null);
                      focusLab();
                    }}
                    voice={voice}
                    slot={portraitSlot}
                  />
                ) : (
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">Choose what to look at below · drag the table to turn it · press ? for all the controls</p>
                )
              }
              controls={wide && controls}
              handIn={
                <div className="flex flex-col items-stretch gap-2 max-sm:w-full sm:max-[880px]:mb-44 sm:items-end">
                  {allDone && !notebookOpen && !scored && <HandInButton onClick={() => setConfirmHandIn(true)} />}
                  {scored && !notebookOpen && (
                    <button type="button" onClick={backToReport} className={`${allDone ? primaryButtonClass : secondaryButtonClass} shadow-lg`} data-testid="back-to-report">
                      Back to my report
                    </button>
                  )}
                  {!wide && controls}
                </div>
              }
            />
          )}
          {ended && reportOpen && started && (
            <MoleculeReport
              steps={steps}
              bench={bench}
              onClose={() => {
                setReportOpen(false);
                focusLab();
              }}
              onLeave={leaveLab}
              onAgain={practiceAgain}
            />
          )}
        </div>
      )}
    </div>
  );
}
