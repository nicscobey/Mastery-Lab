"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { getDensityAttempt, handInDensityAttempt, startDensityAttempt, type DensityHandIn } from "@/lib/density-attempt-actions";
import type { LabAccess } from "@/lib/labs/access";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { isRefused, type ModelEvent } from "@/lib/labs/core/model";
import { BALANCE, CYLINDER, LAB_VERSION, type MetalId } from "@/lib/labs/density/constants";
import { DENSITY_GUIDE, asLine, type DensitySnapshot } from "@/lib/labs/density/guide";
import { benchAtStep } from "@/lib/labs/density/jump";
import { balanceShows, check, densityModel, initialBench, levelML, type Action, type Bench, type Refusal, type VolumeField } from "@/lib/labs/density/model";
import { randomize, type BenchSetup } from "@/lib/labs/density/randomize";
import { benchFrom, resumeOf, type LabEvent, type SavedDensityAttempt } from "@/lib/labs/density/saved";
import { BRIEFING, DENSITY_BRIEFING, DROPPED_LINE, FILL_LEVEL_LINE, REPLIES, WELCOME_BACK, type Line } from "@/lib/labs/density/script";
import { ANSWER_IDS, CALCULATIONS, QUESTIONS, checkAnswer, scoreAttempt, type AnswerValue, type Score } from "@/lib/labs/density/scoring";
import { STEPS, STEP_TASKS, stepOf } from "@/lib/labs/density/steps";
import { labPageHref } from "@/lib/labs/registry";
import type { AnswerCheck } from "../notebook/answer-box";
import type { SyncSnapshot } from "../shell/attempt-sync";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore, type GuideStore } from "../shell/guide/guide-store";
import { HandInButton, HandInDialog } from "../shell/hand-in";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { ReadingBox } from "../shell/hud/reading-box";
import { GogglesTint } from "../shell/hud/goggles-tint";
import { ControlsDialog, HIGHLIGHT, LabDialog, NUDGE_CSS, Nudge } from "../shell/lab-dialog";
import { LabLoading } from "../shell/lab-loading";
import { LabMenu } from "../shell/lab-menu";
import { picks, type PickItem } from "../shell/pick";
import { measureChannel, channelWav } from "../shell/radio/radio";
import { prepareSalty } from "../shell/salty/load";
import { SaltyPanel } from "../shell/salty/salty-panel";
import { LabSignIn, LeaveDialog, SaveNote } from "../shell/save-note";
import { StartCard, type LabMode } from "../shell/start-card";
import { preloadStage } from "../shell/stage/stage";
import { StepJump } from "../shell/step-jump";
import { useHandActions } from "../shell/use-actions";
import { useAttempt } from "../shell/use-attempt";
import { useFullScreen } from "../shell/use-full-screen";
import { useGraphics, useRadio } from "../shell/use-lab-settings";
import { BEAKER_START_ML, markFor, ringFor, sampleSpot, tareNext } from "./bench-layout";
import { ACTION_TIMES, type DensityActionKind, type DensityHandAction } from "./density-actions";
import { DensityCanvas, ORBIT_LIMITS, type DensityView } from "./density-canvas";
import { DensityNotebook, MAX_CHECKS, NO_CHECK, type NotebookTab } from "./density-notebook";
import { DensityReportDialog } from "./density-report";

// The density lab (docs/labs/density-lab.md) on the shared lab shell
// (docs/labs/unified-lab-ux.md): the same room, camera, Salty, radio, Menu,
// start card, saving and hand-in as titration. The bench is the pure model
// in lib/labs/density/model.ts; this page asks it, plays the hands, shows
// what it says, and keeps the attempt's log.
//
// A student's run is saved (lib/density-attempt-actions.ts): the server
// draws the metal and sends only the bench (the samples' masses and
// volumes, the starting water); it scores the attempt at hand-in and only
// then says what the metal was. A teacher's Preview (and a run the server
// couldn't start) is drawn here and never saved.

type Mode = LabMode;
type RowId = "massG" | "initialML" | "finalML";
type Cell = { sample: number; field: RowId };

const VIEW_NAMES: Record<DensityView, string> = { overview: "the bench", balance: "the balance, close up", cylinder: "the cylinder, at eye level", computer: "the computer: your readings" };
const VIEW_KEYS: Record<string, DensityView> = { "1": "overview", "2": "balance", "3": "cylinder", "4": "computer" };
const CONTROLS: [string, string][] = [
  ["Click an object", "Do what it's for now (point at it first to see what a click will do)"],
  ["Click a sample in the dish", "Pick it up; then click where it goes (the balance or the cylinder, glowing)"],
  ["Click the balance or the cylinder", "Read it close up, then type the reading in the box beside it and press Enter"],
  ["Tab, then Enter", "Move between the objects, and use the one outlined in blue"],
  ["B", "Back to the bench"],
  ["1 2 3 4", "The bench, the balance, the cylinder at eye level, the computer"],
  ["N", "Open or close the notebook"],
  ["Drag, or arrow keys", "Look around"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Look straight ahead again"],
  ["Enter", "Salty's next line (guided)"],
  ["Esc", "Put back what you picked up, or close the notebook"],
  ["?", "This list"],
];
/** Events saved at once (a reading, an answer checked); others within 10 seconds. */
const SAVE_AT_ONCE = new Set(["reading_taken", "reading_rejected", "answer_checked", "emptied"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sampleName = (n: number) => `sample ${n + 1}`;
const cellName = (c: Cell) => `Sample ${c.sample + 1}: ${c.field === "massG" ? "mass" : c.field === "initialML" ? "initial volume" : "final volume"}`;
/** Each guided step's name, for the test panel's jump. */
const STEP_NAMES = [...STEP_TASKS, "Calculations and questions"];

/** Which of the notebook's parts are filled in (right or not). */
const notebookDone = (answers: Record<string, AnswerValue>) => ({
  calcsDone: CALCULATIONS.every((c) => typeof answers[c.id] === "string" && (answers[c.id] as string).trim() !== "") && typeof answers[ANSWER_IDS.metal] === "number",
  questionsDone: QUESTIONS.every((q) => typeof answers[q.id] === "number"),
});
/** The reply Salty is giving now, if any. */
const replyUp = (salty: GuideStore<DensitySnapshot>) => {
  const line = salty.getState().guide.interjecting;
  return line ? [line] : [];
};

/** Where Salty points for each step (and where he keeps his eye). */
function targetOf(stepId: string | undefined): string {
  if (!stepId) return "student";
  if (stepId === "goggles") return "goggles";
  if (stepId.startsWith("tare") || stepId.startsWith("mass")) return "balance";
  if (stepId.startsWith("fill")) return "beaker";
  return "cylinder";
}

/**
 * In a close-up, whether guided step `stepId` is done somewhere else, so the
 * way back to the bench is next: the balance's steps are done at the
 * balance once what they need is on it, the cylinder's readings at the
 * cylinder.
 */
function elsewhere(view: DensityView, stepId: string | undefined, bench: Bench): boolean {
  if (view === "overview" || !stepId) return false;
  const kind = stepId.replace(/-\d+$/, "");
  if (view === "balance") return !((kind === "tare" && bench.boat) || (kind === "mass" && bench.samples.some((s) => s.at === "balance")));
  if (view === "cylinder") return !kind.startsWith("read");
  return true;
}

/** A typed reading as a number (a comma works as the decimal point), or null. */
const parseTyped = (text: string) => {
  const v = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(v) && v >= 0 ? v : null;
};

/**
 * The bench, outside React: actions read it at once (a refusal is known
 * before the page redraws). A quiet change (the clock moving on, with
 * nothing to see) doesn't redraw the page.
 */
function benchStore(initial: Bench) {
  let bench = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => bench,
    set(next: Bench, quiet = false) {
      bench = next;
      if (!quiet) listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

/** A bench drawn here (Preview, the test tools, or a server that can't be reached): its setup and its metal. */
function localDraw(seedParam: number): { setup: BenchSetup; metal: MetalId; seed: number } {
  const seed = Number.isInteger(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 2 ** 31);
  const r = randomize(seed);
  return { setup: { samples: r.samples, startWaterML: r.startWaterML }, metal: r.metal, seed };
}

export default function DensityLab({ access }: { access: LabAccess }) {
  const params = useSearchParams();
  const router = useRouter();
  const dev = access.devTools && params.get("dev") === "1";
  const forcedParam = dev ? params.get("quality") : null;
  const forced = forcedParam === "high" || forcedParam === "medium" || forcedParam === "low" ? forcedParam : null;
  const furStyle = params.get("fur") === "strands" ? "strands" : "plush";
  const modeParam = params.get("mode");
  const onlyMode: Mode | null = modeParam === "guided" ? "guided" : modeParam === "free" ? "free_play" : null;
  const assignmentParam = params.get("assignment");
  const assignmentId = onlyMode === "guided" && assignmentParam && UUID.test(assignmentParam) ? assignmentParam : null;
  const startNew = useRef(params.get("new") === "1");
  // ?seed= is a test tool, for runs drawn here only (never a saved attempt).
  const seedParam = access.devTools && !access.saves ? Number(params.get("seed")) : NaN;

  // Full screen, loading, Start and leaving (shell/use-full-screen.ts).
  const onExit = useRef(() => {});
  const screen = useFullScreen(onExit);
  const { shell, labRef, immersive, fallback, ready, started, onReady } = screen;
  const { graphics, quality, choose: chooseGraphics, onDecline } = useGraphics(forced, started, screen.enteredAt, true);
  useEffect(() => {
    preloadStage(quality);
    if (onlyMode !== "free_play") prepareSalty(quality, furStyle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<Mode>(onlyMode ?? "guided");
  const guided = mode === "guided";
  // The bench: a draw made here until a saved attempt replaces it (the server's samples).
  const [draw, setDraw] = useState(() => localDraw(seedParam));
  const [store] = useState(() => benchStore(initialBench(draw.setup, onlyMode ?? "guided")));
  const bench = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [events, setEvents] = useState<LabEvent[]>([]);
  const [beakerML, setBeakerML] = useState(BEAKER_START_ML);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [checks, setChecks] = useState<Record<string, AnswerCheck>>({});
  const [view, setView] = useState<DensityView>("overview");
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [tab, setTab] = useState<NotebookTab>("data");
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [choiceFor, setChoiceFor] = useState<number | null>(null);
  const [ended, setEnded] = useState<{ score: Score | null; metal: MetalId } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // The log: numbered from 1 with no gaps (the server checks), each with the time it happened.
  // Once it's handed in, it no longer changes.
  const over = useRef(false);
  useEffect(() => {
    over.current = ended !== null;
  });
  const log = useCallback((evs: ModelEvent[]) => {
    if (!evs.length || over.current) return;
    const at = new Date().toISOString();
    setEvents((e) => {
      const last = e.at(-1)?.seq ?? 0;
      return [...e, ...evs.map((x, i) => ({ seq: last + i + 1, at, type: x.type, detail: x.detail }))];
    });
  }, []);

  // Saving (shell/use-attempt.ts): a student's attempt, as they go; Preview runs unsaved. As density was
  // built, ?dev=1 keeps saving on (its test hooks drive a saved attempt in e2e/36).
  const saver = useAttempt({ me: access.me, saves: access.saves && !access.preview, events, atOnce: SAVE_AT_ONCE });
  const [savedRun, setSavedRun] = useState(false);
  const { syncRef, note: saveNote, status: syncStatus, connecting, scoring, handInError, setHandInError } = saver;
  const hands = useHandActions<DensityActionKind, Pick<DensityHandAction, "sample" | "from">>(ACTION_TIMES);
  const { action, busy } = hands;
  useEffect(() => {
    onExit.current = () => void syncRef.current?.saveOnLeave();
  });

  // ---------------------------------------------------------------- the radio
  const { channel, setChannel, channelName, nextChannel: tuneNext } = useRadio(immersive && started);
  useEffect(() => {
    if (dev) Object.assign(window, { __labRadioMeasure: measureChannel, __labRadioWav: channelWav });
  }, [dev]);

  // ---------------------------------------------------------------- Salty (guided)
  const step = stepOf(bench);
  const stepId = STEPS[step]?.id;
  const allMeasured = step >= STEPS.length;
  const { calcsDone, questionsDone } = notebookDone(answers);
  // The shared guide (shell/guide), following the bench (lib/labs/density/guide.ts).
  const [salty] = useState(() => createGuideStore(DENSITY_GUIDE, { ...store.get(), ...notebookDone({}) }));
  const { guide, said } = useSyncExternalStore(salty.subscribe, salty.getState, salty.getState);
  // Before the page is drawn, so the bench and Salty never show different steps.
  useLayoutEffect(() => salty.observe({ ...bench, calcsDone, questionsDone }), [salty, bench, calcsDone, questionsDone]);
  const briefing = openingSaid(DENSITY_GUIDE, guide);
  const inBriefing = guided && briefing < BRIEFING.length;
  // A reply (something refused) comes first, even during the briefing.
  const replying = guide.interjecting !== null;
  const now = currentTask(DENSITY_GUIDE, guide);
  const task = now ? resolve(now.label, { ...bench, calcsDone, questionsDone }) : null;
  /** Said at once, in place of any reply still up. */
  const say = useCallback((line: Line) => salty.say([asLine(line)], replyUp(salty)), [salty]);
  const voice = useRef(0);
  const portraitSlot = useRef<HTMLButtonElement>(null);
  const [saltyVisible, setSaltyVisible] = useState(true);
  const pickFocused = useSyncExternalStore(picks.subscribe, () => picks.getState().focused !== null, () => false);
  const heldNow = useSyncExternalStore(picks.subscribe, () => picks.getState().held, () => null);
  const target = replying || inBriefing ? "student" : targetOf(stepId);

  // ---------------------------------------------------------------- acting on the bench
  /** A refusal: Salty says why (guided), or a short note does (free play); refusals that count are logged. */
  const refuse = useCallback(
    (no: Refusal) => {
      log(no.events);
      const text = REPLIES[no.refused];
      if (guided) say({ text, mood: "worried" });
      else showToast(text);
    },
    // showToast only sets state.
    [guided, log, say],
  );
  /** Does it now (no hand): the model's answer, logged; the reason it was refused, said. */
  const act = useCallback(
    (a: Action): string | null => {
      const res = densityModel.apply(store.get(), a);
      if (isRefused(res)) {
        refuse(res);
        return res.refused;
      }
      store.set(res.state);
      log(res.events);
      const note = guided ? say : (l: Line) => showToast(l.text);
      // Guided, Salty's script says this one (lib/labs/density/guide.ts).
      if (!guided && res.events.some((e) => e.type === "dropped_sample")) note(DROPPED_LINE);
      if (res.events.some((e) => e.type === "unreadable_level")) note(FILL_LEVEL_LINE);
      if (a.type === "pour" && !a.wash) setBeakerML((m) => Math.max(0, m - a.mL));
      if (a.type === "empty") setBeakerML((m) => (m < 60 ? BEAKER_START_ML : m)); // a refilled beaker when it runs low
      return null;
    },
    // showToast only sets state.
    [guided, log, refuse, say, store],
  );
  /** A view: the cylinder's is at eye level (the model knows, for the reading). */
  const goToView = useCallback(
    (v: DensityView) => {
      setView(v);
      const eye = v === "cylinder";
      if (store.get().eyeLevel !== eye) act({ type: "view", eyeLevel: eye });
      labRef.current?.focus({ preventScroll: true });
    },
    [act, labRef, store],
  );

  /** A hand action: refused at once if the model says no; otherwise the hand does it, and the change happens when the hand does. */
  const withHand = (kind: DensityActionKind, a: Action, sample?: number) => {
    if (busy.current) return hands.later(() => handlers.current.withHand(kind, a, sample));
    const no = check(store.get(), a);
    if (no) return refuse(no);
    if (view !== "overview") goToView("overview");
    hands.run(kind, () => void act(a), { sample, from: sample === undefined ? undefined : sampleSpot(store.get(), sample) });
  };
  const handlers = useRef({ withHand });
  useEffect(() => {
    handlers.current = { withHand };
  });

  // The balance settles over time: tick the model while it does, and slowly otherwise ("since the pan changed").
  // The clock only shows on the balance, so a tick redraws the page only when its display changes.
  const balanceNow = balanceShows(bench);
  const settling = !balanceNow.steady;
  const tick = useCallback(
    (dt: number) => {
      const now = store.get();
      const next = densityModel.tick(now, null, dt).state;
      const [was, is] = [balanceShows(now), balanceShows(next)];
      store.set(next, was.showing === is.showing && was.steady === is.steady);
    },
    [store],
  );
  useEffect(() => {
    if (!settling) return;
    const id = window.setInterval(() => tick(0.1), 100);
    return () => window.clearInterval(id);
  }, [settling, tick]);
  useEffect(() => {
    const id = window.setInterval(() => tick(1), 1000);
    return () => window.clearInterval(id);
  }, [tick]);

  /** Into the cylinder: slid (tilted) or dropped, the graded choice. From the balance, it's lifted off in its boat first. */
  const intoCylinder = (n: number, tilted: boolean) => {
    setChoiceFor(null);
    const b = store.get();
    const slide: Action = { type: "slide", sample: n, tilted };
    if (b.samples[n].at === "balance") {
      const lifted = densityModel.apply(b, { type: "lift" });
      if (isRefused(lifted)) return refuse(lifted);
      const no = check(lifted.state, slide);
      if (no) return refuse(no);
      act({ type: "lift" });
    }
    withHand(tilted ? "slide" : "drop", slide, n);
  };
  /** Clicking toward the cylinder with sample `n`: refused at once if it can't go in; otherwise the choice. */
  const offerCylinder = (n: number) => {
    const b = store.get();
    const probe = b.samples[n].at === "balance" ? densityModel.apply(b, { type: "lift" }) : { state: b, events: [] };
    if (isRefused(probe)) return refuse(probe);
    const no = check(probe.state, { type: "slide", sample: n, tilted: true });
    if (no) return refuse(no);
    setChoiceFor(n);
  };
  const pour = () => {
    // Pouring by hand isn't exact: about the amount, decided when poured.
    const about = levelML(store.get()) < 30 ? 45 : 5;
    withHand("pour", { type: "pour", mL: Math.round(about * (0.95 + Math.random() * 0.1) * 10) / 10 });
  };
  const squeeze = () => withHand("squeeze", { type: "pour", mL: Math.round((0.3 + Math.random() * 0.4) * 10) / 10, wash: true });

  // ---------------------------------------------------------------- what a click does (pick.tsx)
  // One click does the obvious thing; a sample in the dish could go two
  // places, so it's picked up and the places glow (pick-store.ts).
  const level = levelML(bench);
  const inCylinder = bench.samples.findIndex((s) => s.at === "cylinder");
  const onBalance = bench.samples.findIndex((s) => s.at === "balance");
  const cylinderDone = inCylinder >= 0 && (bench.rows[inCylinder].finalML !== null || bench.splashed !== null);
  const cylinderItem: PickItem =
    cylinderDone || (inCylinder >= 0 && !guided && bench.rows[inCylinder].finalML !== null)
      ? { label: "Pour the cylinder out into the sink", activate: () => withHand("empty", { type: "empty" }) }
      : { label: bench.waterML > 0 ? "Read the level at eye level" : "Look at the cylinder (it's empty)", activate: () => goToView("cylinder") };
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    const computer: Record<string, PickItem> = view === "computer" ? {} : { computer: { label: "Go to the computer: your readings", activate: () => goToView("computer") } };
    const radio = { label: `Change the radio station (now ${channel === "off" ? "off" : channelName})`, activate: () => showToast(tuneNext()) };
    if (ended) {
      // Handed in: the lab is only to look at.
      if (view !== "balance") items.balance = { label: "Look at the balance", activate: () => goToView("balance") };
      if (view !== "cylinder") items.cylinder = { label: "Look at the cylinder", activate: () => goToView("cylinder") };
      picks.setItems({ ...items, ...computer, radio });
      return;
    }
    if (!bench.goggles) items.goggles = { label: "Put on the safety goggles", activate: () => withHand("goggles", { type: "goggles" }) };
    bench.samples.forEach((s, i) => {
      const id = `sample-${i + 1}`;
      if (s.wet) items[id] = { label: `Dry ${sampleName(i)} on the paper towel`, activate: () => withHand("dry", { type: "dry", sample: i }, i) };
      else if (s.at === "dish" || s.at === "towel") {
        const toBalance = { label: `Put ${sampleName(i)} on the balance`, activate: () => withHand("to_balance", { type: "to_balance", sample: i }, i) };
        const toCylinder = { label: `Put ${sampleName(i)} in the cylinder`, activate: () => offerCylinder(i) };
        // Guided: only the right place glows (weigh first, then the cylinder). Free play: either.
        const weighed = bench.rows[i].massG !== null;
        const places: Record<string, PickItem> = !guided ? { balance: toBalance, cylinder: toCylinder } : weighed ? { cylinder: toCylinder } : { balance: toBalance };
        items[id] = { label: `Pick up ${sampleName(i)}`, activate: () => picks.pickUp(id, sampleName(i), places) };
      }
      else if (s.at === "balance" || s.at === "carried") items[id] = { label: `Put ${sampleName(i)} in the cylinder`, activate: () => offerCylinder(i) };
      else if (s.at === "cylinder") items[id] = cylinderItem;
    });
    // The balance: anywhere on it. From the bench, it goes close up; close up with a sample on it, the cursor goes in the reading box.
    const focusReading = () => readingBox.current?.querySelector("input")?.focus();
    if (view !== "balance") items.balance = { label: onBalance >= 0 ? "Read the balance" : "Look at the balance", activate: () => goToView("balance") };
    else if (onBalance >= 0 && bench.rows[onBalance].massG === null) items.balance = { label: "Type the reading in the box", activate: focusReading };
    // The boat and the sample sit on the pan, over most of it: from the bench, with the sample still to weigh, they count as
    // the balance (close up, the sample can go on to the cylinder).
    const toWeigh = onBalance >= 0 && bench.rows[onBalance].massG === null && view !== "balance";
    if (toWeigh) items[`sample-${onBalance + 1}`] = items.balance;
    if (!bench.boat) items.boat = { label: "Put the weigh boat on the balance", activate: () => act({ type: "boat", on: true }) };
    else if (onBalance < 0) items.boat = { label: "Take the weigh boat off", activate: () => act({ type: "boat", on: false }) };
    else items.boat = items[`sample-${onBalance + 1}`];
    // The towel is what's marked when a sample on it is wet: clicking it dries the sample, too.
    const onTowel = bench.samples.findIndex((s) => s.at === "towel" && s.wet);
    if (onTowel >= 0) items.towel = items[`sample-${onTowel + 1}`];
    items.tare = { label: "Press Tare", activate: () => act({ type: "tare" }) };
    items.cylinder = cylinderItem;
    items.beaker = { label: `Pour about ${level < 30 ? 45 : 5} mL of water into the cylinder`, activate: pour };
    items["wash-bottle"] = { label: "Squeeze in a little water (about 0.5 mL)", activate: squeeze };
    Object.assign(items, computer, { radio });
    if (guided) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  // Leaving, a jump or the end: put down whatever's carried.
  useEffect(() => () => picks.putDown(), []);

  // ---------------------------------------------------------------- the reading box
  // Beside the balance's display (the sample on the pan) or the cylinder's
  // meniscus (the sample in it, or the next one's starting level), with the
  // cell already chosen.
  const readingBox = useRef<HTMLFormElement>(null);
  const readingCell: Cell | null = useMemo(() => {
    if (ended || action) return null;
    if (view === "balance" && onBalance >= 0) return { sample: onBalance, field: "massG" };
    if (view === "cylinder" && bench.waterML > 0) {
      if (inCylinder >= 0) return { sample: inCylinder, field: "finalML" };
      const next = bench.rows.findIndex((r) => r.initialML === null || r.finalML === null);
      return next >= 0 ? { sample: next, field: "initialML" } : null;
    }
    return null;
  }, [ended, action, view, onBalance, inCylinder, bench.waterML, bench.rows]);
  const onRecord = (value: number) => {
    if (!readingCell) return false;
    const n = readingCell.sample;
    // Salty's last reply goes first, so a note about this reading (or why it's refused) shows.
    if (guided) salty.say([], replyUp(salty));
    const refused =
      readingCell.field === "massG" ? act({ type: "record_mass", sample: n, typedG: value }) : act({ type: "record_volume", sample: n, field: readingCell.field as VolumeField, typedML: value });
    if (refused) return false;
    goToView("overview");
    // The last reading: on to the calculations, as titration's results sheet opens.
    if (guided && stepOf(store.get()) >= STEPS.length) {
      setTab(calcsDone ? "questions" : "calculations");
      setNotebookOpen(true);
    }
    return true;
  };

  // ---------------------------------------------------------------- the notebook
  const filled = bench.rows.reduce((n, r) => n + (r.massG !== null ? 1 : 0) + (r.initialML !== null ? 1 : 0) + (r.finalML !== null ? 1 : 0), 0);
  const checkable = CALCULATIONS.some((c) => {
    const text = typeof answers[c.id] === "string" ? (answers[c.id] as string) : "";
    const was = checks[c.id] ?? NO_CHECK;
    return !was.locked && text.trim() !== "" && text !== was.lastText;
  });
  /** Opens the notebook: at what's still to fill in, once everything is measured. */
  const openNotebook = () => {
    if (guided && allMeasured && !(calcsDone && questionsDone)) setTab(calcsDone ? "questions" : "calculations");
    setNotebookOpen(true);
  };
  const closeNotebook = () => {
    setNotebookOpen(false);
    labRef.current?.focus({ preventScroll: true });
  };
  const checkAll = () => {
    const next = { ...checks };
    const evs: ModelEvent[] = [];
    for (const c of CALCULATIONS) {
      const text = typeof answers[c.id] === "string" ? (answers[c.id] as string) : "";
      const was = next[c.id] ?? NO_CHECK;
      if (was.locked || text.trim() === "" || text === was.lastText) continue;
      const found = checkAnswer(c.id, bench.rows, answers, labVersion.current);
      const tries = was.tries + 1;
      next[c.id] = { tries, right: found.right, locked: found.right || tries >= MAX_CHECKS, off: found.off, lastText: text };
      evs.push({ type: "answer_checked", detail: { id: c.id, right: found.right } });
    }
    setChecks(next);
    log(evs);
  };

  // ---------------------------------------------------------------- saving and resuming
  const syncNow = useRef<SyncSnapshot | null>(null);
  const attemptId = useRef<string | null>(null);
  // A resumed attempt is checked by the rubric it will be scored with.
  const labVersion = useRef<string>(LAB_VERSION);
  useEffect(() => {
    syncNow.current = { events, trials: bench.rows, answers, resume: resumeOf(bench, { beakerML, briefing, checks }) };
  });
  // A step done saves at once; anything else within 10 seconds (the events save themselves: use-attempt.ts).
  useEffect(() => {
    if (syncRef.current && started) void syncRef.current.saveNow();
  }, [syncRef, step, started]);
  useEffect(() => {
    syncRef.current?.changed();
  }, [syncRef, answers, checks, beakerML, briefing, bench.goggles, bench.boat, bench.tareG, bench.samples, bench.waterML]);

  /** A run drawn here: a fresh bench, the log cleared. */
  const startLocal = (chosen: Mode) => {
    const d = localDraw(seedParam);
    setDraw(d);
    setMode(chosen);
    store.set(initialBench(d.setup, chosen));
    setEvents([]);
    setAnswers({});
    setChecks({});
    setBeakerML(BEAKER_START_ML);
    salty.resume({ ...store.get(), ...notebookDone({}) }, 0);
    setEnded(null);
    setReportOpen(false);
    setResumed(false);
    setSavedRun(false);
    labVersion.current = LAB_VERSION;
  };
  /** A saved attempt from the server: the bench, the table, the answers and the log as they were left. */
  const applySaved = (saved: SavedDensityAttempt) => {
    if (!saved.sim) return startLocal(saved.mode);
    setMode(saved.mode);
    store.set(benchFrom(saved.sim, saved.mode, saved.resume, saved.rows));
    setEvents(saved.events);
    setAnswers(saved.answers);
    setChecks(saved.resume?.checks ?? {});
    setBeakerML(saved.resume?.beakerML ?? BEAKER_START_ML);
    salty.resume({ ...store.get(), ...notebookDone(saved.answers) }, saved.resume?.briefing ?? 0);
    // Past the opening: Salty says hello again, then carries on from the step.
    if (saved.events.length > 0 && (saved.resume?.briefing ?? 0) >= BRIEFING.length) salty.say([asLine(WELCOME_BACK)]);
    setEnded(null);
    setReportOpen(false);
    setHandInError(null);
    setResumed(saved.events.length > 0);
    attemptId.current = saved.attemptId;
    labVersion.current = saved.labVersion;
    setSavedRun(true);
    saver.connect(saved, () => syncNow.current!);
  };
  const begin = (chosen: Mode, fresh: boolean) =>
    saver.begin((me) => startDensityAttempt(chosen, fresh, chosen === "guided" ? assignmentId : null, me), applySaved, () => startLocal(chosen));
  const enterLab = async (chosen: Mode) => {
    const fresh = chosen !== mode || events.length === 0 || ended !== null;
    // Full screen first: the browser allows it only straight after the click.
    await screen.enter();
    if (saver.saving && (fresh || !syncRef.current)) {
      const abandon = startNew.current;
      startNew.current = false;
      await begin(chosen, abandon);
    } else if (fresh) startLocal(chosen);
  };
  const leaveLab = () => {
    void syncRef.current?.saveOnLeave();
    picks.putDown();
    if (onlyMode) router.push(labPageHref("density", assignmentId));
    setConfirmLeave(false);
    screen.exit();
  };

  // ---------------------------------------------------------------- the end
  const complete = allMeasured && calcsDone && questionsDone;
  const handIn = async () => {
    if (ended || scoring) return;
    if (!syncRef.current) {
      // Drawn here (Preview): scored here, with the same module.
      setEnded({ score: guided ? scoreAttempt({ events, rows: bench.rows, answers }, { metal: draw.metal }) : null, metal: draw.metal });
      setReportOpen(true);
      setConfirmHandIn(false);
      setNotebookOpen(false);
      return;
    }
    const r = await saver.handIn(
      (sync): DensityHandIn => ({ attemptId: attemptId.current!, revision: sync.revision, tabId: sync.tabId, events: events.filter((e) => e.seq > sync.lastSeq), trials: bench.rows, answers }),
      (input) => handInDensityAttempt(input as DensityHandIn),
      getDensityAttempt,
    );
    if (!r) return;
    if (!("attempt" in r) || r.attempt.status !== "handed_in" || !r.attempt.unknown) {
      setHandInError("That didn't go through. Check your connection and try again.");
      return;
    }
    setConfirmHandIn(false);
    setNotebookOpen(false);
    setEnded({ score: r.score, metal: r.attempt.unknown.metal });
    setReportOpen(true);
  };

  // ---------------------------------------------------------------- jump to a step (test panel)
  const jumpToStep = (index: number) => {
    hands.stop();
    picks.putDown();
    setChoiceFor(null);
    const b = benchAtStep(draw.setup, index);
    store.set({ ...b, mode });
    salty.resume({ ...store.get(), ...notebookDone(answers) }, BRIEFING.length);
    setView("overview");
    log([{ type: "test_jump", detail: { step: STEPS[index]?.id ?? "end" } }]);
    showToast(`Jumped to step ${index + 1}: ${STEP_NAMES[index]}`);
  };

  // ---------------------------------------------------------------- test hooks (?dev=1)
  useEffect(() => {
    if (!dev) return;
    Object.assign(window, {
      __labAct: act,
      __labView: goToView,
      __labPicks: picks,
      __labState: () => {
        const b = store.get();
        return { bench: b, answers, events, step: STEPS[stepOf(b)]?.id ?? "done", seed: draw.seed, level: levelML(b), balance: balanceShows(b), view, action: action?.kind ?? null, inHand: action?.sample ?? null, choice: choiceFor };
      },
    });
  }, [dev, act, goToView, answers, events, draw.seed, store, view, action, choiceFor]);

  // ---------------------------------------------------------------- keys
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("input, select, textarea")) return;
    if (t.closest("button") && (e.key === " " || e.key === "Enter" || e.key === "Tab")) return;
    if ((helpOpen || confirmLeave || confirmHandIn || reportOpen) && e.key !== "?") return;
    if (e.key === "Escape") {
      if (choiceFor !== null) setChoiceFor(null);
      else if (picks.getState().held) picks.putDown();
      else if (notebookOpen) setNotebookOpen(false);
      return;
    }
    if (t.closest("[data-lab-panel]")) return;
    if (e.key === "Tab") {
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
      setHelpOpen((o) => !o);
      return;
    }
    if (e.key === "b" || e.key === "B") return void (view !== "overview" && goToView("overview"));
    if (e.key === "n" || e.key === "N") return ended ? undefined : notebookOpen ? setNotebookOpen(false) : openNotebook();
    if (VIEW_KEYS[e.key]) {
      // Not typed too: the view's reading box can take the focus while the key is still down.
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

  // ---------------------------------------------------------------- the tracker and the bottom
  const stepSample = Number((stepId ?? "").split("-").at(-1)) - 1;
  const dots: TrialDot[] = [0, 1, 2].map((n) => ({
    label: `Sample ${n + 1}`,
    state: bench.rows[n].finalML !== null && bench.rows[n].massG !== null ? "done" : stepSample === n ? "current" : "todo",
  }));
  const stage = !allMeasured ? (stepId === "goggles" ? "Safety" : `Sample ${stepSample + 1}`) : "Calculations";
  // Marked from the bench only: close up, the reading box (or the Tare key) is what's next.
  const marking = guided && started && !ended && !inBriefing && !action && !heldNow;
  const markingBench = marking && view === "overview";
  const markAt = useMemo(() => (markingBench ? markFor(stepId ?? null, bench) : null), [markingBench, stepId, bench]);
  const ring = useMemo(() => (markingBench ? ringFor(stepId ?? null, bench) : null), [markingBench, stepId, bench]);
  const tareMarked = marking && tareNext(stepId ?? null, bench);
  const backNext = marking && elsewhere(view, stepId, bench);
  // Everything measured: the notebook is next, until it's filled in (even with Salty's opening left unread).
  const notebookNext = guided && started && !ended && !action && !heldNow && allMeasured && !(calcsDone && questionsDone);
  // Pouring out is offered once the sample in the cylinder has its reading (or splashed).
  const emptyLive = !ended && !(guided && allMeasured) && !action && view === "overview" && cylinderDone && check(bench, { type: "empty" }) === null;
  const controls = (heldNow || emptyLive) && (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/92 px-4 py-3 shadow-lg ring-1 ring-slate-200" data-testid="live-controls">
      {heldNow && (
        <button type="button" onClick={() => picks.putDown()} className={secondaryButtonClass} data-testid="put-back">
          Put it back <span className="text-xs opacity-70">Esc</span>
        </button>
      )}
      {emptyLive && !heldNow && (
        <button type="button" onClick={() => withHand("empty", { type: "empty" })} className={secondaryButtonClass} data-testid="pour-out">
          Pour the cylinder out
        </button>
      )}
    </div>
  );
  const description =
    `3D density lab. The balance reads ${balanceShows(bench).showing.toFixed(2)} g. The cylinder holds ${level.toFixed(1)} mL. ` +
    `${bench.samples.map((s, i) => `Sample ${i + 1} is ${s.at === "dish" ? "in the dish" : s.at === "balance" ? "on the balance" : s.at === "carried" ? "in the weigh boat beside the cylinder" : s.at === "cylinder" ? "in the cylinder" : "on the towel"}${s.wet ? ", wet" : ""}.`).join(" ")} ` +
    `Looking at ${VIEW_NAMES[view]}.`;
  const choiceBox = useRef<HTMLDivElement>(null);

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title="Density of an unknown metal" briefing={DENSITY_BRIEFING} onlyMode={onlyMode} freeHint="Measure anything, in any order" backHref={labPageHref("density", assignmentId)} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden"
          role="application"
          aria-label={`${description} Tab moves between the things you can use, Enter uses one; B goes back to the bench; N opens the notebook; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) labRef.current?.focus({ preventScroll: true });
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="density-lab">
            <DensityCanvas
              bench={bench}
              beakerML={beakerML}
              view={view}
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              action={action}
              readingAnchor={readingCell ? { el: readingBox, at: readingCell.field === "massG" ? "balance" : "cylinder" } : null}
              choiceAnchor={choiceFor !== null ? choiceBox : null}
              radio={{ channel: channelName, on: channel !== "off" }}
              markAt={markAt}
              ring={ring}
              tareNext={tareMarked}
              salty={
                guided
                  ? {
                      furStyle,
                      mood: said?.line.mood ?? "happy",
                      gesture: inBriefing && briefing === 0 ? "wave" : target !== "student" && !replying ? "point" : "rest",
                      at: target,
                      speaking: inBriefing || replying,
                      lineKey: said?.seq ?? 0,
                      watch: action ? "cylinder" : target === "student" ? null : target,
                      voice,
                      slot: portraitSlot,
                      onVisible: setSaltyVisible,
                      keepClear: task ? target : null,
                    }
                  : null
              }
            />
          </div>
          <style>{NUDGE_CSS}</style>
          {bench.goggles && <GogglesTint />}
          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 z-30 -translate-x-1/2" role="status">
              <p key={toast.id} className="rounded-full bg-slate-900/80 px-4 py-1.5 text-sm text-white shadow-lg" data-testid="lab-toast">
                {toast.text}
              </p>
            </div>
          )}
          {view !== "overview" && <BackToBench onClick={() => goToView("overview")} next={backNext} />}
          <div className="absolute top-3 right-3 z-40 flex gap-2">
            {started && <SaveNote note={saveNote} status={syncStatus} onSignIn={saver.signIn.ask} />}
            {dev && (
              <button type="button" onClick={() => setPanelOpen((o) => !o)} className={secondaryButtonClass} data-testid="toggle-panel">
                {panelOpen ? "Hide test panel" : "Test panel"}
              </button>
            )}
            {ended && !reportOpen && (
              <button type="button" onClick={() => setReportOpen(true)} className={primaryButtonClass} data-testid="open-report">
                {guided ? "Your report" : "Your results"}
              </button>
            )}
            <LabMenu
              graphics={graphics}
              quality={quality}
              onGraphics={chooseGraphics}
              channel={channel}
              onChannel={setChannel}
              items={(close) =>
                !guided && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      if (ended) setReportOpen(true);
                      else setConfirmHandIn(true);
                    }}
                    className={`${secondaryButtonClass} w-full`}
                    data-testid="finish-free-play"
                  >
                    {ended ? "Your results" : "Finish free play"}
                  </button>
                )
              }
              onControls={() => setHelpOpen(true)}
              onLeave={() => setConfirmLeave(true)}
            />
          </div>
          {/* The notebook: a tab on the right edge; it slides open over the bench. */}
          {started && !ended && !notebookOpen && (
            <div className="absolute top-1/2 right-0 z-30 -translate-y-1/2" data-testid="notebook-tab">
              <button
                type="button"
                onClick={openNotebook}
                className={`rounded-l-xl bg-white/95 px-2 py-4 text-sm font-semibold text-slate-800 shadow-lg [writing-mode:vertical-rl] hover:bg-white ${notebookNext ? HIGHLIGHT : "ring-1 ring-slate-200"}`}
                aria-expanded={false}
                data-testid="notebook-toggle"
              >
                Notebook ({filled}/9) <span className="text-xs opacity-70">N</span>
              </button>
              {notebookNext && (
                // The tag is wider than the tab: lined up with the screen's edge, so none of it is cut off.
                <span className="absolute top-0 right-1 w-20">
                  <Nudge from="above" />
                </span>
              )}
            </div>
          )}
          {notebookOpen && !ended && (
            <DensityNotebook
              tab={tab}
              onTab={setTab}
              rows={bench.rows}
              answers={answers}
              onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))}
              checks={checks}
              onCheck={checkAll}
              checkable={checkable}
              done={{ measured: allMeasured, calculations: calcsDone, questions: questionsDone, handIn: guided }}
              onHandIn={() => setConfirmHandIn(true)}
              onClose={closeNotebook}
            />
          )}
          {dev && panelOpen && (
            <div className={`absolute right-3 left-3 z-30 ${guided && started ? "top-28" : "top-16"}`}>
              <section aria-label="Test panel" data-testid="dev-panel" className="flex flex-wrap items-end gap-x-5 gap-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm">
                <p className="w-full text-xs font-semibold tracking-wide text-amber-800 uppercase">Test panel (temporary)</p>
                <StepJump steps={STEP_NAMES} currentStep={guided ? Math.min(step, STEP_NAMES.length - 1) : null} onJump={jumpToStep} />
                <dl className="flex gap-5 pb-2 font-mono">
                  <div>
                    <dt className="font-sans text-xs text-slate-500">Metal · seed</dt>
                    <dd className="text-base font-semibold text-slate-900" data-testid="dev-metal">
                      {savedRun ? "(the server's, until hand-in)" : `${draw.metal} · ${draw.seed}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-xs text-slate-500">Balance · level</dt>
                    <dd className="text-base font-semibold text-slate-900">
                      {balanceShows(bench).showing.toFixed(2)} g · {level.toFixed(1)} mL
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-xs text-slate-500">FPS · quality</dt>
                    <dd className="text-base font-semibold text-slate-900">
                      <span ref={fpsRef} data-testid="dev-fps">
                        –
                      </span>{" "}
                      · <span data-testid="dev-quality">{quality}</span>
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          )}

          {readingCell && (
            <ReadingBox
              ref={readingBox}
              cell={cellName(readingCell)}
              unit={readingCell.field === "massG" ? "g" : "mL"}
              placeholder={readingCell.field === "massG" ? "0.00" : "0.0"}
              parse={parseTyped}
              format={readingCell.field === "massG" ? `Type the mass the balance shows, to ${BALANCE.resolutionG} g, like 52.31` : `Type the level you read, to ${CYLINDER.resolutionML} mL, like 46.4`}
              hint={readingCell.field === "massG" ? "Wait for the number to settle, type it, then press Enter." : undefined}
              shows={readingCell.field === "massG" ? { label: "The balance shows", text: balanceNow.showing.toFixed(2), steady: balanceNow.steady } : undefined}
              onRecord={onRecord}
            />
          )}
          {choiceFor !== null && (
            <div ref={choiceBox} className="pointer-events-auto absolute z-30 w-64 rounded-xl bg-white/95 p-3 shadow-xl ring-1 ring-slate-200" style={{ left: -9999, top: 0 }} role="group" aria-label={`How does ${sampleName(choiceFor)} go in?`} data-testid="slide-choice">
              <p className="text-sm font-semibold text-slate-900">How does {sampleName(choiceFor)} go in?</p>
              <div className="mt-2 flex gap-2">
                <button type="button" autoFocus className={`${secondaryButtonClass} flex-1`} onClick={() => intoCylinder(choiceFor, true)} data-testid="choice-slide">
                  Slide it in
                </button>
                <button type="button" className={`${secondaryButtonClass} flex-1`} onClick={() => intoCylinder(choiceFor, false)} data-testid="choice-drop">
                  Drop it in
                </button>
              </div>
              <button type="button" className="mt-2 text-xs text-slate-600 underline" onClick={() => setChoiceFor(null)}>
                Not yet (Esc)
              </button>
            </div>
          )}
          {helpOpen && <ControlsDialog controls={CONTROLS} onClose={() => setHelpOpen(false)} />}
          <LabSignIn signIn={saver.signIn} />
          {confirmLeave && <LeaveDialog note={saveNote} status={syncStatus} ended={ended !== null} onOpen={saver.beforeLeaving} onStay={() => setConfirmLeave(false)} onLeave={leaveLab} />}
          {confirmHandIn &&
            (guided ? (
              <HandInDialog busy={scoring} error={handInError} onStay={() => setConfirmHandIn(false)} onHandIn={() => void handIn()} />
            ) : (
              <LabDialog title="Finish free play?" onClose={() => setConfirmHandIn(false)} testId="finish-confirm" closeLabel="Keep going">
                <p className="text-sm text-slate-700">You&apos;ll see your densities, and find out the metal.</p>
                {handInError && (
                  <p className="mt-2 text-sm text-red-700" role="alert">
                    {handInError}
                  </p>
                )}
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={() => void handIn()} disabled={scoring} className={primaryButtonClass} data-testid="finish-yes">
                    {scoring ? "Finishing…" : "Finish"}
                  </button>
                </div>
              </LabDialog>
            ))}
          {!started && <LabLoading ready={ready && !connecting} guided={guided} onStart={screen.start} resumed={resumed} onStartNew={() => void begin(mode, true)} />}
          {started && guided && !inBriefing && !ended && <ObjectiveTracker stage={stage} dots={dots} task={task} />}
          {started && !ended && (
            <BottomDock
              salty={
                guided ? (
                  <SaltyPanel
                    text={said?.text ?? null}
                    lastText={said?.text ?? null}
                    seq={said?.seq ?? 0}
                    task={task}
                    portrait={!saltyVisible}
                    finished={false}
                    onNext={salty.next}
                    onReplay={salty.replay}
                    enterTaken={pickFocused}
                    onKeysBack={() => {
                      picks.focus(null);
                      labRef.current?.focus({ preventScroll: true });
                    }}
                    voice={voice}
                    slot={portraitSlot}
                  />
                ) : (
                  <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600">Click things to use them · drag to look around · press ? for all the controls</p>
                )
              }
              controls={controls}
              handIn={guided && complete && !notebookOpen && <HandInButton onClick={() => setConfirmHandIn(true)} />}
            />
          )}
          {ended && reportOpen && (
            <DensityReportDialog
              score={ended.score}
              metal={ended.metal}
              rows={bench.rows}
              onClose={() => {
                setReportOpen(false);
                labRef.current?.focus({ preventScroll: true });
              }}
              onLeave={() => {
                setReportOpen(false);
                leaveLab();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

