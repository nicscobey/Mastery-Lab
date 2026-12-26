"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { MOLE_BRIEFING, OPENING, WELCOME_BACK, moleGuide } from "@/lib/labs/mole-conversions/guide";
import { apply, balanceText, gramsIn, initialBench, canShow, isDone as isStepDone, redoChallenge, refusalText, results, stepOf, type Action, type Bench, type Size } from "@/lib/labs/mole-conversions/model";
import { PARTS, makeSteps, type Say } from "@/lib/labs/mole-conversions/steps";
import { CLASS_JARS, NEW_JARS, SUBSTANCES, molesOf, particlesOf, sci, three, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { isRefused } from "@/lib/labs/core/model";
import { Goggles } from "../equipment/goggles/put-on";
import { HologramCanvas, hologramLimits } from "../guided/hologram-canvas";
import type { View } from "../guided/kit";
import { reducedMotion } from "../guided/parts";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HandInButton, HandInDialog } from "../shell/hand-in";
import { HOLO_CSS } from "../shell/hologram/screen";
import { faceFront, nudge, resetTurntable } from "../shell/hologram/turntable";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { GogglesTint } from "../shell/hud/goggles-tint";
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
import { AnswerCard, ShowCard, WeighCard, WeighReview } from "./cards";
import { PressControls, SampleControls } from "./controls";
import { readoutsOf, type CounterShows } from "./counter";
import { GOGGLES_ON_PAD, jarId } from "./places";
import { MoleNotebook, samplesKept } from "./notebook";
import { MoleReport } from "./report";
import { MoleScene, targetsFor } from "./table";

// The mole conversions lab (docs/labs/mole-conversions-lab.md) on the shared
// lab shell (docs/labs/unified-lab-ux.md) and at the hologram table
// (docs/labs/hologram-table.md): the same room, camera, Salty, radio, Menu,
// start card and hand-in as the other labs. The bench is the pure
// model in lib/labs/mole-conversions/model.ts; this page asks it and shows
// what it says. A first version: a run is kept by whatever `keep` is given
// (the playable demo keeps it in the browser), not yet on the server.

/** A guided run, as it's kept. */
export type SavedRun = {
  seed: number;
  bench: Bench;
  said: number;
  ended: boolean;
  /** How many times the challenge has been redone, and how the first try went. */
  round?: number;
  first?: number;
};
export type KeepRun = { load: () => SavedRun | null; save: (run: SavedRun) => void; clear: () => void };

const VIEW_NAMES: Record<View, string> = { overview: "the hologram table", viewer: "the particles, close up", computer: "" };
const VIEW_KEYS: Record<string, View> = { "1": "overview", "2": "viewer" };
const CONTROLS: [string, string][] = [
  ["Drag from a jar to the balance, or click the jar", "Add some of it to the weigh boat"],
  ["+ and − under the table", "Add some or take some out (hold to go faster)"],
  ["Drag the table, or Q and E", "Turn the table and the particles over it"],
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
function newRun(seed: number, bench: Bench, round = 0, first?: number) {
  const steps = makeSteps(seed, round);
  const script = moleGuide(steps);
  return { seed, round, first, steps, script, salty: createGuideStore(script, bench) };
}
export default function MoleLab({ onlyMode = null, keep = null, backHref = "/", onLeave, seed }: { onlyMode?: LabMode | null; keep?: KeepRun | null; backHref?: string; onLeave?: () => void; seed?: number }) {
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
  const [bench, setBench] = useState(() => initialBench());
  // Read at once by the next action, before the page redraws.
  const benchNow = useRef(bench);
  const [run, setRun] = useState(() => newRun(seed ?? newSeed(), bench));
  const { steps, script, salty } = run;
  const [view, setView] = useState<View>("overview");
  /** The jar and size last used, so a click on a jar adds what the student is adding. */
  const [chosen, setChosen] = useState<{ step: string | null; of: SubstanceId } | null>(null);
  const [size, setSize] = useState<Size>("scoop");
  const [freeJars, setFreeJars] = useState(CLASS_JARS);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [ended, setEnded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [resumed, setResumed] = useState(false);
  /** A challenge just checked: its answers stay up, explained, until Next. */
  const [reviewing, setReviewing] = useState<string | null>(null);
  /** They've reached the student's eyes (a moment after the click). */
  const [gogglesOn, setGogglesOn] = useState(false);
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
  const lastReply = useRef<Say | null>(null);
  const refuse = useCallback(
    (text: string) => {
      if (!guided) return showToast(text);
      const line: Say = { text, mood: "worried" };
      salty.say([line], lastReply.current ? [lastReply.current] : []);
      lastReply.current = line;
    },
    [guided, salty, showToast],
  );
  const act = useCallback(
    (a: Action): Bench | null => {
      const res = apply(guided ? steps : [], benchNow.current, a);
      if (isRefused(res)) {
        const text = a.type === "check_sample" && res.refused === "blank" ? "The boat is empty. Weigh out your sample first, then check it." : refusalText(res.refused);
        if (a.type === "answer") setCardProblem(text);
        else refuse(text);
        return null;
      }
      // A step done: Enter goes back to Salty, not to the jar the student tabbed to.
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

  // A step's own sample goes in as Salty starts on it.
  const entering = guided && started && step?.load && step.id === benchStep?.id && !bench.loaded.includes(step.id);
  useLayoutEffect(() => {
    if (!entering) return;
    act({ type: "load" });
    faceFront();
  }, [entering, act]);

  const jars = guided ? (step?.jars ?? (bench.done.length ? NEW_JARS : CLASS_JARS)) : freeJars;
  const asked = step?.final ? null : (step?.weigh?.of ?? step?.fill ?? null);
  const from = (chosen && chosen.step === (step?.id ?? null) && jars.includes(chosen.of) ? chosen.of : null) ?? asked ?? (bench.boat && jars.includes(bench.boat.of) ? bench.boat.of : jars[0]);
  /** Not while Salty is still explaining the last step: the next one starts from its own sample. */
  const early = () => {
    if (guided && (inOpening || step?.id !== benchStep?.id || reviewing)) {
      showToast(benchStep ? "Press Next first: Salty will say what comes next." : "You're done weighing. Hand in when you're ready.");
      return true;
    }
    return false;
  };
  const move = (of: SubstanceId, much: Size, by: 1 | -1) => {
    if (ended || early()) return false;
    setChosen({ step: step?.id ?? null, of });
    setSize(much);
    return act(by === 1 ? { type: "add", of, size: much } : { type: "remove", size: much }) !== null;
  };
  const press = (type: "goggles" | "tare") => {
    if (!ended && !early()) act({ type });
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
  const nextChallenge = () => {
    setReviewing(null);
    focusLab();
  };
  const checkSample = () => {
    if (early()) return;
    const next = act({ type: "check_sample" });
    if (!step || !next?.done.includes(step.id)) return;
    if (step.final) setReviewing(step.id);
    else showToast("✓ Right!");
  };
  const goToView = useCallback(
    (v: View) => {
      setView(v);
      focusLab();
    },
    [focusLab],
  );

  // ---------------------------------------------------------------- what a click does (shell/pick.tsx)
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    const amount = { scoop: "a scoop", spoon: "a spoonful", pinch: "a pinch" }[size];
    if (!ended && !bench.goggles) items.goggles = { label: "Put on your goggles", activate: () => press("goggles") };
    if (!ended && !bench.tared) items.tare = { label: "Tare: set the balance to zero", activate: () => press("tare") };
    if (!ended) for (const of of jars) items[jarId(of)] = { label: `Add ${SUBSTANCES[of].form === "liquid" ? "some" : `${amount} of`} ${SUBSTANCES[of].name}`, activate: () => void move(of, size, 1) };
    if (view !== "viewer") items.viewer = { label: "Drag to turn, click for a closer look", activate: () => goToView("viewer") };
    if (guided && !ended) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  useEffect(() => () => picks.putDown(), []);

  // ---------------------------------------------------------------- starting, keeping, handing in
  useEffect(() => {
    if (!keep || !guided || !started || bench.done.length + opened === 0) return;
    keep.save({ seed: run.seed, bench, said: opened, ended, round: run.round, first: run.first });
  }, [keep, guided, started, bench, opened, ended, run.seed, run.round, run.first]);
  const enterLab = async (chosen: LabMode) => {
    resetTurntable();
    await screen.enter();
    setMode(chosen);
    setView("overview");
    setNotebookOpen(false);
    const saved = chosen === "guided" ? (keep?.load() ?? null) : null;
    if (saved) {
      const next = newRun(saved.seed, saved.bench, saved.round, saved.first);
      next.salty.resume(saved.bench, saved.said);
      if (saved.said >= OPENING.length && !saved.ended) next.salty.say([WELCOME_BACK]);
      setRun(next);
      reset(saved.bench);
    } else {
      const fresh = initialBench(chosen === "free_play");
      setRun(newRun(seed ?? newSeed(), fresh));
      reset(fresh);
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
  const again = () => {
    const back = redoChallenge(steps, bench);
    const next = newRun(run.seed, back, run.round + 1, run.first ?? results(steps, bench).filter((r) => r.right).length);
    next.salty.resume(back, OPENING.length);
    setRun(next);
    reset(back);
    setHeard(0);
    setEnded(false);
    setReportOpen(false);
    focusLab();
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
  const doing = live && guided && working && !reviewing && step !== undefined && !isStepDone(step, bench);
  const mark = !doing || replying || view !== "overview" ? null : (step.press ?? (bench.boat ? null : asked));
  const counterOff = guided && step?.off === true && !isStepDone(step, bench);
  const counter: CounterShows = counterOff ? "off" : (bench.boat ?? "empty");
  const isDone = step ? isStepDone(step, bench) : false;
  const card =
    !live || notebookOpen ? null : !guided ? (
      <ShowCard card={{ show: "live" }} bench={bench} free={from} />
    ) : !step || (step.load && !bench.loaded.includes(step.id)) ? null : step.weigh ? (
      reviewing === step.id ? (
        <WeighReview weigh={step.weigh} help={bench.checks[step.id]?.help ?? null} onNext={nextChallenge} />
      ) : (
        // The challenge's sample waits for Salty to finish introducing it.
        (!step.final || working) && <WeighCard weigh={step.weigh} card={step.card?.(bench) ?? null} final={step.final ?? false} help={bench.checks[step.id]?.help ?? null} done={isDone} />
      )
    ) : step.fields ? (
      working ? (
        <AnswerCard key={step.id} step={step} bench={bench} problem={cardProblem} onCheck={checkAnswers} review={reviewing === step.id} onNext={nextChallenge} onShow={canShow(steps, step) ? () => void act({ type: "show_me" }) : null} />
      ) : step.worked && !isDone ? (
        <ShowCard card={step.worked} bench={bench} built={guide.phase === "say" ? step.build?.[guide.line] : undefined} />
      ) : null
    ) : (
      <ShowCard card={step.card?.(bench) ?? null} bench={bench} />
    );
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true);
  const controls = doing && step.press ? <PressControls what={step.press} onPress={() => press(step.press!)} /> : live && bench.goggles && bench.tared && (!guided || (doing && (step.weigh !== undefined || step.fill !== undefined))) && (
    <SampleControls
      bench={bench}
      jars={jars}
      from={from}
      onFrom={(of) => setChosen({ step: step?.id ?? null, of })}
      onMove={(much, by) => move(from, much, by)}
      onEmpty={() => void act({ type: "empty" })}
      onCheck={guided && step?.weigh ? checkSample : null}
      displays={readoutsOf(counter, balanceText(bench)).slice(1)}
      onSwap={
        guided
          ? null
          : () => {
              act({ type: "empty" });
              setFreeJars((j) => (j === CLASS_JARS ? NEW_JARS : CLASS_JARS));
            }
      }
    />
  );
  const targets = useMemo(() => targetsFor(jars), [jars]);
  const inBoat = bench.boat && SUBSTANCES[bench.boat.of];
  const description = `Hologram table with a balance, three jars and a particle counter. Balance: ${balanceText(bench)} grams. ${
    inBoat ? `${inBoat.name} in the boat${counterOff ? "" : `: ${three(molesOf(inBoat, gramsIn(bench)))} moles, ${sci(particlesOf(inBoat, gramsIn(bench)))} ${inBoat.particles}`}` : "The boat is empty"
  }. Looking at ${VIEW_NAMES[view]}.`;
  const kept = keep && guided;

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene lab-holo bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title="Moles, particles and mass" briefing={MOLE_BRIEFING} onlyMode={onlyMode} freeHint="Weigh anything, and see its moles and particles" backHref={backHref} onEnter={(m) => void enterLab(m)} />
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
          <div className="absolute inset-0" data-testid="mole-lab">
            <HologramCanvas
              view={view}
              afterCamera={<Goggles at={GOGGLES_ON_PAD} yaw={Math.PI - 0.3} size={0.6} worn={bench.goggles} onWorn={() => setGogglesOn(true)} />}
              targets={targets}
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              mark={mark === "tare" || mark === null ? null : mark === "goggles" ? mark : jarId(mark)}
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
              <MoleScene bench={bench} jars={jars} counter={counter} quality={quality} on={started} tareNext={mark === "tare"} onAdd={(of) => move(of, size, 1)} />
            </HologramCanvas>
          </div>
          <style>{NUDGE_CSS + HOLO_CSS}</style>
          {bench.goggles && gogglesOn && guided && <GogglesTint />}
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
                Notebook ({samplesKept(bench).length}) <span className="text-xs opacity-70 max-sm:hidden">N</span>
              </button>
            </div>
          )}
          {notebookOpen && live && (
            <MoleNotebook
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
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">Drag from a jar to the balance, or click it · drag the table to turn it · press ? for all the controls</p>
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
            <MoleReport
              steps={steps}
              bench={bench}
              first={run.round ? run.first : undefined}
              onAgain={again}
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
