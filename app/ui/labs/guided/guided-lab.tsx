"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { WELCOME_BACK, apply, asLine, cardRefusalText, caughtUp, initialBench, isCardRefusal, scriptOf, stepOf, type Bench, type CardAction } from "@/lib/labs/guided/engine";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { isRefused } from "@/lib/labs/core/model";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HandInButton, HandInDialog } from "../shell/hand-in";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { ControlsDialog, NUDGE_CSS } from "../shell/lab-dialog";
import { HOLO_CSS } from "../shell/hologram/screen";
import { faceFront, nudge, resetTurntable } from "../shell/hologram/turntable";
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
import { GuidedCanvas, ORBIT_LIMITS } from "./canvas";
import { HologramCanvas, hologramLimits } from "./hologram-canvas";
import { AnswerCard, CardFrame, ShownCard } from "./cards";
import type { BenchApi, LabKit, View } from "./kit";
import { ComputerPage, GuidedNotebook, screenTable } from "./notebook";
import { GuidedReport } from "./report";

// A guided lab on the shared lab shell (docs/labs/unified-lab-ux.md): the same
// room, camera, Salty, radio, Menu, start card and hand-in as titration. What
// the lab is about comes in as a kit (kit.ts); its bench is a pure model run by
// lib/labs/guided/engine.ts, and this page asks it and shows what it says. A
// first version: a run is kept by whatever `keep` is given (the playable demo
// keeps it in the browser), not yet on the server.

/** A guided run, as it's kept. */
export type SavedRun<S> = { seed: number; bench: Bench<S>; said: number; ended: boolean };
export type KeepRun<S> = { load: () => SavedRun<S> | null; save: (run: SavedRun<S>) => void; clear: () => void };

const VIEW_KEYS: Record<string, View> = { "1": "overview", "2": "viewer", "3": "computer" };
/** `hologram`: at the hologram table, which turns, and has no computer beside it. */
const controlsFor = (hologram: boolean): [string, string][] => [
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ...((hologram
    ? [["Drag the table, or Q and E", "Turn the table and what's on it"], ["B", "Back to the whole table"], ["1 2", "The whole table, or a closer look"]]
    : [["B", "Back to the bench"], ["1 2 3", "The bench, the window close up, the computer"]]) as [string, string][]),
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

/** The steps that wait for one part, practiced again after handing in, and Salty's script for them. */
function newRun<S, A extends { type: string }, R extends string, N, C, P extends string>(kit: LabKit<S, A, R, N, C, P>, seed: number, bench: Bench<S>, again: P | null = null) {
  const steps = kit.makeSteps(seed).filter((s) => !again || s.part === again);
  const script = scriptOf(kit.briefing, kit.opening, steps, again !== null);
  return { seed, steps, script, salty: createGuideStore(script, bench) };
}

export function GuidedLab<S, A extends { type: string }, R extends string, N, C, P extends string>({ kit, onlyMode = null, keep = null, backHref = "/", onLeave, seed }: { kit: LabKit<S, A, R, N, C, P>; onlyMode?: LabMode | null; keep?: KeepRun<S> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  type Action = A | CardAction;
  const { parts: PARTS, opening: OPENING, makeSteps } = kit;
  const table = kit.hologram;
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
  const [bench, setBench] = useState(() => initialBench(kit.rules.start));
  // Read at once by the next action, before the page redraws.
  const benchNow = useRef(bench);
  const [run, setRun] = useState(() => newRun(kit, seed ?? newSeed(), bench));
  const { steps, script, salty } = run;
  /** The run that was handed in, while one of its parts is practiced again. */
  const [scored, setScored] = useState<{ run: typeof run; bench: Bench<S> } | null>(null);
  const [view, setView] = useState<View>("overview");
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
  const { channel, setChannel, channelName, nextChannel: tuneNext } = useRadio(immersive && started);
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
  const lastReply = useRef<ReturnType<typeof asLine<S>> | null>(null);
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
    (a: Action): Bench<S> | null => {
      const res = apply(kit.rules, guided ? steps : [], benchNow.current, a);
      if (isRefused(res)) {
        const text = isCardRefusal(res.refused) ? cardRefusalText(res.refused) : kit.rules.refusalText(res.refused as R, a as A);
        if (a.type === "answer") setCardProblem(text);
        else refuse(text);
        return null;
      }
      // A step done: Enter goes back to Salty, not to the thing the student tabbed to.
      if (res.state.done.length > benchNow.current.done.length) picks.focus(null);
      benchNow.current = res.state;
      setBench(res.state);
      if (guided && lastReply.current) {
        salty.say([], [lastReply.current]);
        lastReply.current = null;
      }
      return res.state;
    },
    [kit, guided, steps, refuse, salty],
  );
  const reset = useCallback((b: Bench<S>) => {
    benchNow.current = b;
    setBench(b);
    setReviewing(null);
    setCardProblem(null);
  }, []);

  // A step's own stage is set as Salty starts on it.
  const entering = guided && started && step?.load && step.id === benchStep?.id && !bench.loaded.includes(step.id);
  useLayoutEffect(() => {
    if (!entering) return;
    act({ type: "load" });
    faceFront();
  }, [entering, act]);

  /** Something done to the bench. Not while Salty is still explaining the last step: the next one starts from its own stage. */
  const doIt = (a: Action) => {
    if (ended) return;
    // On this step already, the student may be ahead of his words: let them.
    if (guided && (inOpening || step?.id !== benchStep?.id)) return showToast(benchStep ? "Press Next first: Salty will say what comes next." : "You're done with the bench. Hand in when you're ready.");
    const next = act(a);
    // Something new in the light: seen from the front.
    if (next) faceFront();
    return next;
  };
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
  const goToView = useCallback(
    (v: View) => {
      setView(v);
      focusLab();
    },
    [focusLab],
  );

  // ---------------------------------------------------------------- what's on the bench
  const { stage } = bench;
  const active = guided && step?.id === benchStep?.id && working ? step : undefined;
  const off = guided && step?.off && !bench.done.includes(step.id) ? step.off : [];
  const api: BenchApi<S, N, C, P> = { bench, active, need: active?.need ?? null, guided, locked: ended || (guided && !active?.need), off };

  // ---------------------------------------------------------------- what a click does (shell/pick.tsx)
  useEffect(() => {
    // Something to do on the bench can be clicked a little early, while Salty is still saying what it's for.
    const early = guided && !active && benchStep?.need && step?.id === benchStep.id && !ended;
    const items: Record<string, PickItem> = kit.picks(early ? { ...api, need: benchStep.need!, locked: false } : api, doIt);
    if (view !== "viewer") items.viewer = { label: table ? "Drag to turn, click for a closer look" : "Look at the window close up", activate: () => goToView("viewer") };
    if (!table && view !== "computer") items.computer = { label: "Go to the computer: your results", activate: () => goToView("computer") };
    if (!table) items.radio = { label: `Change the radio station (now ${channel === "off" ? "off" : channelName})`, activate: () => showToast(tuneNext()) };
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
    setScored(null);
    await screen.enter();
    resetTurntable();
    setMode(chosen);
    setView("overview");
    setNotebookOpen(false);
    const saved = chosen === "guided" ? (keep?.load() ?? null) : null;
    if (saved) {
      const kept = caughtUp(makeSteps(saved.seed), saved.bench);
      const next = newRun(kit, saved.seed, kept);
      next.salty.resume(kept, saved.said);
      if (saved.said >= OPENING.length && !saved.ended) next.salty.say([asLine(WELCOME_BACK)]);
      setRun(next);
      reset(kept);
    } else {
      const fresh = initialBench(chosen === "guided" ? kit.rules.start : kit.freeStart);
      setRun(newRun(kit, seed ?? newSeed(), fresh));
      reset(fresh);
    }
    setResumed(saved !== null);
    setEnded(saved?.ended ?? false);
    setReportOpen(saved?.ended ?? false);
  };
  const startAgain = () => {
    setScored(null);
    keep?.clear();
    const fresh = initialBench(kit.rules.start);
    setRun(newRun(kit, seed ?? newSeed(), fresh));
    reset(fresh);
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

  const practiceAgain = (part: P) => {
    setScored({ run, bench });
    const fresh = initialBench(kit.rules.start);
    const next = newRun(kit, run.seed, fresh, part);
    next.salty.resume(fresh, OPENING.length);
    setRun(next);
    reset(fresh);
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
    if (VIEW_KEYS[e.key] && !(table && e.key === "3")) {
      e.preventDefault();
      return goToView(VIEW_KEYS[e.key]);
    }
    if (table && /^[qe]$/i.test(e.key)) {
      e.preventDefault();
      return nudge(e.key.toLowerCase() === "q" ? -1 : 1, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
    if (table && e.key === "0") faceFront();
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
      Object.assign(orbit.current, clampOrbit(table ? hologramLimits(view) : ORBIT_LIMITS[view], { ...o, ...look[e.key] }));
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
  const mark = live && working && !replying && active?.need && view === "overview" ? kit.next(api) : null;
  const answers = step ? (bench.answers[step.id] ?? {}) : {};
  const figure = (c: C | null | undefined) => (c ? <kit.Figure card={c} bench={bench} /> : null);
  const facts = guided ? null : kit.freeFacts(stage);
  const card =
    !live || notebookOpen || view === "computer" ? null : facts ? (
      <CardFrame title={facts.title} testId="free-card" low>
        <div className="mt-2 space-y-1 text-sm text-slate-700" data-testid="free-facts">
          {facts.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        {figure(facts.card)}
      </CardFrame>
    ) : !step || inOpening || (step.load && !bench.loaded.includes(step.id)) ? null : step.fields && working ? (
      <AnswerCard key={step.id} step={step} figure={figure(step.card)} answers={answers} problem={cardProblem} onCheck={checkAnswers} onHow={step.final ? null : () => void act({ type: "how" })} review={reviewing === step.id} onNext={nextMystery} />
    ) : step.card && !step.final && (step.fields ? step.say.length > 0 && !bench.done.includes(step.id) : true) ? (
      <ShownCard title={step.ask ?? step.task} busy={!!step.need && live}>{figure(step.card)}</ShownCard>
    ) : null;
  const answering = guided && !!step?.fields && working;
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true);
  const lookCloser = view !== "viewer" && (
    <button type="button" onClick={() => goToView("viewer")} className={smallSecondaryButtonClass} data-testid="close-up">
      Look closer
    </button>
  );
  // Below the wide layout, a card to answer needs the buttons' room.
  const controls = live && !inOpening && view !== "computer" && !(answering && !wide) && (view !== "viewer" || kit.hasButtons(api)) && (
    <div className="max-w-[34rem] rounded-xl max-sm:w-full bg-white/92 px-3 py-2.5 shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      {table && !answering && (
        <dl className="mb-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-50 px-2 py-1 text-center text-xs sm:hidden" data-testid="phone-displays">
          {table.displays(stage, off).map((d) => (
            <div key={d.title}>
              <dt className="text-slate-600">{d.title}</dt>
              <dd className="font-semibold text-slate-900">{d.value ?? "off"}</dd>
            </div>
          ))}
        </dl>
      )}
      {kit.hasButtons(api) && <kit.Buttons api={api} act={doIt} also={kit.placesAlso ? lookCloser : null} />}
      {lookCloser && !(kit.placesAlso && kit.hasButtons(api)) && <div className="mt-2 flex justify-center first:mt-0">{lookCloser}</div>}
    </div>
  );
  const views: Record<View, string> = { overview: table ? "the hologram table" : "the bench", viewer: `${kit.viewerName}, close up`, computer: "the computer: your results" };
  const description = `${kit.describe(stage, off)} Looking at ${views[view]}.`;
  const newest = kit.notebook.latest(written);
  const kept = keep && guided;

  const scene = <kit.Scene api={api} act={(a) => !!doIt(a)} on={started} />;
  const cue: SaltyCue | null = guided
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
    : null;
  const stageProps = {
    view,
    targets: kit.targets(api),
    quality,
    onDecline,
    fpsRef,
    onReady,
    orbit,
    mark,
    salty: cue,
  };

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene ${table ? "lab-holo" : ""} bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title={kit.title} briefing={kit.briefing} onlyMode={onlyMode} freeHint={kit.freeHint} backHref={backHref} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${description} Tab moves between the things you can use, Enter uses one; B goes back to the bench; N opens the notebook; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) focusLab();
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="guided-lab">
            {table ? (
              <HologramCanvas {...stageProps}>{scene}</HologramCanvas>
            ) : (
              <GuidedCanvas {...stageProps} radio={{ channel: channelName, on: channel !== "off" }} phone={kit.phone} table={screenTable(newest)} screen={<ComputerPage {...newest} />}>
                {scene}
              </GuidedCanvas>
            )}
          </div>
          <style>{NUDGE_CSS + (table ? HOLO_CSS : "")}</style>
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-40 -translate-x-1/2 max-sm:top-2" role="status">
              <p key={toast.id} className="rounded-full bg-slate-900/80 px-4 py-1.5 text-sm text-white shadow-lg" data-testid="lab-toast">
                {toast.text}
              </p>
            </div>
          )}
          {view !== "overview" && <BackToBench onClick={() => goToView("overview")} next={live && view === "computer" && task !== null} />}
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
          {card && <div className={facts && kit.freeCardHidden ? "max-sm:hidden" : view === "overview" ? undefined : "max-sm:[&>section]:top-42"}>{card}</div>}
          {live && guided && !notebookOpen && (
            <div className={`absolute top-1/2 right-0 z-30 -translate-y-1/2 max-sm:right-auto max-sm:left-3 max-sm:translate-y-0 ${view === "overview" ? "max-sm:top-3" : "max-sm:hidden"}`} data-testid="notebook-tab">
              <button type="button" onClick={() => setNotebookOpen(true)} className="rounded-l-xl bg-white/95 px-2 py-4 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200 [writing-mode:vertical-rl] hover:bg-white max-sm:min-h-11 max-sm:rounded-lg max-sm:px-3 max-sm:py-1 max-sm:[writing-mode:horizontal-tb]" aria-expanded={false} data-testid="notebook-toggle">
                Notebook ({kit.notebook.count(written)}) <span className="text-xs opacity-70 max-sm:hidden">N</span>
              </button>
            </div>
          )}
          {notebookOpen && live && (
            <GuidedNotebook
              bench={written}
              tabs={kit.notebook.tabs}
              first={kit.notebook.first(written)}
              onClose={() => {
                setNotebookOpen(false);
                focusLab();
              }}
            />
          )}
          {helpOpen && <ControlsDialog controls={[...kit.controls, ...controlsFor(!!table)]} onClose={() => setHelpOpen(false)} />}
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
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">{kit.freeTip} · press ? for all the controls</p>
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
            <GuidedReport
              steps={steps}
              parts={PARTS}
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
