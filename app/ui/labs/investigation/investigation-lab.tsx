"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { getInvestigation, handInInvestigation, startInvestigation, type InvestigationHandIn } from "@/lib/investigation-attempt-actions";
import type { LabAccess } from "@/lib/labs/access";
import { SETTLE, type ToolId } from "@/lib/labs/investigation/bench";
import { JAR_BRIEFING } from "@/lib/labs/investigation/briefing";
import { LAB_ID, isSub, type Jar, type SubId, type TestId } from "@/lib/labs/investigation/constants";
import { act, canHandIn, eventOf, freshState, replay, type Action, type State } from "@/lib/labs/investigation/model";
import { testRows } from "@/lib/labs/investigation/progress";
import { draftsToSave, drawJar, emptyCase, emptyDrafts, type CaseDraft, type Drafts, type LabEvent, type SavedInvestigation } from "@/lib/labs/investigation/saved";
import { scoreOf } from "@/lib/labs/investigation/scoring";
import { labPageHref } from "@/lib/labs/registry";
import type { SyncSnapshot } from "../shell/attempt-sync";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { HandInDialog } from "../shell/hand-in";
import { ControlsDialog } from "../shell/lab-dialog";
import { LabLoading } from "../shell/lab-loading";
import { LabMenu } from "../shell/lab-menu";
import { picks } from "../shell/pick";
import { LabSignIn, LeaveDialog, SaveNote } from "../shell/save-note";
import { preloadStage } from "../shell/stage/stage";
import { StartCard } from "../shell/start-card";
import { useAttempt } from "../shell/use-attempt";
import { useFullScreen } from "../shell/use-full-screen";
import { useGraphics, useRadio } from "../shell/use-lab-settings";
import { BenchView, LIMITS } from "./bench-view";
import { InvestigationReport } from "./investigation-report";
import { Notebook } from "./notebook";
import { ReferenceSheet } from "./reference-sheet";
import { playing, scene, sinceAction } from "./scene";

// The unlabeled jar (docs/labs/investigation-lab.md), the first
// Investigation lab, on the shared lab shell: the 3D bench on the left, the
// notebook on the right (below it on a phone). The student's work is a log
// of what they did, run through lib/labs/investigation/model.ts; a student's
// run saves that log as they go, and coming back plays it again. A teacher's
// Preview (and a run the server couldn't start) is drawn here, never saved.

const TITLE = "The unlabeled jar";
const CONTROLS: [string, string][] = [
  ["Click a thing on the bench", "Use it (point at it first to see what a click will do)"],
  ["The buttons in the notebook", "Do the same things, with a mouse, a finger or the keyboard"],
  ["Tab, then Enter", "Move between the buttons, and press one"],
  ["Drag, or arrow keys", "Look around the bench"],
  ["Pinch or scroll, or + and −", "Step closer or back"],
  ["0", "Look straight ahead again"],
  ["Esc", "Leave full screen"],
];
/** What's saved at once: the moments a student would hate to do again. Anything else within 10 seconds. */
const SAVE_AT_ONCE = new Set(["case_started", "predicted", "test_run", "observed", "mass_written", "ruled_out", "case_made"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const canDraw = () => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
};

/** If this device can't draw the bench after all, the notebook's buttons still work, and say what would be seen. */
class BenchGuard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function InvestigationLab({ access }: { access: LabAccess }) {
  const params = useSearchParams();
  const router = useRouter();
  const dev = access.devTools && params.get("dev") === "1";
  const forcedParam = dev ? params.get("quality") : null;
  const forced = forcedParam === "high" || forcedParam === "medium" || forcedParam === "low" ? forcedParam : null;
  const assignmentParam = params.get("assignment");
  const assignmentId = assignmentParam && UUID.test(assignmentParam) ? assignmentParam : null;
  const startNew = useRef(params.get("new") === "1");
  // ?jar= is a test tool, for runs drawn here only (never a saved attempt).
  const jarParam = access.devTools && !access.saves ? params.get("jar") : null;

  const onExit = useRef(() => {});
  const screen = useFullScreen(onExit);
  const { shell, labRef, immersive, fallback, ready, started, onReady } = screen;
  const { graphics, quality, choose: chooseGraphics, onDecline } = useGraphics(forced, started, screen.enteredAt, true);
  const { channel, setChannel } = useRadio(immersive && started);
  const [noBench, setNoBench] = useState(() => !canDraw());
  useEffect(() => {
    if (!noBench) preloadStage(quality);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const failBench = useCallback(() => {
    setNoBench(true);
    onReady();
  }, [onReady]);
  useEffect(() => {
    if (immersive && noBench) onReady();
  }, [immersive, noBench, onReady]);

  // ---------------------------------------------------------------- the investigation
  const seen = useRef<SubId[]>([]);
  const local = (had: readonly SubId[]): Jar => {
    const j = drawJar(had);
    return isSub(jarParam) ? { ...j, jar: jarParam } : j;
  };
  const [jar, setJar] = useState<Jar>(() => local([]));
  // A new number for each attempt opened, so its notebook starts at the top.
  const [opened, setOpened] = useState(0);
  const [state, setState] = useState<State>(freshState);
  const [events, setEvents] = useState<LabEvent[]>([]);
  const [drafts, setDrafts] = useState<Drafts>(emptyDrafts);
  const [caseDraft, setCaseDraft] = useState<CaseDraft>(emptyCase);
  const [done, setDone] = useState(false);
  const [resumed, setResumed] = useState(false);
  // The state as it is right now, for two actions in one moment.
  const now = useRef({ state, jar, done });
  useEffect(() => {
    now.current = { state, jar, done };
  }, [state, jar, done]);

  const onAct = useCallback((a: Action) => {
    if (now.current.done) return;
    const r = act(now.current.state, a, now.current.jar);
    now.current.state = r.state;
    setState(r.state);
    if (!r.did) return;
    const at = new Date().toISOString();
    setEvents((e) => [...e, { seq: (e.at(-1)?.seq ?? 0) + 1, at, ...eventOf(a) }]);
    // What was typed for a step that's over goes with it.
    if (a.type === "test_picked") setDrafts((d) => ({ ...d, guesses: {} }));
    if (a.type === "test_run") setDrafts((d) => ({ ...d, observed: null, masses: emptyDrafts().masses, subs: [] }));
    if (a.type === "bench_cleaned") setDrafts((d) => ({ ...d, observed: null, masses: emptyDrafts().masses }));
  }, []);
  const onDrafts = useCallback((d: Partial<Drafts>) => setDrafts((was) => ({ ...was, ...d })), []);
  const onCase = useCallback((c: Partial<CaseDraft>) => setCaseDraft((was) => ({ ...was, ...c })), []);
  const onTool = useCallback((tool: ToolId) => onAct({ type: "tool_used", tool }), [onAct]);
  const onTest = useCallback((test: TestId) => onAct({ type: "test_picked", test }), [onAct]);

  // The bench shows what the notebook says.
  useEffect(() => {
    scene.set({
      testing: !done && (state.stage === "do" || state.stage === "rule"),
      choosing: !done && started && state.stage === "pick",
      test: state.cur,
      ran: state.ran,
      log: state.bench.log,
      done: state.bench.done,
      run: state.benchRun,
      jar,
    });
  }, [state, jar, done, started]);
  // The result can be written down once the bench has settled, by its own clock (it waits for the hand).
  const [settledRun, setSettledRun] = useState<string | null>(null);
  const run = `${state.benchRun}:${state.bench.log.length}`;
  const waiting = started && state.stage === "do" && state.bench.done && settledRun !== run ? state.cur : null;
  useEffect(() => {
    if (!waiting) return;
    const from = performance.now();
    const n = state.bench.log.length - 1;
    const id = window.setInterval(() => {
      // A bench that has stopped drawing can't hold the student up for long.
      if (noBench || sinceAction(n) >= SETTLE[waiting] || performance.now() - from > 60_000) setSettledRun(run);
    }, 120);
    return () => window.clearInterval(id);
  }, [waiting, run, noBench, state.bench.log.length]);

  // ---------------------------------------------------------------- saving and coming back
  const saver = useAttempt({ me: access.me, saves: access.saves && !access.preview, events, atOnce: SAVE_AT_ONCE });
  const { syncRef, note: saveNote, status: syncStatus, connecting, scoring, handInError, setHandInError } = saver;
  const attemptId = useRef<string | null>(null);
  const syncNow = useRef<SyncSnapshot | null>(null);
  useEffect(() => {
    syncNow.current = { events, trials: testRows(state), answers: caseDraft, resume: draftsToSave(drafts) };
  });
  useEffect(() => {
    syncRef.current?.changed();
  }, [syncRef, drafts, caseDraft]);
  useEffect(() => {
    onExit.current = () => void syncRef.current?.saveOnLeave();
  });

  const open = (j: Jar, s: State, evs: LabEvent[], d: Drafts, c: CaseDraft) => {
    if (!seen.current.includes(j.jar)) seen.current.push(j.jar);
    now.current = { state: s, jar: j, done: false };
    setOpened((n) => n + 1);
    setJar(j);
    setState(s);
    setEvents(evs);
    setDrafts(d);
    setCaseDraft(c);
    setDone(false);
    setSettledRun(null);
    setHandInError(null);
    setResumed(evs.length > 0);
  };
  const startLocal = () => {
    attemptId.current = null;
    open(local(seen.current), freshState(), [], emptyDrafts(), emptyCase());
  };
  const applySaved = (saved: SavedInvestigation) => {
    if (!saved.jar) return startLocal();
    attemptId.current = saved.attemptId;
    open(saved.jar, replay(saved.events, saved.jar), saved.events, saved.drafts, saved.answers);
    saver.connect(saved, () => syncNow.current!);
  };
  const begin = (fresh: boolean) => saver.begin((me) => startInvestigation(fresh, assignmentId, me), applySaved, startLocal);
  const enterLab = async () => {
    // Full screen first: the browser allows it only straight after the click.
    await screen.enter();
    if (saver.saving && !syncRef.current && !(done && attemptId.current)) {
      const abandon = startNew.current;
      startNew.current = false;
      await begin(abandon);
    }
  };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveLab = () => {
    void syncRef.current?.saveOnLeave();
    router.push(labPageHref(LAB_ID, assignmentId));
    setConfirmLeave(false);
    screen.exit();
  };

  // ---------------------------------------------------------------- the end
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [notHandedIn, setNotHandedIn] = useState(false);
  const askHandIn = useCallback(() => {
    if (canHandIn(now.current.state)) setConfirmHandIn(true);
  }, []);
  const finish = () => {
    setConfirmHandIn(false);
    setDone(true);
  };
  const handIn = async () => {
    if (done || scoring) return;
    if (!syncRef.current) {
      // A Preview ends here. A student whose lab couldn't reach the server hasn't handed anything in.
      setNotHandedIn(saver.saving);
      return finish();
    }
    const r = await saver.handIn(
      (sync): InvestigationHandIn => ({ attemptId: attemptId.current!, revision: sync.revision, tabId: sync.tabId, events: events.filter((e) => e.seq > sync.lastSeq), trials: testRows(state), answers: caseDraft }),
      (input) => handInInvestigation(input as InvestigationHandIn),
      getInvestigation,
    );
    if (!r) return;
    if (!("attempt" in r) || r.attempt.status !== "handed_in") return setHandInError("That didn't go through. Check your connection and try again.");
    setNotHandedIn(false);
    finish();
  };
  const again = async () => {
    if (saver.saving) await begin(false);
    else startLocal();
  };
  const score = useMemo(() => scoreOf(state, null), [state]);

  // ---------------------------------------------------------------- keys, dialogs, test hooks
  const [helpOpen, setHelpOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const fpsRef = useRef<HTMLSpanElement>(null);
  const onBenchKey = (e: React.KeyboardEvent) => {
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
    if (!look[e.key] || e.target !== e.currentTarget) return;
    e.preventDefault();
    Object.assign(orbit.current, clampOrbit(LIMITS, { ...o, ...look[e.key] }));
  };
  // Esc closes a dialog that's open over a lab in the full window (in full screen, the browser takes Esc to leave it).
  const anyDialog = helpOpen || sheetOpen || confirmLeave || (confirmHandIn && !scoring);
  useEffect(() => {
    if (!anyDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setHelpOpen(false);
      setSheetOpen(false);
      setConfirmLeave(false);
      setConfirmHandIn(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anyDialog]);
  useEffect(() => {
    if (dev) Object.assign(window, { __labState: () => ({ state: now.current.state, jar: now.current.jar, events }), __labAct: onAct, __labPicks: picks, __labPlaying: playing });
  }, [dev, events, onAct]);
  // Leaving the lab: nothing on the bench is clickable any more.
  useEffect(() => () => picks.setItems({}), []);

  const benchLabel = "The lab bench. Everything on it can also be used with the buttons in the notebook. Arrow keys look around.";
  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate bg-white` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard
          title={TITLE}
          briefing={JAR_BRIEFING}
          onlyMode="guided"
          guided={{ button: "Start the investigation", hint: "At your own pace. Your teacher reads your proof." }}
          freeHint=""
          backHref={labPageHref(LAB_ID, assignmentId)}
          onEnter={() => void enterLab()}
        />
      ) : (
        <div ref={labRef} className="relative flex h-full w-full flex-col overflow-hidden outline-none" tabIndex={-1} data-testid="lab-3d">
          <div className="relative z-40 flex min-h-14 shrink-0 items-center gap-2 bg-navy max-sm:flex-wrap px-3 py-1.5 sm:gap-3 sm:px-4">
            <h1 className="mr-auto min-w-0 leading-tight text-white max-sm:sr-only">
              <span className="block truncate text-base font-bold">{TITLE}</span>
              <span className="block text-xs font-medium">Investigation</span>
            </h1>
            {started && <SaveNote note={saveNote} status={syncStatus} onSignIn={saver.signIn.ask} phone />}
            {started && (
              <button type="button" onClick={() => setSheetOpen(true)} className={`${secondaryButtonClass} max-sm:mr-auto`} data-testid="open-reference">
                Reference<span className="max-sm:sr-only"> sheet</span>
              </button>
            )}
            <LabMenu graphics={graphics} quality={quality} onGraphics={chooseGraphics} channel={channel} onChannel={setChannel} onControls={() => setHelpOpen(true)} onLeave={() => setConfirmLeave(true)} />
          </div>
          {done ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-white p-4 max-sm:p-3">
              <div className="mx-auto max-w-2xl space-y-4">
                {notHandedIn && (
                  <p className="rounded-lg border border-red-700 bg-red-50 px-4 py-3 text-base" role="alert" data-testid="not-handed-in">
                    <strong>This wasn’t handed in.</strong> The lab couldn’t reach the server when it opened, so nothing was saved. Copy your proof if you want to keep it, then try another jar with a connection.
                  </p>
                )}
                <InvestigationReport state={state} jar={jar} score={score} proof={caseDraft.proof} saved={saver.saving && !notHandedIn} />
                <div className="flex flex-wrap gap-3 pb-6 max-sm:[&>.btn]:w-full">
                  <button type="button" onClick={leaveLab} className={primaryButtonClass} data-testid="report-leave">
                    Leave the lab
                  </button>
                  <button type="button" onClick={() => void again()} disabled={connecting} className={secondaryButtonClass} data-testid="another-jar">
                    {connecting ? "Getting another jar…" : "Try another jar"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 max-[56rem]:flex-col">
              <div
                role="application"
                aria-label={benchLabel}
                tabIndex={0}
                onKeyDown={onBenchKey}
                className={`relative min-w-0 overflow-hidden bg-slate-200 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-navy min-[56rem]:flex-1 max-[56rem]:shrink-0 ${state.stage === "do" || state.stage === "rule" ? "max-[56rem]:h-[42%]" : "max-[56rem]:h-[28%]"}`}
                data-testid="bench"
              >
                {noBench ? (
                  <p className="p-6 text-base">This device can’t draw the 3D bench. You can still do every test with the buttons in the notebook, and it says what you’d see.</p>
                ) : (
                  <BenchGuard onFail={failBench}>
                    <BenchView quality={quality} orbit={orbit} fpsRef={fpsRef} onDecline={onDecline} onReady={onReady} onTool={onTool} onTest={onTest} />
                  </BenchGuard>
                )}
              </div>
              <div className="min-h-0 border-slate-300 min-[56rem]:w-[clamp(26rem,38vw,35rem)] min-[56rem]:shrink-0 min-[56rem]:border-l max-[56rem]:flex-1 max-[56rem]:border-t">
                <Notebook
                  key={opened}
                  state={state}
                  jar={jar}
                  drafts={drafts}
                  onDrafts={onDrafts}
                  caseDraft={caseDraft}
                  onCase={onCase}
                  onAct={onAct}
                  settled={settledRun === run}
                  noBench={noBench}
                  onHandIn={askHandIn}
                />
              </div>
            </div>
          )}
          {dev && (
            <p className="pointer-events-none absolute bottom-1 left-1 z-30 rounded bg-white/80 px-2 text-xs">
              <span ref={fpsRef} data-testid="dev-fps">
                –
              </span>{" "}
              · <span data-testid="dev-quality">{quality}</span>
            </p>
          )}
          {sheetOpen && <ReferenceSheet onClose={() => setSheetOpen(false)} />}
          {helpOpen && <ControlsDialog controls={CONTROLS} onClose={() => setHelpOpen(false)} />}
          <LabSignIn signIn={saver.signIn} />
          {confirmLeave && <LeaveDialog note={saveNote} status={syncStatus} ended={done} onOpen={saver.beforeLeaving} onStay={() => setConfirmLeave(false)} onLeave={leaveLab} />}
          {confirmHandIn && <HandInDialog busy={scoring} error={handInError} onStay={() => setConfirmHandIn(false)} onHandIn={() => void handIn()} />}
          {!started && <LabLoading ready={(ready || noBench) && !connecting} guided={false} onStart={screen.start} resumed={resumed} onStartNew={() => void begin(true)} />}
        </div>
      )}
    </div>
  );
}
