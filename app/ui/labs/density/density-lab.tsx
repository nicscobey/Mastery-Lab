"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import type { LabAccess } from "@/lib/labs/access";
import { isRefused, type ModelEvent } from "@/lib/labs/core/model";
import { currentStep } from "@/lib/labs/core/steps";
import { BALANCE, CYLINDER, METALS, metalById } from "@/lib/labs/density/constants";
import { balanceShows, densityModel, initialBench, levelML, type Action, type Bench, type VolumeField } from "@/lib/labs/density/model";
import { randomize } from "@/lib/labs/density/randomize";
import { BRIEFING, CALCULATIONS_LINE, DONE_LINE, DROPPED_LINE, QUESTIONS_LINE, REPLIES } from "@/lib/labs/density/script";
import { ANSWER_IDS, CALCULATIONS, QUESTIONS, checkAnswer, ownResults, scoreAttempt, type AnswerValue, type Score } from "@/lib/labs/density/scoring";
import { STEPS } from "@/lib/labs/density/steps";
import { picks, type PickItem } from "../3d/pick";
import { initialQuality, stepDown, type Quality } from "../3d/quality";
import { ObjectiveTracker, type TrialDot } from "../3d/objective-tracker";
import { SaltyPanel } from "../3d/salty-panel";
import { DataTable, type DataCell } from "../notebook/data-table";
import { AnswerBox, type AnswerCheck } from "../notebook/answer-box";
import { ChoiceQuestion } from "../notebook/choice-question";
import { BEAKER_START_ML, DensityCanvas, type DensityView } from "./density-scene";

// The density lab (docs/labs/density-lab.md), browser only. The bench is the
// pure model in lib/labs/density/model.ts; this page asks it, shows what it
// says, and keeps the attempt's log. For now it runs as a teacher's preview
// (nothing is saved): saving density attempts needs the database to know the
// lab (see docs/review/density-lab.md).

type Mode = "guided" | "free_play";
type LogEvent = ModelEvent & { at: number };
type Tab = "data" | "calculations" | "questions";
type RowId = "massG" | "initialML" | "finalML";

const VIEW_NAMES: Record<DensityView, string> = { overview: "Overview", balance: "Balance", cylinder: "Cylinder, eye level" };
const VIEW_KEYS: Record<string, DensityView> = { "1": "overview", "2": "balance", "3": "cylinder" };
const MAX_CHECKS = 3;
const NO_CHECK: AnswerCheck = { tries: 0, right: false, locked: false, off: null, lastText: null };
const sampleName = (n: number) => `sample ${n + 1}`;

declare global {
  interface Window {
    __labAct?: (a: Action) => string | null;
    __labState?: () => unknown;
    __labView?: (v: DensityView) => void;
  }
}

export default function DensityLab({ access }: { access: LabAccess }) {
  const params = useSearchParams();
  const mode: Mode = params.get("mode") === "free" ? "free_play" : "guided";
  const guided = mode === "guided";
  const seedParam = access.devTools ? Number(params.get("seed")) : NaN;
  const [seed] = useState(() => (Number.isInteger(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 2 ** 31)));
  const r = useMemo(() => randomize(seed), [seed]);

  const [store] = useState(() => benchStore(initialBench(r, mode)));
  const bench = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [beakerML, setBeakerML] = useState(BEAKER_START_ML);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [checks, setChecks] = useState<Record<string, AnswerCheck>>({});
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
  const [ended, setEnded] = useState<{ score: Score | null } | null>(null);
  const [startedAt, setStartedAt] = useState(0);

  const log = useCallback((evs: ModelEvent[]) => {
    if (!evs.length) return;
    const at = Math.round((performance.now() - startedAt) / 100) / 10;
    setEvents((e) => [...e, ...evs.map((x) => ({ ...x, at }))]);
  }, [startedAt]);

  // ---------------------------------------------------------------- Salty (guided)

  const step = currentStep(STEPS, bench);
  const allMeasured = step >= STEPS.length;
  const [briefing, setBriefing] = useState(0);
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

  const handIn = () => {
    const rec = { events, rows: bench.rows, answers };
    setEnded({ score: guided ? scoreAttempt(rec, r) : null });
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

      {access.preview && (
        <p className="absolute top-3 right-3 z-40 rounded-lg bg-amber-100 px-3 py-1.5 text-sm font-medium text-amber-900 shadow" data-testid="save-note">
          Preview: nothing is saved.
        </p>
      )}

      {!started && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm" data-testid="lab-loading">
          <div className="w-[26rem] max-w-[calc(100vw-2rem)] rounded-2xl bg-white p-6 text-center shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="density-start-title">
            <h2 id="density-start-title" className="text-lg font-semibold text-slate-900">
              {ready ? "The bench is ready" : "Setting up the lab bench…"}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {guided ? "Salty will guide you, one step at a time." : "Free play: try anything. Nothing is scored."} Keys: 1–3 change the view, N opens the notebook, Tab moves between things on the bench, Enter picks one.
            </p>
            <button
              type="button"
              className={`${primaryButtonClass} mt-4`}
              disabled={!ready}
              onClick={() => {
                setStartedAt(performance.now());
                setStarted(true);
              }}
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
            <button type="button" className={primaryButtonClass} onClick={handIn} data-testid="hand-in">
              {guided ? "Hand in" : "Finish"}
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

      {ended && <DensityReport score={ended.score} rows={bench.rows} metal={r.metal} densities={own.densities} />}
    </div>
  );
}

/** The report: the score by area with every point lost (guided), or the densities (free play); the true metal either way. */
function DensityReport({ score, metal, densities }: { score: Score | null; rows: Bench["rows"]; metal: string; densities: (number | null)[] }) {
  const truth = metalById(metal as Parameters<typeof metalById>[0])!;
  return (
    <div className="absolute inset-0 z-50 overflow-y-auto bg-white p-6" data-testid="lab-report">
      <h2 className="text-xl font-semibold text-slate-900">{score ? `Your score: ${score.total} / 100` : "Your results"}</h2>
      <p className="mt-2 text-slate-700">
        The metal was <strong>{truth.name}</strong> ({truth.density} g/cm³).
      </p>
      <h3 className="mt-4 font-semibold text-slate-900">Your densities</h3>
      <ul className="mt-1 list-disc pl-5 text-slate-700">
        {densities.map((d, i) => (
          <li key={i}>
            Sample {i + 1}: {d === null ? "not measured" : `${d.toPrecision(3)} g/cm³`}
          </li>
        ))}
      </ul>
      {score?.areas.map((a) => (
        <section key={a.id} className="mt-4">
          <h3 className="font-semibold text-slate-900">
            {a.name}: {a.points} / {a.outOf}
          </h3>
          {a.lost.length ? (
            <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
              {a.lost.map((l) => (
                <li key={l.why}>
                  −{l.points}: {l.why}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">Full marks.</p>
          )}
        </section>
      ))}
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
