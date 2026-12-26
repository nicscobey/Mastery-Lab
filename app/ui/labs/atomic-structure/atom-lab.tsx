"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { ELEMENTS, PARTICLES, chargeOf, signed, spoken, valence, type Particle } from "@/lib/labs/atomic-structure/atoms";
import { ATOMIC_BRIEFING, OPENING, WELCOME_BACK, asLine, atomicGuide } from "@/lib/labs/atomic-structure/guide";
import { apply, initialBench, isLocked, refusalText, stepOf, type Action, type Bench } from "@/lib/labs/atomic-structure/model";
import { PARTS, lookBack, makeSteps } from "@/lib/labs/atomic-structure/steps";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { isRefused } from "@/lib/labs/core/model";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HOLO_CSS } from "../shell/hologram/screen";
import { faceFront, nudge, resetTurntable } from "../shell/hologram/turntable";
import { HandInButton, HandInDialog } from "../shell/hand-in";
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
import { AtomCanvas, ORBIT_LIMITS, type AtomView } from "./atom-canvas";
import { AnswerCard, LiveCard, TableCard, TargetCard, WorkedCard } from "./cards";
import { ParticleControls } from "./controls";
import { PAD_IDS } from "./places";
import { displaysOf } from "./builder";
import { AtomNotebook, atomsBuilt } from "./notebook";
import { AtomReport } from "./report";

// The atomic structure lab (docs/labs/atomic-structure-lab.md) on the shared
// lab shell (docs/labs/unified-lab-ux.md): the same camera, Salty, radio,
// Menu, start card and hand-in as titration, at the hologram table
// (docs/labs/hologram-table.md). The bench is the pure
// model in lib/labs/atomic-structure/model.ts; this page asks it and shows
// what it says. A first version: a run is kept by whatever `keep` is given
// (the playable demo keeps it in the browser), not yet on the server.

/** A guided run, as it's kept. */
export type SavedRun = { seed: number; bench: Bench; said: number; ended: boolean };
export type KeepRun = { load: () => SavedRun | null; save: (run: SavedRun) => void; clear: () => void };

const VIEW_NAMES: Record<AtomView, string> = { overview: "the hologram table", builder: "the atom, close up" };
const VIEW_KEYS: Record<string, AtomView> = { "1": "overview", "2": "builder" };
const CONTROLS: [string, string][] = [
  ["Drag a particle from its pad into the light", "Add it to the atom"],
  ["Drag a particle out of the atom", "Take it away"],
  ["Drag the table, or Q and E", "Turn the table and the atom on it"],
  ["Drag the space around the atom", "Turn it, or tilt it to see it from above"],
  ["Click a pad", "Add one of that particle"],
  ["+ and − at the bottom", "Add one or take one away (hold to go faster)"],
  ["Click the table", "See the atom close up"],
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ["B", "Back to the whole table"],
  ["1 2", "The whole table, the atom close up"],
  ["N", "Open or close the notebook"],
  ["Drag anywhere else, or arrow keys", "Look around"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Turn the table and yourself back to the front"],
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
function newRun(seed: number, bench: Bench) {
  const steps = makeSteps(seed);
  const script = atomicGuide(steps);
  return { seed, steps, script, salty: createGuideStore(script, bench) };
}
const dishOf = (at: string | undefined): Particle | null => PARTICLES.find((p) => PAD_IDS[p] === at) ?? null;

export default function AtomLab({ onlyMode = null, keep = null, backHref = "/", onLeave, seed }: { onlyMode?: LabMode | null; keep?: KeepRun | null; backHref?: string; onLeave?: () => void; seed?: number }) {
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
  const [view, setView] = useState<AtomView>("overview");
  const [cloud, setCloud] = useState(false);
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
        const text = refusalText(res.refused, "what" in a ? a.what : undefined);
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
  const reset = useCallback((b: Bench) => {
    benchNow.current = b;
    setBench(b);
    setReviewing(null);
    setCardProblem(null);
  }, []);

  // A step's own atom goes in as Salty starts on it.
  const entering = guided && started && step?.load && step.id === benchStep?.id && !bench.loaded.includes(step.id);
  useLayoutEffect(() => {
    if (!entering) return;
    act({ type: "load" });
    faceFront();
  }, [entering, act]);

  /** One particle in or out. Not while Salty is still explaining the last step: the next one starts from its own atom. */
  const change = (what: Particle, by: 1 | -1) => {
    if (ended) return false;
    if (guided && (inOpening || step?.id !== benchStep?.id)) {
      showToast(benchStep ? "Press Next first: Salty will say what comes next." : "You're done building. Hand in when you're ready.");
      return false;
    }
    return act({ type: by === 1 ? "add" : "remove", what }) !== null;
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
  const checkAtom = () => {
    const next = act({ type: "check_atom" });
    if (step && next?.done.includes(step.id)) showToast("✓ Right!");
  };
  const goToView = useCallback(
    (v: AtomView) => {
      setView(v);
      focusLab();
    },
    [focusLab],
  );

  // ---------------------------------------------------------------- what a click does (shell/pick.tsx)
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    if (!ended) for (const what of PARTICLES) items[PAD_IDS[what]] = { label: `Add one ${PAD_IDS[what].slice(0, -1)}`, activate: () => void change(what, 1) };
    if (view !== "builder") items.builder = { label: "Drag to turn, click for a closer look", activate: () => goToView("builder") };
    if (guided && !ended) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  useEffect(() => () => picks.putDown(), []);

  // ---------------------------------------------------------------- starting, keeping, handing in
  useEffect(() => {
    if (!keep || !guided || !started || bench.done.length + opened === 0) return;
    keep.save({ seed: run.seed, bench, said: opened, ended });
  }, [keep, guided, started, bench, opened, ended, run.seed]);
  const enterLab = async (chosen: LabMode) => {
    await screen.enter();
    resetTurntable();
    setMode(chosen);
    setView("overview");
    setNotebookOpen(false);
    const saved = chosen === "guided" ? (keep?.load() ?? null) : null;
    if (saved) {
      const next = newRun(saved.seed, saved.bench);
      next.salty.resume(saved.bench, saved.said);
      if (saved.said >= OPENING.length && !saved.ended) next.salty.say([asLine(WELCOME_BACK)]);
      setRun(next);
      reset(saved.bench);
    } else {
      setRun(newRun(seed ?? newSeed(), initialBench()));
      reset(initialBench());
    }
    setResumed(saved !== null);
    setEnded(saved?.ended ?? false);
    setReportOpen(saved?.ended ?? false);
  };
  const startAgain = () => {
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
    if (e.key === "q" || e.key === "Q" || e.key === "e" || e.key === "E") {
      e.preventDefault();
      return nudge(e.key.toLowerCase() === "q" ? -1 : 1, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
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
      Object.assign(orbit.current, clampOrbit(ORBIT_LIMITS[view], { ...o, ...look[e.key] }));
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
  const mark = live && working && !replying && step?.goal && view === "overview" ? dishOf(step.line.at) : null;
  const gold = guided ? (step?.gold ?? false) : true;
  const off = guided && step?.off && !bench.done.includes(step.id) ? step.off : [];
  const answers = step ? (bench.answers[step.id] ?? {}) : {};
  const q = chargeOf(bench.counts);
  // Some questions are worked out on the card alone (an atomic mass, a hidden ion), which needs the room.
  const cardOnly = step?.card?.show === "average" || step?.card?.show === "table" || (working && !!step?.fields && PARTICLES.every((k) => bench.counts[k] === 0));
  const card =
    !live || notebookOpen ? null : !guided ? (
      <LiveCard counts={bench.counts}>
        <p className="mt-2 text-sm text-slate-700" data-testid="free-facts">
          {bench.counts.p === 0
            ? "Add a proton to make an element."
            : `${ELEMENTS[bench.counts.p].name}, ${q === 0 ? "a neutral atom" : q > 0 ? "a cation" : "an anion"}, with ${bench.counts.e === 0 ? "no electrons" : `${valence(bench.counts.e)} electron${valence(bench.counts.e) === 1 ? "" : "s"} in its outermost shell`}.${Math.abs(q) > 4 ? " Real ions of these elements never have this much charge." : ""}`}
        </p>
      </LiveCard>
    ) : !step || (step.load && !bench.loaded.includes(step.id)) ? null : step.fields ? (
      !working && step.card?.show === "average" && step.card.how === "worked" ? <WorkedCard of={step.card.of} /> : !working && step.card?.show === "table" && !step.again && !bench.done.includes(step.id) ? <TableCard box={step.card.box} /> : working && <AnswerCard key={step.id} tall={cardOnly} step={step} answers={answers} problem={cardProblem} onCheck={checkAnswers} back={lookBack(steps, step)} onShow={step.final || step.again ? null : () => void act({ type: "show" })} review={reviewing === step.id} onNext={nextMystery} />
    ) : step.card?.show === "live" ? (
      <LiveCard counts={bench.counts} />
    ) : step.card?.show === "target" || step.card?.show === "named" ? (
      <TargetCard named={step.card.show === "named"} atom={step.card.atom} help={bench.checks[step.id]?.help ?? null} shown={bench.checks[step.id]?.shown ?? false} back={lookBack(steps, step)} onShow={() => void act({ type: "show" })} done={bench.done.includes(step.id)} />
    ) : null;
  const locked = guided && (isLocked(step) || !working);
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true);
  const controls = !cardOnly && live && !inOpening && (
    <ParticleControls
      counts={bench.counts}
      // One particle to add is marked on the bench; a whole atom gets its counts.
      goal={working && !dishOf(step?.line.at) ? (step?.goal ?? null) : null}
      locked={locked}
      displays={displaysOf(bench, off)}
      onChange={change}
      cloud={cloud}
      onCloud={() => setCloud((c) => !c)}
      onCloseUp={view === "builder" ? null : () => goToView("builder")}
      onCheck={working && step?.build ? checkAtom : null}
      onClear={guided ? null : () => void act({ type: "clear" })}
    />
  );
  const description = `An atom on a 3D hologram table. ${bench.counts.p ? spoken(bench.counts) : "No element yet"}. ${bench.counts.p} protons, ${bench.counts.n} neutrons, ${bench.counts.e} electrons${off.includes("charge") ? "" : `, charge ${signed(q)}`}. Looking at ${VIEW_NAMES[view]}.`;
  const kept = keep && guided;

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene lab-holo bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title="Atomic structure" briefing={ATOMIC_BRIEFING} onlyMode={onlyMode} freeHint="Build any atom or ion up to calcium" backHref={backHref} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${off.length ? "An atom on a 3D hologram table, with its displays off." : description} Tab moves between the things you can use, Enter uses one; B goes back to the whole table; N opens the notebook; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) focusLab();
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="atom-lab">
            <AtomCanvas
              bench={bench}
              view={view}
              cloud={cloud}
              gold={gold}
              off={off}
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              on={started}
              locked={locked || !live}
              change={change}
              mark={mark}
              // The periodic table's card is wider than the rest.
              card={step?.card?.show === "table" ? 545 : 400}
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
            />
          </div>
          <style>{NUDGE_CSS + HOLO_CSS}</style>
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-40 max-sm:top-1/2 -translate-x-1/2" role="status">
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
                Notebook ({atomsBuilt(steps, bench).length}) <span className="text-xs opacity-70 max-sm:hidden">N</span>
              </button>
            </div>
          )}
          {notebookOpen && live && (
            <AtomNotebook
              steps={steps}
              bench={bench}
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
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">Drag a particle into the light, or click its pad · drag the table to turn it · press ? for all the controls</p>
                )
              }
              controls={wide && controls}
              handIn={
                <div className="flex flex-col items-stretch gap-2 max-sm:w-full sm:max-[880px]:mb-44 sm:items-end">
                  {allDone && !notebookOpen && <HandInButton onClick={() => setConfirmHandIn(true)} />}
                  {!wide && controls}
                </div>
              }
            />
          )}
          {ended && reportOpen && started && (
            <AtomReport
              steps={steps}
              bench={bench}
              onClose={() => {
                setReportOpen(false);
                focusLab();
              }}
              onLeave={leaveLab}
            />
          )}
        </div>
      )}
    </div>
  );
}
