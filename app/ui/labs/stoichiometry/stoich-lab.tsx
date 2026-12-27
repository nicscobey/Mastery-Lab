"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { BRIEFING, OPENING, WELCOME_BACK, asLine, labGuide } from "@/lib/labs/stoichiometry/lab-guide";
import { PARTS, makeSteps, waitingOnHeat, type LabStep } from "@/lib/labs/stoichiometry/lesson";
import { balanceShows, contentsG, feel, looksDry, variantOf, type Action, type Bench, type DishAt, type MassField } from "@/lib/labs/stoichiometry/model";
import { apply, newRun, refusalText, stepOf, tick, type Run, type RunAction } from "@/lib/labs/stoichiometry/run";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HandInButton, HandInDialog } from "../shell/hand-in";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { GogglesTint } from "../shell/hud/goggles-tint";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { ReadingBox } from "../shell/hud/reading-box";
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
import { markFor } from "./bench-layout";
import { AnswerCard, LiveCard, WorkedCard } from "./cards";
import { BenchControls, type Can } from "./controls";
import { ComputerPage, Notebook, screenTable } from "./notebook";
import { StoichReport } from "./report";
import { ORBIT_LIMITS, StoichCanvas, type StoichView } from "./stoich-canvas";

// The stoichiometry lab (docs/labs/stoichiometry-lab.md) on the shared lab
// shell (docs/labs/unified-lab-ux.md): the same room, camera, Salty, radio,
// Menu, reading box, start card and hand-in as titration. The bench is the
// pure model in lib/labs/stoichiometry/; this page asks it and shows what it
// says. A first version: a run is kept by whatever `keep` is given (the
// playable demo keeps it in the browser), not yet on the server.

/** A guided run, as it's kept. */
export type SavedRun = { run: Run; said: number; ended: boolean };
export type KeepRun = { load: () => SavedRun | null; save: (run: SavedRun) => void; clear: () => void };

const VIEW_NAMES: Record<StoichView, string> = { overview: "the bench", balance: "the balance, close up", hotplate: "the hot plate, close up", computer: "the computer: your results" };
const VIEW_KEYS: Record<string, StoichView> = { "1": "overview", "2": "balance", "3": "hotplate", "4": "computer" };
const CONTROLS: [string, string][] = [
  ["Click a thing", "Use it: put the dish somewhere, add a scoop, squeeze the acid"],
  ["Click the tongs", "Move the dish while it's hot"],
  ["Click the balance or the hot plate", "Go close up"],
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ["B", "Back to the bench"],
  ["1 2 3 4", "The bench, the balance, the hot plate, the computer"],
  ["N", "Open or close the notebook"],
  ["Drag, or arrow keys", "Look around"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Look straight ahead again"],
  ["Enter", "Salty's next line (guided)"],
  ["Esc", "Close the notebook, or put down what you're carrying"],
  ["?", "This list"],
];
const PLACES: Record<DishAt, string> = { balance: "on the balance", hotplate: "on the hot plate", mat: "on the mat" };
/** What just went wrong, in free play (guided refuses these). */
const SLIP_TOASTS: Record<string, string> = {
  hot_by_hand: "Ouch! That dish is hot. Use the tongs.",
  weighed_hot: "Weighed hot: the balance reads a little low.",
  heated_on_high: "High with liquid in the dish: salt is jumping out.",
  acid_stopped_early: "There's still powder that hasn't reacted.",
};
/** What a step's bench actions want to see. */
function viewFor(step: LabStep | undefined, b: Bench): StoichView {
  if (!step) return "overview";
  if (step.id === "weigh-dish" || step.id === "carbonate" || (step.id.startsWith("weigh-") && b.dishAt === "balance")) return "balance";
  if (step.part === "react" && step.id !== "to-plate") return "hotplate";
  return step.id.startsWith("heat") ? "hotplate" : "overview";
}
const CELLS: Record<MassField, string> = { dish: "Empty dish", dish_carbonate: "Dish and powder", dry: "Dish and salt" };
/** What the balance's reading would be written down as (null: nothing to record). */
function readingCell(step: LabStep | undefined, b: Bench): MassField | null {
  if (b.dishAt !== "balance") return null;
  if (b.mode === "guided") return !step?.allow?.includes("record_mass") ? null : step.id === "weigh-dish" ? "dish" : step.id === "carbonate" ? "dish_carbonate" : "dry";
  if (looksDry(b)) return b.rows.dryG.length < 4 ? "dry" : null;
  if (contentsG(b) < 1e-9) return b.rows.dishG === null ? "dish" : null;
  return b.acidMol < 1e-9 && b.rows.dishCarbonateG === null ? "dish_carbonate" : null;
}
const parseMass = (t: string) => (/^\d{1,3}([.,]\d{1,2})?$/.test(t.trim().replace(/\s*g$/i, "")) ? Number(t.trim().replace(/\s*g$/i, "").replace(",", ".")) : null);

/** Wide enough for the controls to sit in the middle, beside Salty's portrait and bubble. */
const WIDE = "(min-width: 1280px)";
const onWide = (l: () => void) => {
  const q = window.matchMedia(WIDE);
  q.addEventListener("change", l);
  return () => q.removeEventListener("change", l);
};

const newSeed = () => 1 + Math.floor(Math.random() * 2 ** 30);
function newStory(start: Run) {
  const steps = start.bench.mode === "guided" ? makeSteps(start.seed) : [];
  const script = labGuide(steps);
  return { steps, script, salty: createGuideStore(script, start) };
}

export default function StoichLab({ onlyMode = null, keep = null, backHref = "/", onLeave, seed }: { onlyMode?: LabMode | null; keep?: KeepRun | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  const onExit = useRef(() => {});
  const screen = useFullScreen(onExit);
  const { shell, labRef, immersive, fallback, ready, started, onReady } = screen;
  const { graphics, quality, choose: chooseGraphics, onDecline } = useGraphics(null, started, screen.enteredAt, true);
  useEffect(() => {
    preloadStage(quality);
    if (onlyMode !== "free_play") prepareSalty(quality, "plush");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<LabMode>(onlyMode ?? "guided");
  const guided = mode === "guided";
  const [run, setRun] = useState(() => newRun(seed ?? newSeed(), "guided"));
  const bench = run.bench;
  // Read at once by the next action, before the page redraws.
  const runNow = useRef(run);
  const [{ steps, script, salty }, setStory] = useState(() => newStory(run));
  const [view, setView] = useState<StoichView>("overview");
  const [byTongs, setByTongs] = useState(false);
  /** They've reached the student's eyes (a moment after the click). */
  const [gogglesOn, setGogglesOn] = useState(false);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [ended, setEnded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [resumed, setResumed] = useState(false);
  /** A problem just checked: it stays up, worked out, until Next. */
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [cardProblem, setCardProblem] = useState<string | null>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const readingBox = useRef<HTMLFormElement>(null);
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
    if (!reviewing) salty.observe(run);
  }, [salty, run, reviewing]);
  const opened = openingSaid(script, guide);
  const inOpening = guided && opened < OPENING.length;
  const replying = guide.interjecting !== null;
  const now = currentTask(script, guide);
  const task = now ? resolve(now.label, run) : null;
  // The step Salty is on. The bench can be one ahead, while he's still saying the last one's closing lines.
  const step = guided && guide.step > 0 ? steps[guide.step - 1] : undefined;
  const working = guide.phase === "task";
  const benchStep = guided ? stepOf(steps, run) : undefined;
  const inStep = guided ? working && step?.id === benchStep?.id : true;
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
  /** The run moved on: the camera goes to what the new step needs. */
  const commit = useCallback(
    (next: Run) => {
      const before = runNow.current;
      runNow.current = next;
      setRun(next);
      if (next.done.length > before.done.length) {
        // Enter goes back to Salty, not to the thing the student tabbed to.
        picks.focus(null);
        setView(viewFor(stepOf(steps, next), next.bench));
      }
    },
    [steps],
  );
  const act = useCallback(
    (a: RunAction): Run | null => {
      const { run: next, refused } = apply(steps, runNow.current, a);
      if (refused) {
        const text = refusalText(refused, stepOf(steps, runNow.current));
        commit(next);
        if (a.type === "answer") setCardProblem(text);
        else refuse(text);
        return null;
      }
      const slip = guided ? null : Object.keys(next.slips).find((k) => next.slips[k] !== runNow.current.slips[k] && SLIP_TOASTS[k]);
      if (slip) showToast(SLIP_TOASTS[slip]);
      commit(next);
      if (guided && lastReply.current) {
        salty.say([], [lastReply.current]);
        lastReply.current = null;
      }
      return next;
    },
    [steps, commit, refuse, guided, salty, showToast],
  );
  /** A bench action, once Salty has finished explaining the step. */
  const onBench = (a: Action): Run | null => {
    if (ended) return null;
    if (guided && (inOpening || !inStep)) {
      showToast(benchStep ? "Press Next first: Salty will say what comes next." : "You're done at the bench. Hand in when you're ready.");
      return null;
    }
    return act(a);
  };
  const moveDish = (to: DishAt, tongs: boolean) => {
    if (!onBench({ type: "move_dish", to, tongs })) return;
    setByTongs(tongs);
    setView(to === "mat" ? "overview" : to);
  };
  const squeeze = () => {
    const at = stepOf(steps, runNow.current)?.id;
    const next = onBench({ type: "squeeze", squeezes: 1 });
    // Holding the button stops where the step does.
    return next !== null && stepOf(steps, next)?.id === at;
  };

  // Time on the bench: only while something is changing; faster while it heats or cools.
  const settling = !balanceShows(bench).steady;
  const fast = waitingOnHeat(bench);
  const moving = started && !ended && (settling || fast || bench.fizz > 0 || bench.tempC > 23);
  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(() => commit(tick(steps, runNow.current, fast ? 1 : 0.1)), 100);
    return () => window.clearInterval(id);
  }, [moving, fast, steps, commit]);

  const checkAnswers = (given: Record<string, string>, show = false) => {
    if (!step?.fields) return;
    setCardProblem(null);
    const next = act({ type: "answer", given, show });
    if (!next) return;
    if (step.final) setReviewing(step.id);
    else if (next.done.includes(step.id)) {
      showToast("✓ Right!");
      focusLab();
    }
  };
  const nextProblem = () => {
    setReviewing(null);
    focusLab();
  };
  const goToView = useCallback(
    (v: StoichView) => {
      setView(v);
      focusLab();
    },
    [focusLab],
  );

  // ---------------------------------------------------------------- the reading box
  const cell = started && !ended && inStep && view === "balance" && !notebookOpen ? readingCell(step, bench) : null;
  const shows = balanceShows(bench);
  const record = (value: number) => {
    if (!cell || !act({ type: "record_mass", field: cell, typedG: value })) return false;
    showToast(`✓ Recorded: ${value.toFixed(2)} g`);
    if (!guided || stepOf(steps, runNow.current)?.id !== "carbonate") focusLab();
    return true;
  };

  // ---------------------------------------------------------------- what a click does (shell/pick.tsx)
  const to = inStep ? step?.to : undefined;
  const pickUp = (id: "dish" | "tongs", tongs: boolean) => {
    const places = (Object.keys(PLACES) as DishAt[]).filter((p) => p !== bench.dishAt);
    picks.pickUp(id, tongs ? "the tongs" : "the dish", Object.fromEntries(places.map((p) => [p, { label: `Put the dish ${PLACES[p]}`, activate: () => moveDish(p, tongs) }])));
    if (view !== "overview") goToView("overview");
    showToast("Now click where it goes: the balance, the hot plate or the mat. Esc puts it back.");
  };
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    if (!ended) {
      if (!bench.goggles) items.goggles = { label: "Put on your goggles", activate: () => void onBench({ type: "goggles" }) };
      if (!guided) {
        items.dish = { label: "Pick up the dish", activate: () => pickUp("dish", false) };
        items.tongs = { label: "Pick up the dish with the tongs", activate: () => pickUp("tongs", true) };
      } else {
        const next = to && bench.dishAt !== to ? to : null;
        items.dish = { label: next ? `Put the dish ${PLACES[next]}` : "The evaporating dish", activate: () => (next ? moveDish(next, false) : refuse(refusalText("not_now", benchStep))) };
        items.tongs = { label: next ? `Put the dish ${PLACES[next]}, with the tongs` : "Tongs, for a hot dish", activate: () => (next ? moveDish(next, true) : refuse(feel(bench.tempC) === "cool" ? "We'll need the tongs once the dish is hot." : refusalText("not_now", benchStep))) };
      }
      items.jar = { label: `Add a scoop of ${variantOf(bench).formula}`, activate: () => void onBench({ type: "scoop" }) };
      items.acid = { label: "Squeeze in some acid", activate: () => void squeeze() };
      items.tare = { label: "Tare", activate: () => showToast("No need to tare today: we weigh the empty dish and subtract it.") };
    }
    if (view !== "balance") items.balance = { label: to === "balance" && bench.dishAt !== "balance" ? "Put the dish on the balance" : "Go to the balance", activate: () => (to === "balance" && bench.dishAt !== "balance" ? moveDish("balance", false) : goToView("balance")) };
    if (view !== "hotplate") items.hotplate = { label: to === "hotplate" && bench.dishAt !== "hotplate" ? "Put the dish on the hot plate" : "Go to the hot plate", activate: () => (to === "hotplate" && bench.dishAt !== "hotplate" ? moveDish("hotplate", false) : goToView("hotplate")) };
    if (view !== "computer") items.computer = { label: "Go to the computer: your results", activate: () => goToView("computer") };
    items.radio = { label: `Change the radio station (now ${channel === "off" ? "off" : channelName})`, activate: () => showToast(tuneNext()) };
    if (guided && !ended) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  useEffect(() => () => picks.putDown(), []);

  // ---------------------------------------------------------------- starting, keeping, handing in
  // Kept at each step, answer and reading, not at every tick of the clock.
  const worthKeeping = JSON.stringify([run.done.length, run.answers, bench.rows, bench.scoops, bench.acidMol, bench.dishAt, bench.plate, opened, ended]);
  useEffect(() => {
    if (!keep || !guided || !started || runNow.current.done.length + opened === 0) return;
    keep.save({ run: runNow.current, said: opened, ended });
  }, [keep, guided, started, worthKeeping, opened, ended]);
  const begin = (next: Run, saved: SavedRun | null) => {
    const story = newStory(next);
    if (saved) {
      story.salty.resume(next, saved.said);
      if (saved.said >= OPENING.length && !saved.ended) story.salty.say([asLine(WELCOME_BACK)]);
    }
    runNow.current = next;
    setRun(next);
    setStory(story);
    setReviewing(null);
    setCardProblem(null);
    setByTongs(false);
    setGogglesOn(false);
    lastReply.current = null;
    picks.putDown();
    setView(viewFor(stepOf(story.steps, next), next.bench));
    setResumed(saved !== null);
    setEnded(saved?.ended ?? false);
    setReportOpen(saved?.ended ?? false);
  };
  const enterLab = async (chosen: LabMode) => {
    await screen.enter();
    setMode(chosen);
    setNotebookOpen(false);
    const saved = chosen === "guided" ? (keep?.load() ?? null) : null;
    begin(saved?.run ?? newRun(seed ?? newSeed(), chosen), saved);
  };
  const startAgain = () => {
    if (guided) keep?.clear();
    begin(newRun(seed ?? newSeed(), mode), null);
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
    if (e.key === "Escape") return picks.getState().held ? picks.putDown() : notebookOpen ? setNotebookOpen(false) : undefined;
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
    if (e.key === "n" || e.key === "N") return ended ? undefined : setNotebookOpen((o) => !o);
    if (VIEW_KEYS[e.key]) {
      e.preventDefault();
      return goToView(VIEW_KEYS[e.key]);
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
  const mark = live && guided && inStep && !replying && view !== "computer" ? markFor(step, bench) : null;
  const stage = step && guide.phase === "say" ? (step.say[guide.line]?.stage ?? 0) : 0;
  const card =
    !live || notebookOpen || view === "computer" ? null : !guided ? (
      bench.scoops > 0 && view !== "balance" && <LiveCard bench={bench} />
    ) : !step ? null : guide.phase === "say" && step.worked ? (
      step.worked === "live" ? <LiveCard bench={bench} /> : <WorkedCard kind={step.worked} stage={stage} />
    ) : working && step.fields ? (
      <AnswerCard key={step.id} step={step} run={run} problem={cardProblem} onCheck={checkAnswers} review={reviewing === step.id} onNext={nextProblem} />
    ) : working && step.own === "live" ? (
      <LiveCard bench={bench} />
    ) : null;
  const allow = (a: Action["type"]) => (guided ? inStep && !!step?.allow?.includes(a) : true);
  const can: Can = {
    scoop: allow("scoop") && bench.acidMol === 0 && !bench.dried,
    squeeze: allow("squeeze") && (guided || (bench.dishAt === "hotplate" && !bench.dried)),
    heat: allow("plate") && bench.dishAt === "hotplate" && !(guided && step?.id.startsWith("cool")),
    move: guided && to && bench.dishAt !== to ? to : null,
    again: !guided,
  };
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true);
  const controls = live && !inOpening && view !== "computer" && !(guided && step?.fields) && (
    <BenchControls
      bench={bench}
      can={can}
      fast={fast}
      onScoop={() => void onBench({ type: "scoop" })}
      onUnscoop={() => void onBench({ type: "unscoop" })}
      onSqueeze={squeeze}
      onHeat={(setting) => void onBench({ type: "plate", setting })}
      onMove={(place) => moveDish(place, feel(bench.tempC) !== "cool")}
      onAgain={startAgain}
    />
  );
  const kept = keep && guided;

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title="Stoichiometry: making salt" briefing={BRIEFING} onlyMode={onlyMode} freeHint="Run the experiment your own way" backHref={backHref} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`3D lab bench with a balance, a hot plate, a jar of powder and a bottle of acid. The dish is ${PLACES[bench.dishAt]}. Looking at ${VIEW_NAMES[view]}. Tab moves between the things you can use, Enter uses one; B goes back to the bench; N opens the notebook; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) focusLab();
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="stoich-lab">
            <StoichCanvas
              bench={bench}
              view={view}
              byTongs={byTongs}
              onGogglesOn={() => setGogglesOn(true)}
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              radio={{ channel: channelName, on: channel !== "off" }}
              mark={mark}
              readingBox={cell ? readingBox : null}
              table={screenTable(run)}
              screen={<ComputerPage run={run} />}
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
          {bench.goggles && gogglesOn && <GogglesTint />}
          <style>{NUDGE_CSS}</style>
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-40 max-sm:top-[63%] -translate-x-1/2" role="status">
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
            <LabMenu graphics={graphics} quality={quality} onGraphics={chooseGraphics} channel={channel} onChannel={setChannel} items={() => null} onControls={() => setHelpOpen(true)} onLeave={() => setConfirmLeave(true)} />
          </div>
          {/* On a phone the close-up's Back to bench is under the task, so the card goes under that. */}
          {card && <div className={view === "overview" ? undefined : "max-sm:[&>section]:top-42 max-sm:[&>section]:max-h-[42%]"}>{card}</div>}
          {cell && (
            <ReadingBox
              ref={readingBox}
              cell={cell === "dry" ? `${CELLS.dry}, heating ${bench.rows.dryG.length + 1}` : CELLS[cell]}
              unit="g"
              placeholder="0.00"
              parse={parseMass}
              format="Type the mass the balance shows, like 41.37"
              hint={cell === "dish_carbonate" ? "" : "Wait for the number to settle, type it, then press Enter."}
              shows={{ label: "The balance shows", text: shows.showing.toFixed(2), steady: shows.steady }}
              onRecord={record}
            />
          )}
          {live && !notebookOpen && (
            <div className={`absolute top-1/2 right-0 z-30 -translate-y-1/2 max-sm:right-auto max-sm:left-3 max-sm:translate-y-0 ${view === "overview" ? "max-sm:top-3" : "max-sm:hidden"}`} data-testid="notebook-tab">
              <button type="button" onClick={() => setNotebookOpen(true)} className="rounded-l-xl bg-white/95 px-2 py-4 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200 [writing-mode:vertical-rl] hover:bg-white max-sm:min-h-11 max-sm:rounded-lg max-sm:px-3 max-sm:py-1 max-sm:[writing-mode:horizontal-tb]" aria-expanded={false} data-testid="notebook-toggle">
                Notebook <span className="text-xs opacity-70 max-sm:hidden">N</span>
              </button>
            </div>
          )}
          {notebookOpen && live && (
            <Notebook
              run={run}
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
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">Goggles on, then click things to use them · drag to look around · press ? for all the controls</p>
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
            <StoichReport
              steps={steps}
              run={run}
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
