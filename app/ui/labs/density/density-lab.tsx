"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { getDensityAttempt, handInDensityAttempt, startDensityAttempt } from "@/lib/density-attempt-actions";
import type { LabAccess } from "@/lib/labs/access";
import { isRefused, type ModelEvent } from "@/lib/labs/core/model";
import { currentStep } from "@/lib/labs/core/steps";
import { BALANCE, CYLINDER, METALS, type MetalId } from "@/lib/labs/density/constants";
import { balanceShows, densityModel, initialBench, levelML, type Action, type Bench, type VolumeField } from "@/lib/labs/density/model";
import { randomize, type BenchSetup } from "@/lib/labs/density/randomize";
import { benchFrom, resumeOf, type LabEvent, type SavedDensityAttempt } from "@/lib/labs/density/saved";
import { BRIEFING, CALCULATIONS_LINE, DONE_LINE, DROPPED_LINE, QUESTIONS_LINE, REPLIES } from "@/lib/labs/density/script";
import { ANSWER_IDS, CALCULATIONS, QUESTIONS, checkAnswer, ownResults, scoreAttempt, type AnswerValue, type Score } from "@/lib/labs/density/scoring";
import { STEPS } from "@/lib/labs/density/steps";
import { labPageHref } from "@/lib/labs/registry";
import { picks, type PickItem } from "../shell/pick";
import { initialQuality, stepDown, type Quality } from "../shell/stage/quality";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { SaltyPanel } from "../shell/salty/salty-panel";
import { createAttemptSync, type AttemptSync, type SyncSnapshot, type SyncStatus } from "../shell/attempt-sync";
import { DataTable, type DataCell } from "../notebook/data-table";
import { AnswerBox, type AnswerCheck } from "../notebook/answer-box";
import { ChoiceQuestion } from "../notebook/choice-question";
import { BEAKER_START_ML, DensityCanvas, type DensityView } from "./density-scene";
import { DensityReport } from "./density-report";

// The density lab (docs/labs/density-lab.md). The bench is the pure model in
// lib/labs/density/model.ts; this page asks it, shows what it says, and keeps
// the attempt's log.
//
// A student's run is saved (lib/density-attempt-actions.ts): the server
// draws the metal and sends only the bench (the samples' masses and volumes,
// the starting water); it scores the attempt at hand-in and only then says
// what the metal was. A teacher's Preview (and a run the server couldn't
// start) is drawn here and never saved.

type Mode = "guided" | "free_play";
type Tab = "data" | "calculations" | "questions";
type RowId = "massG" | "initialML" | "finalML";

/** What the bench starts from: a saved attempt (the server's samples), or a draw made here (Preview). */
type Boot = {
  setup: BenchSetup;
  /** Only for a run drawn here; a saved attempt learns its metal at hand-in. */
  metal: MetalId | null;
  saved: SavedDensityAttempt | null;
  seed: number | null;
  /** A student's run the server couldn't start: it works, but isn't saved. */
  unsaved: boolean;
};

const VIEW_NAMES: Record<DensityView, string> = { overview: "Overview", balance: "Balance", cylinder: "Cylinder, eye level" };
const VIEW_KEYS: Record<string, DensityView> = { "1": "overview", "2": "balance", "3": "cylinder" };
const MAX_CHECKS = 3;
const NO_CHECK: AnswerCheck = { tries: 0, right: false, locked: false, off: null, lastText: null };
const sampleName = (n: number) => `sample ${n + 1}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAVE_TEXT: Record<SyncStatus, string> = {
  saved: "All changes saved",
  saving: "Saving…",
  retrying: "Not saved yet: trying again…",
  elsewhere: "This lab is open in another tab, so this one isn't saving",
  ended: "This attempt has ended",
};

declare global {
  interface Window {
    __labAct?: (a: Action) => string | null;
    __labState?: () => unknown;
    __labView?: (v: DensityView) => void;
  }
}

function localBoot(seedParam: number, unsaved: boolean): Boot {
  const seed = Number.isInteger(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 2 ** 31);
  const r = randomize(seed);
  return { setup: { samples: r.samples, startWaterML: r.startWaterML }, metal: r.metal, saved: null, seed, unsaved };
}

export default function DensityLab({ access }: { access: LabAccess }) {
  const params = useSearchParams();
  const mode: Mode = params.get("mode") === "free" ? "free_play" : "guided";
  // An assigned lab (?assignment=): its attempt belongs to that assignment, guided only.
  const assignmentParam = params.get("assignment");
  const assignmentId = mode === "guided" && assignmentParam && UUID.test(assignmentParam) ? assignmentParam : null;
  const startNew = params.get("new") === "1";
  // ?seed= is a test tool, for runs drawn here only (never a saved attempt).
  const seedParam = access.devTools && !access.saves ? Number(params.get("seed")) : NaN;
  const [boot, setBoot] = useState<Boot | null>(() => (access.saves ? null : localBoot(seedParam, false)));
  // Asked once (a second ask with ?new=1 would abandon the attempt just started).
  const asked = useRef(false);
  useEffect(() => {
    if (!access.saves || asked.current) return;
    asked.current = true;
    void startDensityAttempt(mode, startNew, assignmentId)
      .catch(() => ({ error: "unavailable" as const }))
      .then((r) => setBoot("error" in r || !r.attempt.sim ? localBoot(NaN, true) : { setup: r.attempt.sim, metal: null, saved: r.attempt, seed: null, unsaved: false }));
  }, [access.saves, mode, startNew, assignmentId]);

  if (!boot) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300" data-testid="lab-connecting" aria-busy="true">
        Getting your lab bench ready…
      </div>
    );
  }
  return <DensityBench access={access} mode={mode} boot={boot} assignmentId={assignmentId} />;
}

function DensityBench({ access, mode, boot, assignmentId }: { access: LabAccess; mode: Mode; boot: Boot; assignmentId: string | null }) {
  const params = useSearchParams();
  const guided = mode === "guided";
  const saved = boot.saved;
  const seed = boot.seed;

  // A saved attempt comes back as it was left: the bench, the data table, the answers and the log.
  const [store] = useState(() => benchStore(saved ? benchFrom(boot.setup, mode, saved.resume, saved.rows) : initialBench(boot.setup, mode)));
  const bench = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [events, setEvents] = useState<LabEvent[]>(() => saved?.events ?? []);
  const [beakerML, setBeakerML] = useState(() => saved?.resume?.beakerML ?? BEAKER_START_ML);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(() => saved?.answers ?? {});
  const [checks, setChecks] = useState<Record<string, AnswerCheck>>(() => saved?.resume?.checks ?? {});
  const [view, setView] = useState<DensityView>("overview");
  const [quality, setQuality] = useState<Quality>(() => initialQuality());
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("data");
  const [cell, setCell] = useState<DataCell<RowId> | null>(null);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [ended, setEnded] = useState<{ score: Score | null; metal: MetalId } | null>(null);
  const resumed = (saved?.events.length ?? 0) > 0;

  // The log: numbered from 1 with no gaps (the server checks), each with the time it happened.
  const log = useCallback((evs: ModelEvent[]) => {
    if (!evs.length) return;
    const at = new Date().toISOString();
    setEvents((e) => {
      const last = e.at(-1)?.seq ?? 0;
      return [...e, ...evs.map((x, i) => ({ seq: last + i + 1, at, type: x.type, detail: x.detail }))];
    });
  }, []);

  // ---------------------------------------------------------------- Salty (guided)

  const step = currentStep(STEPS, bench);
  const allMeasured = step >= STEPS.length;
  const [briefing, setBriefing] = useState(() => saved?.resume?.briefing ?? 0);
  const [reply, setReply] = useState<{ text: string; seq: number } | null>(null);
  const [seq, setSeq] = useState(0);
  const calcsDone = CALCULATIONS.every((c) => typeof answers[c.id] === "string" && (answers[c.id] as string).trim() !== "") && typeof answers[ANSWER_IDS.metal] === "number";
  const questionsDone = QUESTIONS.every((q) => typeof answers[q.id] === "number");
  const stepLine = !allMeasured ? STEPS[step].line : !calcsDone ? CALCULATIONS_LINE.text : !questionsDone ? QUESTIONS_LINE.text : DONE_LINE.text;
  const inBriefing = guided && briefing < BRIEFING.length;
  // A reply (something refused) comes first, even during the briefing.
  const saltyText = reply?.text ?? (inBriefing ? BRIEFING[briefing].text : stepLine);
  // A new line (a step moved on, a reply) gets a new number, so the bubble types it out.
  const lineKey = reply ? `r${reply.seq}` : inBriefing ? `b${briefing}` : `s${step}:${calcsDone}:${questionsDone}`;
  const [shownKey, setShownKey] = useState(lineKey);
  if (shownKey !== lineKey) {
    setShownKey(lineKey);
    setSeq((n) => n + 1);
  }
  const task = inBriefing ? null : !allMeasured ? STEPS[step].task : !calcsDone ? "Do the calculations in the notebook" : !questionsDone ? "Answer the questions in the notebook" : "Hand in";
  const say = useCallback((text: string) => setReply((r0) => ({ text, seq: (r0?.seq ?? 0) + 1 })), []);
  // A step done clears the reply, so Salty moves on to the next step's line.
  const [stepShown, setStepShown] = useState(step);
  if (stepShown !== step) {
    setStepShown(step);
    if (reply) setReply(null);
  }

  // ---------------------------------------------------------------- acting on the bench

  const act = useCallback(
    (a: Action): string | null => {
      const res = densityModel.apply(store.get(), a);
      if (isRefused(res)) {
        log(res.events);
        const text = REPLIES[res.refused as keyof typeof REPLIES];
        if (guided) say(text);
        else setNote(text);
        return res.refused;
      }
      store.set(res.state);
      log(res.events);
      setNote(null);
      if (res.events.some((e) => e.type === "dropped_sample")) (guided ? say : setNote)(DROPPED_LINE.text);
      if (a.type === "pour" && !a.wash) setBeakerML((m) => Math.max(0, m - a.mL));
      if (a.type === "empty") setBeakerML((m) => (m < 60 ? BEAKER_START_ML : m)); // a refilled beaker when it runs low
      return null;
    },
    [guided, log, say, store],
  );

  // The balance settles over time: tick the model while it does.
  const settling = !balanceShows(bench).steady;
  useEffect(() => {
    if (!settling) return;
    const id = window.setInterval(() => store.set(densityModel.tick(store.get(), null, 0.1).state), 100);
    return () => window.clearInterval(id);
  }, [settling, store]);
  // Keep the model's clock moving between changes too (slowly), so "since the pan changed" is right.
  useEffect(() => {
    const id = window.setInterval(() => store.set(densityModel.tick(store.get(), null, 1).state), 1000);
    return () => window.clearInterval(id);
  }, [store]);

  const changeView = useCallback(
    (v: DensityView) => {
      setView(v);
      act({ type: "view", eyeLevel: v === "cylinder" });
    },
    [act],
  );

  // ---------------------------------------------------------------- what each thing on the bench offers

  const carried = bench.samples.findIndex((s) => s.at === "carried");
  const onBalance = bench.samples.findIndex((s) => s.at === "balance");
  const menus: Record<string, { title: string; actions: { label: string; run: () => void }[] }> = useMemo(() => {
    const m: Record<string, { title: string; actions: { label: string; run: () => void }[] }> = {};
    m.goggles = { title: "Safety goggles", actions: [{ label: "Put them on", run: () => act({ type: "goggles" }) }] };
    const balanceActions = [];
    if (!bench.boat && carried < 0) balanceActions.push({ label: "Put the weigh boat on", run: () => act({ type: "boat", on: true }) });
    if (bench.boat && onBalance < 0) balanceActions.push({ label: "Take the weigh boat off", run: () => act({ type: "boat", on: false }) });
    if (onBalance >= 0) balanceActions.push({ label: `Lift ${sampleName(onBalance)} off (in its boat)`, run: () => act({ type: "lift" }) });
    balanceActions.push({ label: "Press Tare", run: () => act({ type: "tare" }) });
    balanceActions.push({ label: "Look at the balance", run: () => changeView("balance") });
    m.balance = { title: "Balance", actions: balanceActions };
    m.tare = { title: "Tare key", actions: [{ label: "Press Tare", run: () => act({ type: "tare" }) }] };
    m.boat = bench.boat ? m.balance : { title: "Weigh boat", actions: [{ label: "Put it back on the balance", run: () => act({ type: "boat", on: true }) }] };
    bench.samples.forEach((s, i) => {
      const actions = [];
      if (s.at === "dish" || s.at === "towel") actions.push({ label: `Put ${sampleName(i)} on the balance`, run: () => act({ type: "to_balance", sample: i }) });
      if (s.wet) actions.push({ label: `Dry ${sampleName(i)} on the paper towel`, run: () => act({ type: "dry", sample: i }) });
      if (s.at === "carried" || s.at === "dish" || s.at === "towel") {
        actions.push({ label: `Tilt the cylinder and slide ${sampleName(i)} in`, run: () => act({ type: "slide", sample: i, tilted: true }) });
        actions.push({ label: `Drop ${sampleName(i)} straight in`, run: () => act({ type: "slide", sample: i, tilted: false }) });
      }
      if (s.at === "balance") actions.push({ label: `Lift ${sampleName(i)} off (in its boat)`, run: () => act({ type: "lift" }) });
      m[`sample-${i + 1}`] = { title: `Sample ${i + 1}`, actions };
    });
    const cyl = [];
    if (carried >= 0) {
      cyl.push({ label: `Tilt the cylinder and slide ${sampleName(carried)} in`, run: () => act({ type: "slide", sample: carried, tilted: true }) });
      cyl.push({ label: `Drop ${sampleName(carried)} straight in`, run: () => act({ type: "slide", sample: carried, tilted: false }) });
    }
    cyl.push({ label: "Read the level at eye level", run: () => changeView("cylinder") });
    cyl.push({ label: "Pour it out into the sink", run: () => act({ type: "empty" }) });
    m.cylinder = { title: "Graduated cylinder", actions: cyl };
    // Pouring by hand isn't exact: about the amount, decided when poured.
    const pour = (about: number) => () => act({ type: "pour", mL: Math.round((about * (0.95 + Math.random() * 0.1)) * 10) / 10 });
    m.beaker = {
      title: "Beaker of water",
      actions: [
        { label: "Pour about 10 mL into the cylinder", run: pour(10) },
        { label: "Pour about 40 mL into the cylinder", run: pour(40) },
      ],
    };
    m["wash-bottle"] = { title: "Wash bottle", actions: [{ label: "Squeeze in a little (about 0.5 mL)", run: () => act({ type: "pour", mL: Math.round((0.3 + Math.random() * 0.4) * 10) / 10, wash: true }) }] };
    m.towel = { title: "Paper towel", actions: bench.samples.flatMap((s, i) => (s.wet ? [{ label: `Dry ${sampleName(i)}`, run: () => act({ type: "dry", sample: i }) }] : [])) };
    return m;
  }, [act, bench, carried, onBalance, changeView]);

  // Every clickable thing opens its menu (Tab and Enter do the same).
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    for (const [id, m] of Object.entries(menus)) {
      if (id === "goggles" && bench.goggles) continue;
      if (!m.actions.length) continue;
      items[id] = { label: m.title, activate: () => setMenu(id) };
    }
    picks.setItems(items);
  }, [menus, bench.goggles]);

  // ---------------------------------------------------------------- keys

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select");
      if (typing || !started || ended) return;
      if (VIEW_KEYS[e.key]) {
        changeView(VIEW_KEYS[e.key]);
        e.preventDefault();
      } else if (e.key === "Escape" && menu) {
        setMenu(null);
      } else if (e.key === "n" || e.key === "N") {
        setNotebookOpen((o) => !o);
      } else if (e.key === "Tab" && !(e.target instanceof HTMLElement && e.target.closest("[data-density-panel]"))) {
        const ids = picks.tabbable();
        if (!ids.length) return;
        const at = ids.indexOf(picks.getState().focused ?? "");
        picks.focus(ids[(at + (e.shiftKey ? ids.length - 1 : 1)) % ids.length]);
        e.preventDefault();
      } else if (e.key === "Enter" && picks.getState().focused && !(e.target instanceof HTMLElement && e.target.closest("button, a"))) {
        picks.activate(picks.getState().focused!);
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [started, ended, menu, changeView]);

  // ---------------------------------------------------------------- the notebook

  const own = ownResults(bench.rows);
  const filled = bench.rows.reduce((n, r0) => n + (r0.massG !== null ? 1 : 0) + (r0.initialML !== null ? 1 : 0) + (r0.finalML !== null ? 1 : 0), 0);
  const record = () => {
    if (!cell) return;
    const value = Number(typed.trim().replace(",", "."));
    if (typed.trim() === "" || !Number.isFinite(value)) {
      setNote(cell.row === "massG" ? "Type the mass the balance shows, like 52.31." : "Type the level you read, like 46.4.");
      return;
    }
    const n = cell.column;
    const refused =
      cell.row === "massG" ? act({ type: "record_mass", sample: n, typedG: value }) : act({ type: "record_volume", sample: n, field: cell.row as VolumeField, typedML: value });
    if (!refused) {
      setTyped("");
      setCell(null);
    }
  };
  const checkAll = () => {
    const next = { ...checks };
    const evs: ModelEvent[] = [];
    for (const c of CALCULATIONS) {
      const text = typeof answers[c.id] === "string" ? (answers[c.id] as string) : "";
      const was = next[c.id] ?? NO_CHECK;
      if (was.locked || text.trim() === "" || text === was.lastText) continue;
      const found = checkAnswer(c.id, bench.rows, answers);
      const tries = was.tries + 1;
      next[c.id] = { tries, right: found.right, locked: found.right || tries >= MAX_CHECKS, off: found.off, lastText: text };
      evs.push({ type: "answer_checked", detail: { id: c.id, right: found.right } });
    }
    setChecks(next);
    log(evs);
  };
  const setAnswer = (id: string, v: AnswerValue) => setAnswers((a) => ({ ...a, [id]: v }));

  // ---------------------------------------------------------------- the end

  // ---------------------------------------------------------------- saving (a student's attempt)

  const syncRef = useRef<AttemptSync | null>(null);
  const [saveStatus, setSaveStatus] = useState<SyncStatus | null>(saved ? "saved" : null);
  // What a save sends, as of the last render (read when a save starts).
  const latest = useRef<SyncSnapshot | null>(null);
  const resumeNow = resumeOf(bench, { beakerML, briefing, checks });
  useEffect(() => {
    latest.current = { events, trials: bench.rows, answers, resume: resumeNow };
  });
  useEffect(() => {
    if (!saved || saved.status !== "in_progress") return;
    const sync = createAttemptSync({ attemptId: saved.attemptId, revision: saved.revision, lastSeq: saved.lastEventSeq, read: () => latest.current!, onStatus: setSaveStatus });
    syncRef.current = sync;
    const leave = () => void sync.saveOnLeave();
    const hidden = () => document.visibilityState === "hidden" && leave();
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      leave();
      sync.stop();
      if (syncRef.current === sync) syncRef.current = null;
    };
  }, [saved]);
  // Anything that changed is saved within 10 seconds; a step done (a reading recorded) at once.
  const saveKey = JSON.stringify([resumeNow, bench.rows, answers, events.length]);
  const lastSave = useRef<{ key: string; step: number } | null>(null);
  useEffect(() => {
    const was = lastSave.current;
    lastSave.current = { key: saveKey, step };
    if (!was || was.key === saveKey) return;
    if (was.step !== step) void syncRef.current?.saveNow();
    else syncRef.current?.changed();
  }, [saveKey, step]);

  // ---------------------------------------------------------------- the end

  const [handingIn, setHandingIn] = useState(false);
  const [handInError, setHandInError] = useState<string | null>(null);
  const handIn = async () => {
    if (handingIn) return;
    const sync = syncRef.current;
    if (!saved || !sync) {
      // Drawn here (Preview): scored here, with the same module.
      setEnded({ score: guided ? scoreAttempt({ events, rows: bench.rows, answers }, { metal: boot.metal! }) : null, metal: boot.metal! });
      setMenu(null);
      setNotebookOpen(false);
      return;
    }
    setHandingIn(true);
    setHandInError(null);
    await sync.settle();
    const failed = { error: "unavailable" as const };
    let res = await handInDensityAttempt({
      attemptId: saved.attemptId,
      revision: sync.revision,
      tabId: sync.tabId,
      events: events.filter((e) => e.seq > sync.lastSeq),
      rows: bench.rows,
      answers,
    }).catch(() => failed);
    // Already handed in (the reply to an earlier try was lost): fetch it.
    if ("error" in res && res.error === "ended") res = await getDensityAttempt(saved.attemptId).catch(() => failed);
    setHandingIn(false);
    if ("error" in res || res.attempt.status !== "handed_in" || !res.attempt.unknown) {
      setHandInError(
        "error" in res && res.error === "elsewhere"
          ? "This lab is open in another tab or window, so it can't be handed in here. Close the other one and try again."
          : "That didn't go through. Check your connection and try again.",
      );
      return;
    }
    sync.stop();
    syncRef.current = null;
    setSaveStatus("ended");
    setEnded({ score: res.score, metal: res.attempt.unknown.metal });
    setMenu(null);
    setNotebookOpen(false);
  };

  // ---------------------------------------------------------------- test hooks (?dev=1)

  useEffect(() => {
    if (!access.devTools || params.get("dev") !== "1") return;
    window.__labAct = act;
    window.__labView = changeView;
    window.__labState = () => {
      const b = store.get();
      return { bench: b, answers, events, step: STEPS[currentStep(STEPS, b)]?.id ?? "done", seed, level: levelML(b), balance: balanceShows(b) };
    };
    return () => {
      delete window.__labAct;
      delete window.__labView;
      delete window.__labState;
    };
  }, [access.devTools, params, act, changeView, answers, events, seed, store]);


  // ---------------------------------------------------------------- tracker

  const stepId = STEPS[step]?.id ?? "";
  const stepSample = Number(stepId.split("-").at(-1)) - 1;
  const dots: TrialDot[] = [0, 1, 2].map((n) => ({
    label: `Sample ${n + 1}`,
    state: bench.rows[n].finalML !== null && bench.rows[n].massG !== null ? "done" : stepSample === n ? "current" : "todo",
  }));
  const stage = !allMeasured ? (stepId === "goggles" ? "Safety" : `Sample ${stepSample + 1}`) : "Calculations";

  const voice = useRef(0);
  const slot = useRef<HTMLButtonElement>(null);
  const menuNow = menu ? menus[menu] : null;
  const panelLevel = levelML(bench);

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-900" data-testid="density-lab">
      <DensityCanvas bench={bench} beakerML={beakerML} view={view} quality={quality} onDecline={() => setQuality((q) => stepDown(q))} onReady={() => setReady(true)} />

      {/* Saved state, always shown. */}
      {saved && saveStatus ? (
        <p
          className={`absolute top-3 right-3 z-40 rounded-lg px-3 py-1.5 text-sm font-medium shadow ${saveStatus === "saved" || saveStatus === "saving" ? "bg-white/90 text-slate-700" : "bg-amber-100 text-amber-900"}`}
          role="status"
          data-testid="save-status"
        >
          {SAVE_TEXT[saveStatus]}
        </p>
      ) : (
        <p className="absolute top-3 right-3 z-40 rounded-lg bg-amber-100 px-3 py-1.5 text-sm font-medium text-amber-900 shadow" data-testid="save-note">
          {access.preview ? "Preview: nothing is saved." : boot.unsaved ? "This run isn't being saved: the lab couldn't reach the server. Reload the page to try again." : "Nothing is saved."}
        </p>
      )}

      {!started && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm" data-testid="lab-loading">
          <div className="w-[26rem] max-w-[calc(100vw-2rem)] rounded-2xl bg-white p-6 text-center shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="density-start-title">
            <h2 id="density-start-title" className="text-lg font-semibold text-slate-900">
              {!ready ? "Setting up the lab bench…" : resumed ? "Welcome back" : "The bench is ready"}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {resumed ? "Your bench, notebook and answers are as you left them. " : ""}
              {guided ? "Salty will guide you, one step at a time." : "Free play: try anything. Nothing is scored."} Keys: 1–3 change the view, N opens the notebook, Tab moves between things on the bench, Enter picks one.
            </p>
            <button
              type="button"
              className={`${primaryButtonClass} mt-4`}
              disabled={!ready}
              onClick={() => setStarted(true)}
              data-testid="lab-start"
            >
              {ready ? "Start" : "Loading…"}
            </button>
          </div>
        </div>
      )}

      {started && !ended && (
        <>
          {guided && !inBriefing && <ObjectiveTracker stage={stage} dots={dots} task={task} />}
          {guided && (
            <SaltyPanel
                text={saltyText}
                lastText={null}
                seq={seq}
                task={task}
                finished={false}
                portrait={false}
                onNext={() => (reply ? setReply(null) : inBriefing ? setBriefing((i) => i + 1) : undefined)}
                onReplay={() => setSeq((s) => s + 1)}
                enterTaken={picks.getState().focused !== null}
                onKeysBack={() => picks.focus(null)}
                voice={voice}
                slot={slot}
              />
          )}

          {/* Views, the notebook and hand in, along the bottom. */}
          <div className={`absolute right-3 bottom-3 z-30 flex flex-wrap items-center justify-end gap-2 ${guided ? "left-[24rem]" : "left-3"}`} data-density-panel>
            {(Object.keys(VIEW_NAMES) as DensityView[]).map((v, i) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium shadow ${view === v ? "bg-brand-600 text-white" : "bg-white/90 text-slate-800 hover:bg-white"}`}
                onClick={() => changeView(v)}
                data-testid={`view-${v}`}
              >
                {VIEW_NAMES[v]} <span className="text-xs opacity-70">{i + 1}</span>
              </button>
            ))}
            {note && (
              <p className="rounded-lg bg-white/95 px-3 py-1.5 text-sm text-slate-800 shadow" role="status" data-testid="lab-note">
                {note}
              </p>
            )}
            <button type="button" className="rounded-lg bg-white/90 px-3 py-1.5 text-sm font-medium text-slate-800 shadow hover:bg-white" onClick={() => setNotebookOpen((o) => !o)} aria-expanded={notebookOpen} data-testid="notebook-toggle">
              Lab notebook ({filled}/9) <span className="text-xs opacity-70">N</span>
            </button>
            {handInError && (
              <p className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-800 shadow" role="alert" data-testid="hand-in-error">
                {handInError}
              </p>
            )}
            <button type="button" className={primaryButtonClass} onClick={() => void handIn()} disabled={handingIn} data-testid="hand-in">
              {handingIn ? (guided ? "Handing in…" : "Finishing…") : guided ? "Hand in" : "Finish"}
            </button>
          </div>

          {/* What a clicked thing can do. */}
          {menuNow && (
            <div className="absolute top-1/2 left-1/2 z-40 w-[22rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-4 shadow-2xl" role="dialog" aria-labelledby="density-menu-title" data-density-panel data-testid="action-menu">
              <h2 id="density-menu-title" className="text-base font-semibold text-slate-900">
                {menuNow.title}
              </h2>
              <ul className="mt-3 space-y-2">
                {menuNow.actions.map((a, i) => (
                  <li key={a.label}>
                    <button
                      type="button"
                      autoFocus={i === 0}
                      className={`${secondaryButtonClass} w-full justify-start text-left`}
                      onClick={() => {
                        setMenu(null);
                        a.run();
                      }}
                    >
                      {a.label}
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="mt-3 text-sm text-slate-600 underline" onClick={() => setMenu(null)}>
                Close (Esc)
              </button>
            </div>
          )}

          {/* The lab notebook: a side panel over the bench, never a new page. */}
          {notebookOpen && (
            <aside
              className="absolute top-3 right-3 bottom-16 z-40 flex w-[28rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
              aria-label="Lab notebook"
              data-density-panel
              data-testid="notebook"
            >
              <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
                {(["data", "calculations", "questions"] as Tab[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    className={`rounded-t-lg px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`}
                    onClick={() => setTab(t)}
                    data-testid={`notebook-tab-${t}`}
                  >
                    {t === "data" ? "Data" : t === "calculations" ? "Calculations" : "Questions"}
                  </button>
                ))}
                <span className="flex-1" />
                <button type="button" className="text-sm text-slate-600 underline" onClick={() => setNotebookOpen(false)}>
                  Close
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                {tab === "data" && (
                  <>
                    <DataTable<RowId>
                      corner="Sample"
                      columns={["1", "2", "3"]}
                      rows={[
                        { id: "massG", label: "Mass (g)" },
                        { id: "initialML", label: "Initial volume (mL)" },
                        { id: "finalML", label: "Final volume (mL)" },
                      ]}
                      value={(c) => {
                        const v = bench.rows[c.column][c.row];
                        return v === null ? null : c.row === "massG" ? v.toFixed(2) : v.toFixed(1);
                      }}
                      selected={cell}
                      onSelect={(c) => {
                        setCell(c);
                        setTyped("");
                      }}
                      cellLabel={(c) => `Sample ${c.column + 1} ${c.row === "massG" ? "mass" : c.row === "initialML" ? "initial volume" : "final volume"}`}
                      testId={(c) => `cell-${c.row}-${c.column + 1}`}
                    />
                    {cell ? (
                      <form
                        className="flex items-end gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          record();
                        }}
                      >
                        <label className="flex-1 text-sm font-medium text-slate-800">
                          Sample {cell.column + 1} {cell.row === "massG" ? `mass (g, to ${BALANCE.resolutionG} g)` : `${cell.row === "initialML" ? "initial" : "final"} volume (mL, to ${CYLINDER.resolutionML} mL)`}
                          <input
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
                            inputMode="decimal"
                            autoFocus
                            value={typed}
                            onChange={(e) => setTyped(e.target.value)}
                            data-testid="reading-input"
                          />
                        </label>
                        <button type="submit" className={primaryButtonClass} data-testid="record-reading">
                          Record
                        </button>
                      </form>
                    ) : (
                      <p className="text-sm text-slate-600">Choose a cell, then type what you read. The balance shows the mass; read the cylinder at eye level (view 3).</p>
                    )}
                    {view === "cylinder" && <p className="text-xs text-slate-500">At eye level now. The level is near {Math.round(panelLevel / 10) * 10} mL: read the bottom of the meniscus.</p>}
                  </>
                )}
                {tab === "calculations" && (
                  <>
                    {CALCULATIONS.filter((c) => c.id !== ANSWER_IDS.percentError).map((c) => (
                      <AnswerBox
                        key={c.id}
                        id={c.id}
                        label={c.label}
                        hint={c.hint}
                        placeholder={c.kind === "volume" ? "e.g. 18.4 mL" : "e.g. 4.52 g/cm³"}
                        value={typeof answers[c.id] === "string" ? (answers[c.id] as string) : ""}
                        onChange={(t) => setAnswer(c.id, t)}
                        check={checks[c.id] ?? NO_CHECK}
                        maxChecks={MAX_CHECKS}
                      />
                    ))}
                    <ChoiceQuestion
                      id={ANSWER_IDS.metal}
                      lead="Which metal is it?"
                      text={`Compare your average density with the table: ${METALS.map((m) => `${m.name} ${m.density}`).join(", ")} g/cm³.`}
                      choices={METALS.map((m) => m.name)}
                      value={typeof answers[ANSWER_IDS.metal] === "number" ? (answers[ANSWER_IDS.metal] as number) : null}
                      onChange={(i) => setAnswer(ANSWER_IDS.metal, i)}
                    />
                    {CALCULATIONS.filter((c) => c.id === ANSWER_IDS.percentError).map((c) => (
                      <AnswerBox
                        key={c.id}
                        id={c.id}
                        label={c.label}
                        hint={c.hint}
                        placeholder="e.g. 1.4 %"
                        value={typeof answers[c.id] === "string" ? (answers[c.id] as string) : ""}
                        onChange={(t) => setAnswer(c.id, t)}
                        check={checks[c.id] ?? NO_CHECK}
                        maxChecks={MAX_CHECKS}
                      />
                    ))}
                    <button type="button" className={secondaryButtonClass} onClick={checkAll} data-testid="check-answers">
                      Check my answers
                    </button>
                    <p className="text-xs text-slate-500">Each answer can be checked {MAX_CHECKS} times. Checking never costs points.</p>
                  </>
                )}
                {tab === "questions" &&
                  QUESTIONS.map((q, i) => (
                    <ChoiceQuestion
                      key={q.id}
                      id={q.id}
                      lead={`Question ${i + 1} of ${QUESTIONS.length}`}
                      text={q.text}
                      choices={q.choices}
                      value={typeof answers[q.id] === "number" ? (answers[q.id] as number) : null}
                      onChange={(c) => setAnswer(q.id, c)}
                    />
                  ))}
              </div>
            </aside>
          )}
        </>
      )}

      {ended && <DensityReport score={ended.score} metal={ended.metal} densities={own.densities} back={saved ? labPageHref("density", assignmentId) : null} />}
    </div>
  );
}

/** The bench, outside React: actions read it at once (a refusal is known before the page redraws). */
function benchStore(initial: Bench) {
  let bench = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => bench,
    set(next: Bench) {
      bench = next;
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
