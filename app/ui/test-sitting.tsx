"use client";

import { useWhosePage } from "@/app/ui/kept-page";
import { ScoreSoFar } from "@/app/ui/score-so-far";
import { PageTop } from "@/app/ui/page-top";
import { PassageView } from "@/app/ui/passage-view";
import { createEmbedFocus } from "@/lib/embed-focus";
import { passageBreaks } from "@/lib/passages";
import { PickedFeedback } from "@/app/ui/picked-feedback";
import { QuestionText } from "@/app/ui/question-text";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Message } from "@/app/ui/message";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { QuestionHelp } from "@/app/ui/help/question-help";
import { useInBrowser } from "@/app/ui/local-time";
import { StudentTools } from "@/app/ui/student-tools/student-tools";
import { RichContent } from "@/app/ui/rich-content";
import type { FileMap } from "@/lib/rich-render";
import { createClient } from "@/lib/supabase/client";
import { createFullscreenGrace } from "@/lib/fullscreen-grace";
import { allowedSheets, SHEETS } from "@/lib/reference-sheets/registry";
import type { MyResult } from "@/lib/student-tests";
import {
  clockOffset,
  heardTime,
  newerNews,
  doneHeading,
  formatClock,
  isSlip,
  lateStartNote,
  paperCounts,
  countsSentence,
  releaseSentence,
  type HandGraded,
  BEING_GRADED,
  savesFailing,
  serverSaysTimeUp,
  sittingLeftMs,
  SLIP_MS,
  submitConfirmText,
  timeWarning,
  woke,
  type AttemptState,
  type PaperQuestion,
  type ServerClock,
  type SittingNews,
} from "@/lib/test-sitting";
import { PaperPhotos } from "@/app/ui/answer-files";
import { filledIn, QuestionCard, type Answer, type SittingFiles } from "@/app/ui/test-question-card";
import { PlacedAnswer } from "@/app/ui/placed-answer";
import { GivenAnswer } from "@/app/ui/written-answer";
import { OverrideLine, RubricResult } from "@/app/ui/rubric/view";
import { overridden, rowPoints } from "@/lib/rubric";
import { finishedText, lateLine } from "@/lib/score-so-far";
import { countWords, isGraded, paperAsk, shortAnswers, writtenAsk } from "@/lib/graded-answers";
import { checkPlaced, isPlaced, marksLine, type PlacedAsk, type PlacedGiven, type PlacedSpec } from "@/lib/placed-answers";
import { BlanksText } from "@/app/ui/blanks-text";
import { blanksPoints, checkBlanks, type BlankSpec } from "@/lib/blanks-answer";
import { openTestAttempt, reachQuestion, startTestAttempt } from "@/lib/test-sitting-actions";
import { lookedAtAllAlong } from "@/app/ui/early-away";
import { ChoosingFile, FullscreenLimit, LetBackInPage, LockedOut, SlipCount } from "@/app/ui/test-lock";
import { departureReported, inMacApp, lockMac, missedDepartures, readDeparture, unlockMac } from "@/lib/mac-app-lock";
import { SignInAgain } from "@/app/ui/sign-in-again";
import { SomeoneElse } from "@/app/ui/someone-else";
import { useWho } from "@/app/ui/use-who";
import { SIGNED_OUT } from "@/lib/db-errors";
import { GIVE_UP_MS, LONGEST_MS, NO_ANSWER, sendAnswer, sendBeat, sendKept, sendPatiently, sendSubmit, worthRetrying, type SittingSave } from "@/lib/test-sitting-send";
import { EMPTY_ANSWER, readAnswer } from "@/app/ui/number-answer-input";
import { OverPage } from "@/app/ui/over-page";
import { checkNumber, hintFor, readNumber, showNumber, shownAnswerText, type NumberSpec } from "@/lib/number-answer";
import { CHOICE_LETTERS } from "@/lib/choice-letters";
import { answersLine, partPoints, rightLetters, SELECT_ALL, tickCounts } from "@/lib/choices-answer";

// The student's sitting (docs/redesign-phase-8-plan.md, 8a): the rules, then
// full screen, all questions on one page with a navigator, a timer from the
// server's deadline, every click saved (retried; a banner after 10 seconds
// of failures), reference sheets, departures reported to the teacher, submit
// and auto-submit at 0:00. In preview (the teacher's "Preview as student")
// nothing is sent anywhere. The teacher's controls (§8c) reach the page at
// once on the attempt's private channel (the heartbeat is the backup): a
// pause covers the paper and stops the clock, added time moves the deadline,
// and Submit for student ends the sitting.
// Where leaving locks (docs/assessments-design.md, decision 3), a student who
// leaves loses the questions here at once and in the database for good, until
// a teacher lets them back in; one 5-second return an attempt is the exception.

type Phase = "rules" | "opening" | "gate" | "paper" | "locked" | "let_in" | "done";
type PreviewKey = string | string[] | NumberSpec | BlankSpec[] | PlacedSpec;
type Preview = { keys: Record<string, PreviewKey>; minutes: number };

/** The boxes as saved: the plain form, or null (empty, or it can't be read). */
const typedPlain = (a: Answer | undefined) => (a?.typed && a.typed.number.trim() ? (readNumber(a.typed.number, a.typed.exponent)?.plain ?? null) : null);
const isAnswered = (a: Answer | undefined) => Boolean(a && (a.choice !== null || typedPlain(a) !== null || (a.ticks?.length ?? 0) > 0 || filledIn(a) || a.given));

type EventKind =
  | "left"
  | "returned"
  | "reference_opened"
  | "reference_closed"
  | "copy_blocked"
  | "page_modified"
  | "fullscreen_unavailable"
  | "not_back"
  | "file_opened"
  | "file_closed"
  | "panel_esc";

/** Every 20 seconds while the paper is open, so the teacher's live view sees the student is still there. */
const HEARTBEAT_MS = 20_000;
/** Not handed in for time: there's some left. */
const MORE_TIME = "more time";
/** After the computer slept, or the page is shown again: this often, until the server answers. */
const ASK_AGAIN_MS = 1500;

function sendEvent(attemptId: string, kind: EventKind, detail: Record<string, unknown> = {}, keepalive = false) {
  return fetch("/api/test-events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ attemptId, kind, clientAt: new Date().toISOString(), detail }),
    keepalive,
  }).catch(() => {});
}

/** For what locks a student out, or says they're back: sent until the server has it. "signed_out": only once they sign in again. */
async function deliverEvent(attemptId: string, kind: EventKind, detail: Record<string, unknown>, onSignedOut: () => void) {
  const body = JSON.stringify({ attemptId, kind, clientAt: new Date().toISOString(), detail });
  for (;;) {
    const r = await fetch("/api/test-events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true, redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
    // Had, or refused for good (the attempt is over).
    if (r?.ok || r?.status === 400 || r?.status === 403) return;
    if (r?.type === "opaqueredirect" || r?.status === 401) onSignedOut();
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

const LETTERS = CHOICE_LETTERS;

/** After Esc on one of our own boxes, full screen may take this long to close (Safari animates it, slower on an old Mac). Only for that: another tab, window or page counts at once. */
const PANEL_ESC_MS = 3000;
/** Our own windows and boxes that Esc closes (and full screen with them). */
const OWN_PANEL = "[data-own-panel], dialog[open]";


export function TestTaker({
  periodTestId,
  me = null,
  resume = null,
  rules,
  release,
  preview = null,
  needsCode = false,
  exitHref,
  back = null,
}: {
  periodTestId: string;
  /** Whose page this is. */
  me?: { id: string; /** "quiz" */ kindWord: string } | null;
  /** An attempt in progress, which this page opens; null: the rules first. */
  resume?: { attemptId: string; title: string; kind: "quiz" | "test"; /** This page's, from pageAskedFor. */ askedId?: string | null } | null;
  /** The start page's rules, shown before the clock starts. */
  rules: React.ReactNode;
  release: "after_close" | "on_submit" | "manual";
  /** The teacher's preview: the paper is built here and nothing is saved. */
  preview?: (Preview & { state: AttemptState }) | null;
  /** The teacher requires an access code to start (each new attempt). */
  needsCode?: boolean;
  exitHref: string;
  /** "← Unit 2": above the page's name, until the paper opens. */
  back?: React.ReactNode;
}) {
  const inBrowser = useInBrowser();
  // Never by a key on this page: it would start over in the middle of a quiz.
  const whose = useWhosePage(me?.id ?? null);
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<AttemptState | null>(null);
  const [phase, setPhase] = useState<Phase>(resume ? "opening" : "rules");
  // This page, for the server: the same attempt opened by any other is "opened again".
  const [pageId] = useState(() => crypto.randomUUID());
  const [clock, setClock] = useState<ServerClock>({ offset: 0, within: 0 });
  const [error, setError] = useState<string | null>(null);
  // Refused by the check of who is signed in.
  const [notMine, setNotMine] = useState(false);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<MyResult | null>(null);
  const [byTimer, setByTimer] = useState(false);
  // Questions whose last answer reached the server after the end.
  const [late, setLate] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  // What goes full screen: around the rules and the paper, so Start can open
  // it before the clock starts, and it stays open when the paper arrives.
  const areaRef = useRef<HTMLDivElement>(null);
  /** This browser has no full screen (an iPhone): the teacher is told, and it opens without. */
  const [noFullscreen, setNoFullscreen] = useState(false);
  const live = preview === null;
  const attemptId = state?.attempt_id ?? "";

  const begin = useCallback((next: AttemptState, asked: number, reopened = false) => {
    setState(next);
    setClock(heardTime(null, next.server_now, asked, performance.now()));
    setAnswers(answersOf(next));
    if (next.status !== "in_progress") {
      setPhase("done");
      return;
    }
    // The app's window is already full screen.
    if (inMacApp()) setNoFullscreen(true);
    if (next.locked_at) {
      setPhase("locked");
      return;
    }
    if (inMacApp()) {
      // Started: it has locked. Opened again: it still has to.
      setPhase(reopened ? "gate" : "paper");
      return;
    }
    // A page that has just loaded can't go full screen by itself.
    if (reopened) {
      setPhase("gate");
      return;
    }
    // Straight to the first question. If they left full screen while it was
    // loading, the paper waits behind the "full screen" step.
    const without = !document.fullscreenEnabled;
    setNoFullscreen(without);
    if (without && live) void sendEvent(next.attempt_id, "fullscreen_unavailable", { userAgent: navigator.userAgent.slice(0, 200) });
    setPhase(without || document.fullscreenElement ? "paper" : "gate");
  }, [live]);

  const attemptToOpen = resume?.attemptId;
  // Drawn again, the page gets another: the first is the one it was asked for with.
  const [askedId] = useState(resume?.askedId ?? null);
  const open = useCallback(async () => {
    setError(null);
    const asked = performance.now();
    const r = await openTestAttempt(attemptToOpen!, pageId, lookedAtAllAlong() ? askedId : null).catch(() => ({ ok: false as const, error: NO_ANSWER }));
    if (r.ok) begin(r.value, asked, true);
    else setError(r.error);
  }, [attemptToOpen, pageId, askedId, begin]);
  const opened = useRef(false);
  // From Start until the questions: in the Mac app the site's menu and links are put away then too.
  const [locking, setLocking] = useState(false);
  const starting = locking || pending;
  useEffect(() => {
    if (phase !== "opening" || opened.current) return;
    // Not looked at yet: it opens nothing until they come back to it, and then it may be too late.
    const look = () => {
      if (document.hidden || opened.current) return;
      opened.current = true;
      void open();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [phase, open]);

  /** Full screen first, then the clock: a browser that refuses costs no time. In the Mac app, its lock first. */
  async function openFullscreen(): Promise<boolean> {
    if (inMacApp()) {
      const problem = live ? await lockMac() : null;
      if (problem) {
        setError(problem);
        // Nothing starts, so it isn't left locked.
        void unlockMac();
      }
      return problem === null;
    }
    if (!document.fullscreenEnabled || document.fullscreenElement) return true;
    try {
      await areaRef.current!.requestFullscreen();
      return true;
    } catch {
      setError("Your browser didn't allow full screen, so the clock hasn't started. Press Start again, or use a different browser.");
      return false;
    }
  }

  // No attempt is open on this page yet. The Mac could still be locked from a Start that never got through.
  useEffect(() => {
    if (live && phase === "rules") void unlockMac();
  }, [live, phase]);

  async function start() {
    setError(null);
    setNotMine(false);
    setLocking(true);
    const ready = await openFullscreen();
    setLocking(false);
    if (!ready) return;
    if (!live) {
      const now = new Date().toISOString();
      begin({
        ...preview.state,
        server_now: now,
        started_at: now,
        deadline_at: new Date(Date.now() + preview.minutes * 60_000).toISOString(),
      }, performance.now());
      return;
    }
    startTransition(async () => {
      const asked = performance.now();
      const r = await startTestAttempt(periodTestId, needsCode ? code : null, pageId, whose).catch(() => ({ ok: false as const, error: NO_ANSWER }));
      if (!r.ok) {
        // Not started: back out of full screen to read why.
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
        void unlockMac();
        if ("someoneElse" in r) return setNotMine(true);
        setError(r.error);
        // A wrong code (or a lockout): an empty box, ready for the next try.
        // Too soon after a wrong code: the code wasn't checked, so it stays.
        if ("codeError" in r) {
          if (!r.codeWait) setCode("");
          codeRef.current?.focus();
        }
      } else begin(r.value, asked);
    });
  }

  let content: React.ReactNode;
  if (phase === "rules") {
    content = (
      <div className="mx-auto space-y-6 in-[:fullscreen]:max-w-4xl in-[:fullscreen]:pt-6" data-focus-page={starting && inMacApp() ? "" : undefined}>
        <div inert={starting}>{rules}</div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {notMine && me && <SomeoneElse so={`this ${me.kindWord} didn’t start`} then="press Start" mine={me.kindWord} />}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          {needsCode && live && (
            <div>
              <label htmlFor="access-code" className="block text-sm font-medium text-slate-700">
                Access code
              </label>
              <input
                id="access-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                ref={codeRef}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={12}
                required
                aria-describedby="access-code-hint"
                className={`${inputClass} w-40 font-mono tracking-widest`}
                data-testid="student-access-code"
              />
              <p id="access-code-hint" className="mt-1 text-xs text-slate-500">
                Your teacher gives you this code. Type it exactly, capitals and all.
              </p>
            </div>
          )}
          <button type="submit" disabled={starting || !inBrowser} aria-busy={starting} className={primaryButtonClass} data-testid="start-test">
            {starting ? "Starting…" : live ? "Start" : "Start preview"}
          </button>
        </form>
      </div>
    );
  } else if (phase === "opening") {
    content = (
      <div className="space-y-6" data-testid="test-opening" data-focus-page="">
        <PageTop>
          {error && !inMacApp() && back}
          <h1 className="mt-1 page-title">{resume?.title}</h1>
        </PageTop>
        <div className="panel p-6">
          {error ? (
            <>
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
              <button type="button" onClick={() => void open()} className={`${primaryButtonClass} mt-4`}>
                Try again
              </button>
            </>
          ) : (
            <p role="status" className="text-slate-700">
              Opening your {resume?.kind}…
            </p>
          )}
        </div>
      </div>
    );
  } else content = (
    <Sitting
      key={attemptId}
      areaRef={areaRef}
      noFullscreen={noFullscreen}
      state={state!}
      setState={setState}
      pageId={pageId}
      clock={clock}
      phase={phase}
      setPhase={setPhase}
      answers={answers}
      setAnswers={setAnswers}
      live={live}
      preview={preview}
      release={release}
      result={result}
      setResult={setResult}
      byTimer={byTimer}
      setByTimer={setByTimer}
      late={late}
      setLate={setLate}
      exitHref={exitHref}
      back={back}
    />
  );
  return (
    <div
      ref={areaRef}
      className="[&:fullscreen]:overflow-x-hidden [&:fullscreen]:overflow-y-auto [&:fullscreen]:bg-white [&:fullscreen]:px-4 [&:fullscreen]:pb-6 sm:[&:fullscreen]:px-10"
      data-testid="test-area"
    >
      {content}
    </div>
  );
}

/** The question nearest the top of the screen, under the bar, when several are on the page. */
function questionInView(paper: { question_id: string }[]): string | null {
  const i = paper.findIndex((_, n) => (document.getElementById(`question-${n + 1}`)?.getBoundingClientRect().bottom ?? 0) > 160);
  return paper[i]?.question_id ?? null;
}

function answersOf(state: AttemptState | null): Record<string, Answer> {
  return Object.fromEntries(
    (state?.paper ?? []).map((q) => [
      q.question_id,
      {
        choice: q.choice_id,
        typed: q.answer_type === "number" ? (q.typed_answer ? { number: q.typed_answer, exponent: "", unit: q.typed_unit ?? "" } : EMPTY_ANSWER) : null,
        ticks: q.answer_type === "choices" ? (q.choice_ids ?? []) : null,
        fills: q.answer_type === "blanks" ? (q.blanks ?? []).map((_, i) => q.blank_answers?.[i] ?? "") : null,
        ...(isGraded(q.answer_type) || isPlaced(q.answer_type) ? { given: q.given ?? null } : {}),
        flagged: q.flagged,
      },
    ]),
  );
}


function Sitting({
  areaRef,
  noFullscreen,
  state,
  setState,
  pageId,
  clock,
  phase,
  setPhase,
  answers,
  setAnswers,
  live,
  preview,
  release,
  result,
  setResult,
  byTimer,
  setByTimer,
  late,
  setLate,
  exitHref,
  back,
}: {
  areaRef: React.RefObject<HTMLDivElement | null>;
  /** Started without full screen, because this browser has none. */
  noFullscreen: boolean;
  state: AttemptState;
  setState: React.Dispatch<React.SetStateAction<AttemptState | null>>;
  pageId: string;
  clock: ServerClock;
  phase: Phase;
  setPhase: (p: Phase) => void;
  answers: Record<string, Answer>;
  setAnswers: React.Dispatch<React.SetStateAction<Record<string, Answer>>>;
  live: boolean;
  preview: (Preview & { state: AttemptState }) | null;
  release: "after_close" | "on_submit" | "manual";
  result: MyResult | null;
  setResult: (r: MyResult | null) => void;
  byTimer: boolean;
  setByTimer: (b: boolean) => void;
  late: string[];
  setLate: React.Dispatch<React.SetStateAction<string[]>>;
  exitHref: string;
  back: React.ReactNode;
}) {
  const paper = state.paper ?? [];
  const attemptId = state.attempt_id;
  // One question at a time (docs/one-page-builder-design.md §10.3): Previous /
  // Next and a map. Without "go back", earlier questions are locked (the
  // database refuses them too), and the map only shows where they are.
  const oneAtATime = Boolean(state.one_at_a_time) && paper.length > 0;
  // Shared passages (K5): each shown once, before its run of questions.
  const breaks = useMemo(() => {
    const all = state.paper ?? [];
    return passageBreaks(all.map((q) => q.question_id), Object.fromEntries(all.map((q) => [q.question_id, q.passage])));
  }, [state.paper]);
  const canGoBack = state.allow_back !== false;
  const [furthest, setFurthest] = useState(() => Math.min(Math.max(1, state.furthest_position ?? 1), Math.max(1, paper.length)));
  const [position, setPosition] = useState(furthest);
  const sheets = allowedSheets(state.reference_sheet_ids);
  const calculator = state.calculator === "basic" || state.calculator === "scientific" ? state.calculator : "off";
  const [now, setNow] = useState(() => performance.now());
  const [away, setAway] = useState(false);
  const [notice, setNotice] = useState(false);
  const [grace, setGrace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failingSince, setFailingSince] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Their sign-in ended (signed out everywhere, or it ran out). "asking": the sign-in box is open; "later": they closed it.
  const [signedOut, setSignedOut] = useState<"asking" | "later" | null>(null);
  const who = useWho(live);
  const [submitting, setSubmitting] = useState(false);
  const [unsupported, setUnsupported] = useState(noFullscreen);
  const [confirming, setConfirming] = useState(false);

  const panelOpenRef = useRef(false);
  const awayRef = useRef(false);
  // Choosing a file for an answer isn't leaving, for up to 2 minutes; if full
  // screen ended meanwhile, they come back to it with nothing reported.
  const picking = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Choosing a file: the questions are covered until its window closes. */
  const [choosing, setChoosing] = useState(false);
  const choosingSince = useRef<number | null>(null);
  // Full screen closed by something of ours (a file's window, or Esc on our own panel): not a departure.
  const quietRef = useRef(false);
  const [quiet, setQuiet] = useState<"file" | "panel" | null>(null);
  // Esc pressed with one of our panels open: some browsers close the panel first.
  const panelEsc = useRef(-Infinity);
  const departRef = useRef<(reason: string, keepalive?: boolean, appId?: string) => void>(() => {});
  const [uploading, setUploading] = useState<ReadonlySet<string>>(new Set());
  const copyLogged = useRef(new Set<string>());
  const queue = useRef(new Map<string, Answer>());
  // When each was given, by the server's clock.
  const givenAt = useRef(new Map<string, string>());
  // For the blocked page: what the server has (null: not heard yet), and which answers it doesn't.
  const [have, setHave] = useState<number | null>(null);
  const [unsaved, setUnsaved] = useState("");
  const [held, setHeld] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Number questions (and whether they ask for a unit): they save as typed
  // numbers. Kept when the paper goes, for answers still on their way.
  const numberQuestions = useRef(new Map<string, boolean>());
  useEffect(() => {
    for (const q of state.paper ?? []) if (q.answer_type === "number") numberQuestions.current.set(q.question_id, Boolean(q.asks_unit));
  }, [state.paper]);
  const flushing = useRef<Promise<void> | null>(null);
  // The last save didn't get through: closing the page would lose what waits.
  const failing = useRef(false);
  // Told when a save doesn't get through (Submit waits for the answers, but not forever).
  const onFailure = useRef<((why: string) => void) | null>(null);
  // The server refused an answer, and the student has been told: the next Submit goes without it.
  const toldRefused = useRef(false);
  const submittedRef = useRef(false);
  const unsupportedRef = useRef(noFullscreen);
  // Events go out one at a time, in order: the database decides whether a
  // "left" is excused from the order of reference_opened, reference_closed,
  // left and returned.
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());
  const graceActiveRef = useRef(false);
  const closePendingRef = useRef(false);
  const [deadlineAt, setDeadlineAt] = useState(state.deadline_at);
  const deadlineRef = useRef(state.deadline_at);
  /** It only ever moves later. */
  const heardDeadline = useCallback((at: string) => {
    if (Date.parse(at) <= Date.parse(deadlineRef.current)) return;
    deadlineRef.current = at;
    setDeadlineAt(at);
  }, []);
  const [pausedAt, setPausedAt] = useState<string | null>(state.paused_at ?? null);
  // The server's time is performance.now() plus this: setting the computer's
  // clock doesn't move it. It may stand still while the computer sleeps, so
  // the page asks the server again as soon as it wakes.
  const [clockOffsetMs, setClockOffsetMs] = useState(clock.offset);
  const clockRef = useRef(clock);
  const setClock = useCallback((next: ServerClock) => {
    clockRef.current = next;
    setClockOffsetMs(next.offset);
  }, []);
  // The newest the server has said about a pause and the lock, by its own clock.
  const lastNews = useRef<SittingNews>({ at: Date.parse(state.server_now), paused: Boolean(state.paused_at), locked: Boolean(state.locked_at) });
  const beatNow = useRef<() => void>(() => {});
  const isNews = useCallback((r: { server_now: string; paused_at?: string | null; locked_at?: string | null }) => {
    const next = { at: Date.parse(r.server_now), paused: Boolean(r.paused_at), locked: Boolean(r.locked_at) };
    const { news, ask } = newerNews(lastNews.current, next);
    if (news) lastNews.current = next;
    if (ask) beatNow.current();
    return news;
  }, []);
  // Leaving locks. Turned on while they work, the server locks and this page follows.
  const [lockOn, setLockOn] = useState(Boolean(state.lock_on_leave) || Boolean(state.locked_at));
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  /** The one 5-second return: when it ends, while it runs. */
  const [slip, setSlip] = useState<number | null>(null);
  const slipRef = useRef<{ reason: string; end: ReturnType<typeof setTimeout>; tell: ReturnType<typeof setTimeout> | null } | null>(null);
  const slipUsed = useRef(Boolean(state.slip_used));
  // Departures the server doesn't have yet: until it does, "not locked" from it is old news.
  const untold = useRef(0);
  const toldAt = useRef(0);
  const lastReason = useRef("tab_hidden");
  const pausedRef = useRef(false);
  const onPageRef = useRef(false);
  const comeBackRef = useRef<() => void>(() => {});
  // The Mac app says they're elsewhere: only it, or a key or click here, says they're back.
  const appAway = useRef<{ reason: string; id: string } | null>(null);
  // Asking the Mac for its lock: its window may go full screen and lose the focus. No questions show meanwhile.
  const askingLock = useRef(false);
  // The page is closing (or reloading): it hasn't come back, whatever it still manages to say.
  const closingRef = useRef(false);
  const lockOnRef = useRef(lockOn);
  useEffect(() => {
    lockOnRef.current = lockOn;
  }, [lockOn]);
  // Opened again after being let in: what was asked before then is old news too.
  const openedAt = useRef(0);
  // The questions' order, for "question 4 didn't save" once the paper is gone.
  const [order, setOrder] = useState<string[]>([]);
  if (order.length === 0 && paper.length > 0) setOrder(paper.map((q) => q.question_id));
  const [letInBusy, setLetInBusy] = useState(false);
  const [letInError, setLetInError] = useState<string | null>(null);
  // Ended by the teacher (Submit for student) or the timer while the page was
  // open: nothing left to save; show the result.
  // It ended with these still waiting: the last page says so, unless the server has them after all.
  const lateAnswers = useRef(new Map<string, Answer>());
  const [lateChecked, setLateChecked] = useState(false);
  const tooLate = useCallback(
    (waiting: [string, Answer][]) => {
      if (waiting.length === 0) return;
      for (const [id, a] of waiting) lateAnswers.current.set(id, a);
      setLate((before) => [...new Set([...before, ...waiting.map(([id]) => id)])]);
    },
    [setLate],
  );
  const endElsewhere = useCallback(() => {
    tooLate([...queue.current]);
    queue.current.clear();
    setPausedAt(null);
    phaseRef.current = "done";
    setPhase("done");
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [setPhase, tooLate]);
  useEffect(() => {
    unsupportedRef.current = unsupported;
  }, [unsupported]);

  /** The questions go at once, from this page too. */
  const lockHere = useCallback(() => {
    if (phaseRef.current === "done") return;
    if (slipRef.current) {
      clearTimeout(slipRef.current.end);
      if (slipRef.current.tell) clearTimeout(slipRef.current.tell);
    }
    slipRef.current = null;
    phaseRef.current = "locked";
    setLockOn(true);
    setSlip(null);
    setHave(null);
    setConfirming(false);
    setNotice(false);
    setAway(false);
    setGrace(false);
    quietRef.current = false;
    setQuiet(null);
    setLetInError(null);
    setState((s) => s && { ...s, questions: s.paper?.length ?? s.questions, paper: null });
    setPhase("locked");
  }, [setPhase, setState]);
  /** What the server says about the lock, as of `asked` (when this page asked, or heard: performance.now(), which changing the clock doesn't move). */
  const heardLock = useCallback(
    (lockedAt: string | null | undefined, status: string, asked: number, backAt?: string | null) => {
      if (status !== "in_progress") return;
      const at = phaseRef.current;
      if (lockedAt) {
        if (at === "done" || asked < openedAt.current) return;
        if (at === "locked") {
          // The server has them as away, and they may be right here: say so, or nobody can let them in.
          if (backAt === null && untold.current === 0 && asked > toldAt.current) {
            awayRef.current = true;
            comeBackRef.current();
          }
          return;
        }
        // Back is said once the blocked page is up, if they're here.
        awayRef.current = true;
        lockHere();
      } else if (at === "locked" && untold.current === 0 && asked > toldAt.current) {
        phaseRef.current = "let_in";
        setPhase("let_in");
      }
    },
    [lockHere, setPhase],
  );

  const left = sittingLeftMs(deadlineAt, pausedAt, now, clockOffsetMs);
  const paused = pausedAt !== null;
  const warning = timeWarning(left);
  const counts = paperCounts(
    paper.map((q) => ({
      choice_id: answers[q.question_id]?.choice ?? null,
      typed_answer: typedPlain(answers[q.question_id]),
      choice_ids: answers[q.question_id]?.ticks ?? null,
      blank_answers: answers[q.question_id]?.fills ?? null,
      given: answers[q.question_id]?.given ?? null,
      flagged: answers[q.question_id]?.flagged ?? false,
    })),
  );
  const short = shortAnswers(
    paper.flatMap((q, i) => {
      const given = answers[q.question_id]?.given;
      return q.answer_type === "written" && given && "text" in given ? [{ number: i + 1, words: countWords(given.text), min: writtenAsk(q.ask).min }] : [];
    }),
  );
  const event = useCallback(
    (kind: EventKind, detail: Record<string, unknown> = {}, keepalive = false) => {
      if (!live) return;
      if (lockOn && !keepalive && (kind === "left" || kind === "returned" || kind === "not_back")) {
        // The teacher can't let in someone the server doesn't know has left.
        untold.current += 1;
        chainRef.current = chainRef.current
          .then(() => deliverEvent(attemptId, kind, detail, () => setSignedOut((s) => s ?? "asking")))
          .then(() => {
            untold.current -= 1;
            toldAt.current = performance.now();
            if (typeof detail.app_id === "string") departureReported(detail.app_id);
            if (untold.current === 0 && phaseRef.current === "locked") beatNow.current();
          });
        return;
      }
      // A closing page can't wait its turn.
      if (keepalive) void sendEvent(attemptId, kind, detail, true);
      else chainRef.current = chainRef.current.then(() => sendEvent(attemptId, kind, detail));
    },
    [live, attemptId, lockOn],
  );

  // "Reference closed" waits until a full-screen exit that started around the
  // same time (Esc closes the panel and leaves full screen) is settled, so the
  // database sees the left while the sheet still counts as open.
  const flushReferenceClosed = useCallback(() => {
    if (closePendingRef.current && !graceActiveRef.current) {
      closePendingRef.current = false;
      event("reference_closed");
    }
  }, [event]);
  function referenceClosed() {
    closePendingRef.current = true;
    setTimeout(flushReferenceClosed, 500);
  }

  /** By the newest heard, the time isn't up: they were given more, or paused. */
  const goesOn = useCallback(
    () => lastNews.current.paused || sittingLeftMs(deadlineRef.current, null, performance.now(), clockRef.current.offset) > 0,
    [],
  );
  // At the end, handing in waits for the last answers: this ends the wait.
  const stopWaiting = useRef<(() => void) | null>(null);

  // Signs of life for the teacher's live view, and the server's clock and
  // deadline (which a teacher may extend).
  const beatsSent = useRef(0);
  const beatHeard = useRef(0);
  /** Slept, or shown again: the time left may be wrong until this beat, or a later one, is answered. */
  const askFrom = useRef(0);
  /** `wait`: how long for the reply; "patiently": as long as it takes, when only the server can say what's next. */
  const beat = useCallback(async (wait?: number | "patiently"): Promise<Awaited<ReturnType<typeof sendBeat>>> => {
    const n = ++beatsSent.current;
    const asked = performance.now();
    const r = await (wait === "patiently" ? sendPatiently((o) => sendBeat(attemptId, o)) : sendBeat(attemptId, wait ? { giveUpMs: wait } : undefined));
    // An older one, overtaken (or held up while the computer slept), says nothing new.
    if (!r.ok || n < Math.max(beatHeard.current, askFrom.current)) return r;
    beatHeard.current = n;
    setClock(heardTime(clockRef.current, r.value.server_now, asked, performance.now()));
    setNow(performance.now());
    heardDeadline(r.value.deadline_at);
    if (isNews(r.value)) {
      setPausedAt(r.value.paused_at ?? null);
      heardLock(r.value.locked_at, r.value.status, asked, r.value.back_at);
      if (phaseRef.current === "locked") setHave(r.value.answered);
    }
    if (r.value.status !== "in_progress" && !submittedRef.current) endElsewhere();
    return r;
  }, [attemptId, endElsewhere, heardDeadline, heardLock, isNews, setClock]);
  useEffect(() => {
    if (!live || phase === "done") return;
    beatNow.current = () => void beat();
    // Waiting to be let in: sooner, in case the live message doesn't arrive.
    const t = setInterval(() => void beat(GIVE_UP_MS), phase === "locked" ? HEARTBEAT_MS / 4 : HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [live, phase, beat]);

  // The teacher's controls, at once: this attempt's private channel (only
  // this student may listen). The heartbeat above catches anything missed.
  const over = phase === "done";
  useEffect(() => {
    if (!live || over) return;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel(`attempt:${attemptId}`, { config: { private: true } })
        .on("broadcast", { event: "attempt" }, ({ payload }) => {
          const p = payload as { status: string; deadline_at: string; paused_at: string | null; locked_at?: string | null; server_at: string };
          // It may have waited while the computer slept: the server's time is never earlier than this.
          setClock({ ...clockRef.current, offset: Math.max(clockRef.current.offset, clockOffset(p.server_at, performance.now())) });
          heardDeadline(p.deadline_at);
          if (isNews({ ...p, server_now: p.server_at })) {
            setPausedAt(p.paused_at);
            heardLock(p.locked_at, p.status, performance.now());
          }
          if (p.status !== "in_progress" && !submittedRef.current) endElsewhere();
        })
        .subscribe();
    })();
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [live, over, attemptId, endElsewhere, heardDeadline, heardLock, isNews, setClock]);

  // The clock.
  useEffect(() => {
    if (phase === "done") return;
    let last = { steady: performance.now(), computer: Date.now(), asked: 0 };
    const tick = () => {
      const steady = performance.now(), computer = Date.now();
      if (woke(last, { steady, computer })) {
        askFrom.current = beatsSent.current + 1;
        clockRef.current = { ...clockRef.current, within: Infinity };
      }
      last = { ...last, steady, computer };
      if (live && askFrom.current > beatHeard.current && Math.abs(steady - last.asked) >= ASK_AGAIN_MS) {
        last.asked = steady;
        void beat();
      }
      setNow(steady);
      setUnsaved([...queue.current.keys()].join(","));
    };
    // Shown again, or brought back: the same, without waiting to notice.
    const shown = () => {
      if (document.hidden) return;
      askFrom.current = beatsSent.current + 1;
      tick();
    };
    const t = setInterval(tick, 500);
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pageshow", shown);
    window.addEventListener("online", shown);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pageshow", shown);
      window.removeEventListener("online", shown);
    };
  }, [phase, live, beat]);

  // Saving: the latest state of each changed question, one at a time, retried
  // until it gets through, whatever stopped it (sendAnswer never throws).
  const saveOf = useCallback(
    (questionId: string, value: Answer): SittingSave => {
      const about = { attemptId, questionId, flagged: value.flagged, at: givenAt.current.get(questionId) ?? new Date(performance.now() + clockRef.current.offset).toISOString() };
      if (value.given !== undefined) return { ...about, do: "given", given: value.given };
      if (value.fills) return { ...about, do: "blanks", fills: value.fills };
      if (value.ticks) return { ...about, do: "choices", ticks: value.ticks };
      const asked = numberQuestions.current.get(questionId);
      if (asked === undefined) return { ...about, do: "choice", choice: value.choice };
      const reading = value.typed ? readAnswer(value.typed, asked) : null;
      return { ...about, do: "number", typed: reading?.plain ?? null, unit: reading?.unit ?? null };
    },
    [attemptId],
  );
  const flush = useCallback((): Promise<void> => {
    if (!live) return Promise.resolve();
    if (flushing.current) return flushing.current;
    const run = (async () => {
      setSaving(true);
      setHeld(false);
      const waits = new Set<string>();
      // A reply that took too long: the next try waits longer for its own.
      let giveUpMs = GIVE_UP_MS;
      while (queue.current.size > 0) {
        const [questionId, value] = queue.current.entries().next().value as [string, Answer];
        const sentAt = performance.now();
        const r = await sendAnswer(saveOf(questionId, value), { giveUpMs });
        if (!r.ok && r.error === NO_ANSWER && performance.now() - sentAt >= giveUpMs) giveUpMs = Math.min(2 * giveUpMs, LONGEST_MS);
        if (r.ok) {
          setFailingSince(null);
          setSignedOut(null);
          failing.current = false;
          // Refused for a pause or a lock that's over by now: it goes again.
          const stopped = !r.value.saved && r.value.status === "in_progress" && (r.value.paused_at ? "paused" : r.value.locked_at ? "locked" : null);
          if (stopped && !isNews(r.value) && !lastNews.current[stopped]) continue;
          if (!r.value.saved && r.value.status === "in_progress" && r.value.paused_at) {
            // Paused: keep the answer and send it after Resume.
            setPausedAt(r.value.paused_at);
            break;
          }
          if (!r.value.saved && r.value.status === "in_progress" && r.value.locked_at) {
            // Given after they left (the page hadn't heard yet), or a change to a saved one that came too
            // late: kept, and sent once they're let back in. The others may still go.
            setHeld(true);
            heardLock(r.value.locked_at, r.value.status, performance.now());
            waits.add(questionId);
            const latest = queue.current.get(questionId)!;
            queue.current.delete(questionId);
            queue.current.set(questionId, latest);
            if ([...queue.current.keys()].every((id) => waits.has(id))) break;
            continue;
          }
          if (queue.current.get(questionId) === value) queue.current.delete(questionId);
          if (!r.value.saved || r.value.status !== "in_progress") {
            tooLate([...(r.value.saved ? [] : [[questionId, value] as [string, Answer]]), ...queue.current]);
            queue.current.clear();
            break;
          }
        } else {
          setFailingSince((f) => f ?? performance.now());
          failing.current = true;
          if (r.error === SIGNED_OUT) setSignedOut((s) => s ?? "asking");
          else if (r.error !== NO_ANSWER) setSignedOut(null);
          onFailure.current?.(r.error);
          // To the back of the line, so one that's refused doesn't hold up the others.
          const newest = queue.current.get(questionId);
          if (newest) {
            queue.current.delete(questionId);
            queue.current.set(questionId, newest);
          }
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }
      setSaving(false);
      flushing.current = null;
      if (phaseRef.current === "locked") beatNow.current();
    })();
    flushing.current = run;
    return run;
  }, [live, saveOf, tooLate, heardLock, isNews]);

  // Resumed: send what waited.
  useEffect(() => {
    if (!paused && phase !== "let_in" && queue.current.size > 0) void flush();
  }, [paused, phase, flush]);

  /** A typed blank changed (a dropdown alone saves at once). */
  function typedChange(questionId: string, before: string[], next: string[]) {
    const layout = paper.find((q) => q.question_id === questionId)?.blanks ?? [];
    return next.some((v, i) => v !== before[i] && layout[i]?.kind !== "dropdown" && layout[i]?.kind !== "bank");
  }

  function change(questionId: string, next: Answer) {
    const before = answers[questionId];
    setAnswers((a) => ({ ...a, [questionId]: next }));
    queue.current.set(questionId, next);
    givenAt.current.set(questionId, new Date(performance.now() + clockRef.current.offset).toISOString());
    // Typing saves a moment after the last key (the queue keeps the latest);
    // a choice or a flag saves at once.
    const typing =
      (next.typed && before?.typed && next.typed !== before.typed) ||
      (next.given !== before?.given && !(next.given && "done" in next.given) && !(before?.given && "done" in before.given)) ||
      // A typed blank: a dropdown saves at once.
      (next.fills && before?.fills && next.fills !== before.fills && typedChange(questionId, before.fills, next.fills));
    if (typing && next.flagged === before?.flagged) {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      // Not saved yet: say so until it is.
      if (live) setSaving(true);
      typingTimer.current = setTimeout(() => {
        typingTimer.current = null;
        void flush();
      }, 600);
      return;
    }
    void flush();
  }

  /** The file's window has closed (or they've gone elsewhere from it). */
  const chosen = useCallback(() => {
    if (choosingSince.current === null) return;
    event("file_closed", { seconds: Math.round((performance.now() - choosingSince.current) / 1000) });
    choosingSince.current = null;
    setChoosing(false);
    // A moment more: full screen can end just after.
    if (picking.current) clearTimeout(picking.current);
    picking.current = setTimeout(() => (picking.current = null), 1500);
  }, [event]);
  useEffect(() => {
    if (!choosing) return;
    // Chosen, or cancelled. (Or the cover's own button, where the browser says neither.)
    const done = (e: Event) => {
      if (e.target instanceof HTMLInputElement && e.target.type === "file") chosen();
    };
    const kinds = ["change", "cancel"];
    for (const k of kinds) document.addEventListener(k, done, true);
    window.addEventListener("focus", chosen);
    return () => {
      for (const k of kinds) document.removeEventListener(k, done, true);
      window.removeEventListener("focus", chosen);
    };
  }, [choosing, chosen]);

  const files: SittingFiles = {
    attemptId: live ? attemptId : null,
    onPick: () => {
      if (picking.current) clearTimeout(picking.current);
      if (choosingSince.current === null) event("file_opened");
      choosingSince.current = performance.now();
      setChoosing(true);
      setConfirming(false);
      picking.current = setTimeout(() => {
        chosen();
        picking.current = null;
        if (!document.hasFocus()) departRef.current("window_blur");
      }, 120_000);
    },
    onBusy: (id, busy) =>
      setUploading((now) => {
        const next = new Set(now);
        if (busy) next.add(id);
        else next.delete(id);
        return next;
      }),
  };

  /** One at a time: show question `n` (1-based). Moving on is recorded after the answers so far have saved. */
  function goTo(n: number) {
    if (n < 1 || n > paper.length || (!canGoBack && n < position)) return;
    setPosition(n);
    if (n <= furthest) return;
    setFurthest(n);
    if (live) void flush().then(() => reachQuestion(attemptId, n)).catch(() => {});
  }

  const finish = useCallback(
    async (timer: boolean) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      if (!live) {
        setByTimer(timer);
        phaseRef.current = "done";
        setPhase("done");
        setSubmitting(false);
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
        return;
      }
      // Every answer first. If they can't get through, nothing is handed in:
      // the student is told, and the saving goes on. When the time is up there's
      // nothing to go back to: the server takes no answer more than 10 seconds
      // after the end, so past that it hands in without the ones still waiting,
      // and keeps trying until the server answers.
      const failed = new Promise<string>((resolve) => (onFailure.current = resolve));
      const waitedFrom = performance.now();
      const enough = new Promise<void>((resolve) => {
        if (!timer) return;
        stopWaiting.current = resolve;
        setTimeout(resolve, GIVE_UP_MS);
      });
      const why = await Promise.race([flush(), timer ? enough : failed]);
      onFailure.current = null;
      stopWaiting.current = null;
      if (why) {
        const refused = !worthRetrying(why);
        if (!refused || !toldRefused.current) {
          toldRefused.current = refused;
          submittedRef.current = false;
          setSubmitting(false);
          // The sign-in box says it all.
          if (why === SIGNED_OUT) return setSignedOut("asking");
          setSubmitError(
            refused
              ? `Not submitted yet: one of your answers can’t be saved. ${why} You can change it, or submit again without it.`
              : "Not submitted yet: your last answers haven’t saved. Check your connection. We’ll keep trying to save them; when it says Saved, submit again.",
          );
          return;
        }
      }
      // For time, only while it's up: the teacher may have added some, or paused, since the server said so.
      let justSaid = performance.now() - waitedFrom < 1000;
      const patient = () =>
        sendPatiently(async (o) => {
          if (!justSaid) {
            const asked = goesOn() ? null : await beat("patiently");
            if (asked && !asked.ok) return asked;
            if (!asked || goesOn() || !serverSaysTimeUp(asked.value)) return { ok: false as const, error: MORE_TIME };
          }
          justSaid = false;
          return sendSubmit(attemptId, o);
        });
      let r: Awaited<ReturnType<typeof sendSubmit>>;
      if (timer) r = await patient();
      else {
        // They're told when it takes too long, and a later reply still brings them to their result.
        const sent = sendSubmit(attemptId, { giveUpMs: LONGEST_MS });
        r = await Promise.race([sent, new Promise<typeof r>((resolve) => setTimeout(() => resolve({ ok: false, error: NO_ANSWER }), GIVE_UP_MS))]);
        if (!r.ok && r.error === NO_ANSWER)
          void sent.then((later) => {
            if (!later.ok || later.value.status === "in_progress" || phaseRef.current === "done") return;
            setResult(later.value);
            endElsewhere();
          });
      }
      while (timer && !r.ok && r.error !== MORE_TIME) {
        if (r.error === SIGNED_OUT) setSignedOut((s) => s ?? "asking");
        await new Promise((resolve) => setTimeout(resolve, 3000));
        r = await patient();
      }
      // Locked out, only the clock can hand it in, and the server's may be a moment behind this one.
      for (let n = 0; timer && phaseRef.current === "locked" && n < 10 && (r.ok ? r.value.status === "in_progress" : r.error !== MORE_TIME); n++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        r = await patient();
      }
      if (timer && r.ok && r.value.status !== "in_progress") {
        tooLate([...queue.current]);
        queue.current.clear();
      }
      if (!r.ok || r.value.status === "in_progress") {
        // In progress still: the teacher paused it just now.
        submittedRef.current = false;
        setSubmitting(false);
        if (!r.ok && r.error === SIGNED_OUT) return setSignedOut("asking");
        if (!r.ok && r.error === MORE_TIME) return;
        // Left as they submitted: they're locked out, and submit again once back.
        if (r.ok && phaseRef.current !== "paper") return;
        setSubmitError(r.ok ? "Your teacher paused your test. You can submit after they resume it." : r.error);
        return;
      }
      setSignedOut(null);
      setResult(r.value);
      setByTimer(timer || r.value.status === "submitted_by_timer");
      phaseRef.current = "done";
      setPhase("done");
      setSubmitting(false);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    },
    [live, attemptId, beat, flush, goesOn, setPhase, setResult, setByTimer, tooLate, endElsewhere],
  );

  // Auto-submit at 0:00 (never while paused: the clock is stopped), once the
  // server says the time is up too. Until it answers, nothing more is
  // answered and nothing is handed in; if there's time after all, they go on.
  const timeUp = phase !== "done" && left === 0 && !paused;
  const busy = submitting || (live && timeUp);
  useEffect(() => {
    if (!timeUp) return;
    if (!live) {
      const t = setTimeout(() => void finish(true), 0);
      return () => clearTimeout(t);
    }
    let gone = false;
    void (async () => {
      while (!gone) {
        // Their own Submit is on its way: that may be the end of it.
        if (!submittedRef.current) {
          const r = await beat("patiently");
          if (gone) return;
          // A held-up reply may be from before they were given more time, or paused.
          const old = r.ok && r.value.status === "in_progress" && Date.parse(r.value.server_now) < lastNews.current.at;
          if (r.ok && !old && serverSaysTimeUp(r.value)) await finish(true);
          else if (!r.ok && r.error === SIGNED_OUT) setSignedOut((s) => s ?? "asking");
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    })();
    return () => {
      gone = true;
      if (goesOn()) stopWaiting.current?.();
    };
  }, [timeUp, live, finish, beat, goesOn]);

  // An attempt already over (e.g. reopened after the timer closed it): show the result.
  useEffect(() => {
    if (phase === "done" && live && !result) {
      submittedRef.current = true;
      let gone = false;
      void (async () => {
        const ask = () => sendPatiently((o) => sendSubmit(attemptId, o));
        let r = await ask();
        while (!r.ok && !gone) {
          if (r.error === SIGNED_OUT) setSignedOut((s) => s ?? "asking");
          await new Promise((resolve) => setTimeout(resolve, 3000));
          r = await ask();
        }
        if (!r.ok) return;
        setSignedOut(null);
        setResult(r.value);
        setByTimer(r.value.status === "submitted_by_timer");
      })();
      return () => {
        gone = true;
      };
    }
  }, [phase, live, result, attemptId, setResult, setByTimer]);

  // An answer whose reply never came may be saved all the same: the last page
  // warns only about the ones the server doesn't have, or when it can't say.
  const ended = phase === "done" && result !== null;
  useEffect(() => {
    if (!live || !ended || late.length === 0) return;
    let gone = false;
    const say = setTimeout(() => setLateChecked(true), 30_000);
    const answers = late.flatMap((id) => (lateAnswers.current.has(id) ? [saveOf(id, lateAnswers.current.get(id)!)] : []));
    void sendPatiently((o) => sendKept(attemptId, answers, o)).then((r) => {
      if (gone) return;
      clearTimeout(say);
      setLateChecked(true);
      if (r.ok && r.value.length > 0) setLate((before) => before.filter((id) => !r.value.includes(id)));
    });
    return () => {
      gone = true;
      clearTimeout(say);
    };
  }, [live, ended, late, attemptId, saveOf, setLate]);

  // Departures: leaving full screen, switching tabs or windows, closing the page.
  const watching = phase === "paper";
  useEffect(() => {
    if (!watching || lockOn) return;
    const depart = (reason: string, keepalive = false) => {
      // The browser's own window for choosing a file: they asked for it here.
      if (picking.current && reason !== "page_left" && reason !== "tab_hidden") {
        if (reason === "fullscreen_exit") {
          quietRef.current = true;
          setQuiet("file");
          awayRef.current = true;
          setAway(true);
          setConfirming(false);
        }
        return;
      }
      chosen();
      if (awayRef.current && !quietRef.current && reason !== "page_left") return;
      quietRef.current = false;
      setQuiet(null);
      awayRef.current = true;
      setAway(true);
      setConfirming(false);
      event("left", { reason }, keepalive);
    };
    // The 5-second grace (reference panel open): the "left" goes out at
    // once; the database excuses it if "returned" follows within 5 seconds.
    const comeBack = () => {
      if (!awayRef.current) return;
      if (!document.fullscreenElement && !unsupportedRef.current) return;
      awayRef.current = false;
      setAway(false);
      if (quietRef.current) {
        quietRef.current = false;
        setQuiet(null);
        return;
      }
      setNotice(true);
      event("returned");
    };
    const g = createFullscreenGrace({
      onStart: () => {
        graceActiveRef.current = true;
        setGrace(true);
        setConfirming(false);
        event("left", { reason: "fullscreen_exit", reference_panel: true });
      },
      onExcused: (awayMs) => {
        graceActiveRef.current = false;
        setGrace(false);
        event("returned", { away_ms: Math.round(awayMs) });
        flushReferenceClosed();
      },
      onVoid: (cause) => {
        graceActiveRef.current = false;
        setGrace(false);
        // The "left" was already sent (one departure, whatever ended the
        // grace); now they're away until they return.
        void cause;
        awayRef.current = true;
        setAway(true);
        flushReferenceClosed();
      },
    });
    const onVisibility = () => (document.hidden ? g.disturbed("tab_hidden") || depart("tab_hidden") : comeBack());
    const embedFocus = createEmbedFocus({ onLeave: () => void (g.disturbed("window_blur") || depart("window_blur")), onBack: () => comeBack() });
    const onBlur = embedFocus.blurred;
    departRef.current = depart;
    const onFocus = () => {
      embedFocus.focused();
      comeBack();
    };
    const onFullscreen = () => {
      if (document.fullscreenElement) {
        if (!g.returned()) comeBack();
      } else if (!g.exit(panelOpenRef.current)) {
        depart("fullscreen_exit");
      }
    };
    const onPageHide = () => {
      // Answers still waiting (typed in the last moment, or not through yet): one more try that outlives the page.
      if (live) for (const [id, value] of queue.current) void sendAnswer(saveOf(id, value), { keepalive: true });
      if (!g.disturbed("page_left")) depart("page_left", true);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (live && failing.current && queue.current.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("pagehide", onPageHide);
      g.dispose();
      embedFocus.dispose();
      setGrace(false);
    };
  }, [watching, lockOn, event, flushReferenceClosed, live, saveOf, chosen]);

  // The same where leaving locks: from the moment the attempt is open until
  // it's over, so also while they wait, to know whether they're on the page.
  useEffect(() => {
    if (!lockOn || phase === "done" || phase === "rules" || phase === "opening") return;
    const needsFull = () => phaseRef.current === "paper" && !unsupportedRef.current;
    const here = () => !document.hidden && document.hasFocus() && (!needsFull() || document.fullscreenElement !== null);
    const endSlip = () => {
      if (!slipRef.current) return;
      clearTimeout(slipRef.current.end);
      if (slipRef.current.tell) clearTimeout(slipRef.current.tell);
      slipRef.current = null;
      setSlip(null);
    };
    const depart = (why: string, keepalive = false, appId?: string) => {
      if (phaseRef.current === "done") return;
      // Not on screen at all: that was no pop-up.
      const reason = isSlip(why) && document.hidden ? "tab_hidden" : why;
      const detail: Record<string, unknown> = { reason, ...(appId ? { app_id: appId } : {}) };
      if (askingLock.current && !appId && reason !== "page_left") return;
      // The browser's own window for choosing a file: they asked for it here. It never hides the page.
      if (picking.current && isSlip(reason) && !appId) {
        if (reason === "fullscreen_exit") {
          quietRef.current = true;
          setQuiet("file");
          setAway(true);
          setConfirming(false);
        }
        return;
      }
      if (!appId || appAway.current?.id === appId) chosen();
      if (phaseRef.current === "locked") {
        if (awayRef.current && reason !== "page_left" && !appId) return;
        // Something the app saw earlier (not away now) doesn't send them away again.
        const awayNow = !appId || appAway.current?.id === appId;
        if (awayNow) awayRef.current = true;
        event("left", appId && awayNow ? { ...detail, away: true } : detail, keepalive);
        return;
      }
      // Their teacher's pause covers the questions: only closing the page counts.
      if (pausedRef.current && reason !== "page_left") {
        // Said and done: it isn't kept for later, when it would count.
        if (appId) departureReported(appId);
        return;
      }
      // Esc on one of our own panels closes full screen too: they go back to it, and it's only logged.
      if (reason === "fullscreen_exit" && !appId && !slipRef.current && document.hasFocus() && (document.querySelector(OWN_PANEL) || performance.now() - panelEsc.current < PANEL_ESC_MS)) {
        quietRef.current = true;
        setQuiet("panel");
        setAway(true);
        setConfirming(false);
        event("panel_esc");
        return;
      }
      if (quietRef.current) {
        quietRef.current = false;
        setQuiet(null);
        setAway(false);
      }
      if (slipRef.current) {
        // Full screen closing and the window losing focus are one departure.
        if (isSlip(reason) && !appId) return;
        const untoldSlip = slipRef.current.tell !== null;
        endSlip();
        // Never sent: it was this departure from the start. And the app's word for it doesn't use up the one return.
        if (untoldSlip || appId) slipUsed.current = false;
      } else if (isSlip(reason) && !appId && !slipUsed.current) {
        slipUsed.current = true;
        awayRef.current = true;
        lastReason.current = reason;
        setConfirming(false);
        setSlip(performance.now() + SLIP_MS);
        slipRef.current = {
          reason,
          // A tab switch loses the focus first: a moment, to see which it was.
          tell: setTimeout(() => {
            if (slipRef.current) slipRef.current.tell = null;
            event("left", { reason });
          }, 150),
          end: setTimeout(() => {
            event("not_back");
            lockHere();
          }, SLIP_MS),
        };
        return;
      }
      awayRef.current = true;
      // A page closing with an earlier departure still unsent didn't just reload.
      event("left", untold.current > 0 && reason === "page_left" ? { reason: lastReason.current } : detail, keepalive);
      lastReason.current = reason;
      if (typingTimer.current) {
        clearTimeout(typingTimer.current);
        typingTimer.current = null;
      }
      if (queue.current.size > 0) void flush();
      lockHere();
    };
    const comeBack = (shown = false) => {
      if (closingRef.current) return;
      if (quietRef.current) {
        if (!here()) return;
        quietRef.current = false;
        setQuiet(null);
        setAway(false);
        return;
      }
      if (appAway.current) return;
      // Back in this tab, the browser may keep the keyboard in its own address bar.
      if (!awayRef.current || !(here() || (shown && phaseRef.current === "locked"))) return;
      awayRef.current = false;
      if (slipRef.current) {
        const { reason, tell } = slipRef.current;
        endSlip();
        // Back before it was even sent: it still counts as the one return.
        if (tell !== null) event("left", { reason });
      }
      event("returned");
    };
    const onVisibility = () => (document.hidden ? depart("tab_hidden") : comeBack(true));
    const embedFocus = createEmbedFocus({ onLeave: () => depart("window_blur"), onBack: () => comeBack() });
    departRef.current = depart;
    comeBackRef.current = comeBack;
    const onFocus = () => {
      embedFocus.focused();
      comeBack();
    };
    // Their own key or click: they're here, whatever the app last said.
    const onTouch = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key === "Escape" && document.querySelector(OWN_PANEL)) panelEsc.current = performance.now();
      if (!appAway.current) return;
      appAway.current = null;
      comeBack();
    };
    const onFullscreen = () => {
      if (document.fullscreenElement) comeBack();
      else if (needsFull()) depart("fullscreen_exit");
    };
    const onPageHide = () => {
      closingRef.current = true;
      if (live) for (const [id, value] of queue.current) void sendAnswer(saveOf(id, value), { keepalive: true });
      depart("page_left", true);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (live && failing.current && queue.current.size > 0) e.preventDefault();
    };
    const onApp = (e: Event) => {
      const d = (e as CustomEvent<{ type?: string }>).detail;
      if (d?.type === "returned") {
        appAway.current = null;
        return comeBack();
      }
      const left = d?.type === "left" ? readDeparture(d) : null;
      if (!left) return;
      // The lock ending says nothing about where they are.
      if (left.reason !== "lock_ended") appAway.current = { reason: left.reason, id: left.id };
      depart(left.reason, false, left.id);
    };
    // Kept by the browser and shown again (Back): still the same page.
    const onPageShow = (e: PageTransitionEvent) => {
      closingRef.current = false;
      if (e.persisted) comeBack();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", embedFocus.blurred);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("stemwise-lock", onApp);
    window.addEventListener("keydown", onTouch, true);
    window.addEventListener("pointerdown", onTouch, true);
    // In another tab since before it opened: that's leaving, too.
    if ((phase === "gate" || phase === "paper") && document.hidden && !awayRef.current) depart("tab_hidden");
    // The count ended with them on the page (only full screen was missing): they're already back.
    if (phase === "locked") comeBack();
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", embedFocus.blurred);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("stemwise-lock", onApp);
      window.removeEventListener("keydown", onTouch, true);
      window.removeEventListener("pointerdown", onTouch, true);
      embedFocus.dispose();
    };
  }, [lockOn, phase, event, live, saveOf, flush, lockHere, chosen]);

  // Resumed after a pause: gone from the page counts from here; out of full screen, that comes first.
  useEffect(() => {
    pausedRef.current = paused;
    if (paused || !lockOn || phaseRef.current !== "paper") return;
    if (appAway.current) departRef.current(appAway.current.reason, false, appAway.current.id);
    else if (document.hidden) departRef.current("tab_hidden");
    else if (!unsupportedRef.current && !document.fullscreenElement && !slipRef.current && !quietRef.current) {
      phaseRef.current = "gate";
      setPhase("gate");
    }
  }, [paused, lockOn, setPhase]);

  // Gone to another page of the site (Back) without the browser closing this one.
  useEffect(() => {
    onPageRef.current = true;
    return () => {
      onPageRef.current = false;
      setTimeout(() => {
        if (onPageRef.current) return;
        if (slipRef.current) {
          clearTimeout(slipRef.current.end);
          if (slipRef.current.tell) clearTimeout(slipRef.current.tell);
        }
        if (live && lockOnRef.current && phaseRef.current !== "done") void sendEvent(attemptId, "left", { reason: "page_left" }, true);
      }, 0);
    };
  }, [live, attemptId]);

  // In the Mac app: departures from this attempt that the page missed (it
  // reloaded, or the Mac slept), and the Mac unlocked however the attempt ends.
  const startedAt = state.started_at;
  useEffect(() => {
    if (!live || !inMacApp()) return;
    void missedDepartures().then((all) => {
      for (const d of all) {
        // The app goes by the Mac's own clock, which may differ, and gives whole seconds.
        const macBehind = performance.now() + clockRef.current.offset - Date.now();
        const earlier = d.at !== null && d.at + macBehind < Date.parse(startedAt) - 1000;
        if (lockOnRef.current && phaseRef.current !== "done" && !earlier) departRef.current(d.reason, false, d.id);
        else departureReported(d.id);
      }
    });
  }, [live, startedAt]);
  // Where leaving doesn't lock, or it's over, the app's word isn't kept for another day.
  useEffect(() => {
    if (!live) return;
    const forget = (e: Event) => {
      const d = (e as CustomEvent<{ type?: string }>).detail;
      const left = d?.type === "left" ? readDeparture(d) : null;
      if (left && (!lockOnRef.current || phaseRef.current === "done")) departureReported(left.id);
    };
    window.addEventListener("stemwise-lock", forget);
    return () => window.removeEventListener("stemwise-lock", forget);
  }, [live]);
  useEffect(() => {
    if (over && live) void unlockMac();
  }, [over, live]);

  // A screen that goes dark by itself hides the page, and that locks: ask the browser to keep it on.
  useEffect(() => {
    if (!lockOn || over || !live || !("wakeLock" in navigator)) return;
    let held: WakeLockSentinel | null = null;
    let gone = false;
    const hold = async () => {
      if (document.hidden) return;
      const next = await navigator.wakeLock.request("screen").catch(() => null);
      if (gone) void next?.release().catch(() => {});
      else held = next;
    };
    void hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      void held?.release().catch(() => {});
    };
  }, [lockOn, over, live]);

  /** Let back in: full screen (or the Mac's lock) first, then the questions. */
  async function continueTest() {
    setLetInError(null);
    setLetInBusy(true);
    const problem = await intoTest();
    if (problem) {
      setLetInBusy(false);
      return setLetInError(problem);
    }
    const r = live ? await openTestAttempt(attemptId, pageId).catch(() => ({ ok: false as const, error: NO_ANSWER })) : ({ ok: true, value: { ...state, paper: preview!.state.paper } } as const);
    setLetInBusy(false);
    // Left while it opened: locked again already.
    if (phaseRef.current !== "let_in") return;
    if (!r.ok) return setLetInError(r.error);
    const next = r.value;
    if (next.status !== "in_progress") return endElsewhere();
    if (next.locked_at) return lockHere();
    if (live && isNews(next)) setPausedAt(next.paused_at ?? null);
    openedAt.current = performance.now();
    slipUsed.current = Boolean(next.slip_used);
    const size = next.paper?.length ?? 0;
    const reached = Math.min(Math.max(1, next.furthest_position ?? 1, live ? 1 : furthest), Math.max(1, size));
    setFurthest(reached);
    setPosition((p) => (canGoBack ? Math.min(Math.max(1, p > 1 || furthest > 1 ? p : reached), Math.max(1, size)) : reached));
    setState(next);
    // What the server has, with anything still waiting to be sent.
    if (live) setAnswers({ ...answersOf(next), ...Object.fromEntries(queue.current) });
    const without = !document.fullscreenEnabled;
    if (without) setUnsupported(true);
    const ready = without || unsupportedRef.current || document.fullscreenElement !== null;
    phaseRef.current = ready ? "paper" : "gate";
    setPhase(phaseRef.current);
  }

  /** Full screen, or in the Mac app its lock. Null when that's done; otherwise what to say. */
  async function intoTest(): Promise<string | null> {
    if (inMacApp()) {
      if (!live) return null;
      askingLock.current = true;
      const problem = await lockMac();
      askingLock.current = false;
      return problem;
    }
    if (unsupportedRef.current || !document.fullscreenEnabled || document.fullscreenElement) return null;
    try {
      await (areaRef.current ?? document.documentElement).requestFullscreen();
      return null;
    } catch {
      return "Your browser didn't allow full screen. Try again, or use a different browser.";
    }
  }

  // Possible extension activity: elements the app didn't render.
  useEffect(() => {
    if (!watching) return;
    const known = new Set(Array.from(document.body.children));
    const ignore = new Set(["SCRIPT", "STYLE", "LINK", "NEXT-ROUTE-ANNOUNCER", "NEXTJS-PORTAL", "TEMPLATE"]);
    let reported = false;
    const observer = new MutationObserver((mutations) => {
      if (reported) return;
      const tags: string[] = [];
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof Element) || ignore.has(node.tagName)) continue;
          const topLevel = node.parentElement === document.body || node.parentElement === document.documentElement;
          if ((topLevel && !known.has(node)) || node.tagName === "IFRAME" || node.tagName.includes("-")) tags.push(node.tagName.toLowerCase());
        }
      }
      if (tags.length > 0) {
        reported = true;
        event("page_modified", { tags: [...new Set(tags)].slice(0, 5) });
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [watching, event]);

  async function enterFullscreen() {
    if (inMacApp()) {
      const problem = await intoTest();
      if (problem) return setSubmitError(problem);
      setSubmitError(null);
      setUnsupported(true);
      if (phaseRef.current === "gate") setPhase("paper");
      return;
    }
    if (!document.fullscreenEnabled) {
      setUnsupported(true);
      event("fullscreen_unavailable", { userAgent: navigator.userAgent.slice(0, 200) });
      setPhase("paper");
      return;
    }
    if (!document.fullscreenElement) {
      try {
        await (areaRef.current ?? document.documentElement).requestFullscreen();
      } catch {
        setSubmitError("Your browser didn't allow full screen. Try again, or use a different browser.");
        return;
      }
    }
    setSubmitError(null);
    // Left while it opened: locked.
    if (lockOn && phaseRef.current !== "gate") return;
    awayRef.current = false;
    quietRef.current = false;
    setQuiet(null);
    setAway(false);
    setPhase("paper");
  }

  // Copying is blocked (logged once per action).
  function blocked(e: React.SyntheticEvent) {
    if (phase !== "paper") return;
    // Their own typed answer is theirs to move around (and a right click has the spelling suggestions).
    if (e.type !== "dragstart" && e.target instanceof Element && e.target.closest("[data-own-words]")) return;
    e.preventDefault();
    const action = ({ copy: "copy", cut: "cut", contextmenu: "context_menu", dragstart: "drag" } as Record<string, string>)[e.type] ?? e.type;
    if (copyLogged.current.has(action)) return;
    copyLogged.current.add(action);
    event("copy_blocked", { action });
  }

  const kindWord = state.kind === "test" ? "test" : "quiz";

  const pausedCover = paused && phase !== "done" && (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="paused-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-navy p-4"
      data-testid="test-paused"
    >
      <div className="pop-up max-w-md p-6 text-center">
        <h2 id="paused-title" className="text-lg font-semibold text-slate-900">
          Your teacher paused your {kindWord}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Your time is stopped at <span className="font-semibold tabular-nums text-slate-900">{formatClock(left)}</span>, and your
          answers so far are saved. Stay on this page: the {kindWord} continues when your teacher resumes it.
        </p>
      </div>
    </div>
  );
  const signInBox = signedOut === "asking" && <SignInAgain who={who} work={kindWord} clock={phase !== "done"} onSignedIn={() => setSignedOut(null)} onClose={() => setSignedOut("later")} />;

  if (phase === "locked" || phase === "let_in") {
    // Nothing else is drawn, so there's nothing underneath to look at.
    const mine = Object.values(answers);
    return (
      <div data-focus-page="">
        {phase === "locked" ? (
          <LockedOut
            title={state.title}
            kindWord={kindWord}
            answered={live ? (have ?? (mine.length === 0 ? (state.answered ?? 0) : null)) : mine.filter(isAnswered).length}
            unsaved={held || failingSince !== null ? order.flatMap((id, i) => (unsaved.split(",").includes(id) ? [i + 1] : [])) : []}
            held={held}
            questions={state.questions ?? 0}
            left={left}
            onPreviewBack={live ? undefined : () => setPhase("let_in")}
          />
        ) : (
          <LetBackInPage title={state.title} kindWord={kindWord} left={left} busy={letInBusy} error={letInError} onContinue={() => void continueTest()} />
        )}
        {phase === "let_in" && slip !== null && !paused && <SlipCount title={state.title} kindWord={kindWord} until={slip} onReturn={() => void intoTest()} />}
        {signInBox}
        {pausedCover}
      </div>
    );
  }

  return (
    <div
      className="select-none"
      data-focus-page={phase === "done" ? undefined : ""}
      onCopy={blocked}
      onCut={blocked}
      onContextMenu={blocked}
      onDragStart={blocked}
    >
      <div className="mx-auto max-w-4xl space-y-5">
        {phase === "done" ? (
          <Done
            title={state.title}
            byTimer={byTimer}
            late={order.flatMap((id, i) => (late.includes(id) ? [i + 1] : []))}
            lateChecked={lateChecked}
            status={result?.status ?? (state.status === "in_progress" ? null : state.status)}
            result={result}
            release={release}
            live={live}
            photosOf={live ? attemptId : null}
            preview={preview}
            paper={paper}
            answers={answers}
            exitHref={exitHref}
            back={back}
          />
        ) : (
          <>
            {/* The header and its notices stay in view wherever the page is
                scrolled. */}
            <div className="sticky top-0 z-20 space-y-2" data-testid="test-top">
            <header className="page-top focus-bar flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2 sideways:py-1">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate font-semibold text-slate-900">
                  {state.title}
                  {!live && <span className="ml-2 text-xs font-medium">Preview · nothing is saved</span>}
                </p>
                <p className="text-xs text-slate-500" role="status" data-testid="save-status">
                  {saving ? "Saving…" : "Saved"} · {counts.answered} of {paper.length} answered
                  {counts.flagged > 0 && ` · ${counts.flagged} flagged`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-lg border-[1.5px] px-3 py-1.5 font-mono text-lg font-semibold tabular-nums ${
                    paused
                      ? "border-late bg-late text-lateink"
                      : warning === "one"
                        ? "border-white bg-red-700 text-white"
                        : warning === "five"
                          ? "border-late bg-late text-lateink"
                          : "border-white bg-white text-slate-900"
                  }`}
                  aria-label={paused ? "Time left (paused)" : "Time left"}
                  data-testid="test-timer"
                  data-paused={paused || undefined}
                >
                  {formatClock(left)}
                </span>
                {(sheets.length > 0 || calculator !== "off") && (
                  <StudentTools
                    item={`test:${attemptId}`}
                    sheetIds={sheets}
                    calculator={calculator}
                    // The windows are drawn in the test area, not inside the bar.
                    container={areaRef}
                    onOpenChange={(open) => {
                      panelOpenRef.current = open;
                      if (open) event("reference_opened");
                      else referenceClosed();
                    }}
                  />
                )}
                {live && (
                  <QuestionHelp
                    work={{ kind: "test", id: attemptId }}
                    what={kindWord}
                    title={state.title}
                    questions={phase !== "paper" ? [] : (oneAtATime ? paper.slice(position - 1, position) : paper).map((q, i) => ({ id: q.question_id, number: oneAtATime ? position : i + 1 }))}
                    current={() => questionInView(paper)}
                    container={areaRef}
                  />
                )}
                <button
                  type="button"
                  disabled={busy || phase !== "paper" || paused}
                  onClick={() => setConfirming(true)}
                  className={primaryButtonClass}
                  data-testid="submit-test"
                >
                  {busy ? "Submitting…" : "Submit"}
                </button>
              </div>
              <OverPage within />
            </header>

            {warning && phase === "paper" && !paused && (
              <p role="alert" className={`rounded-lg px-4 py-2 text-sm font-medium ${warning === "one" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                {warning === "one" ? "Less than 1 minute left." : "5 minutes left."} Your answers are saved as you go and
                are submitted when time runs out.
              </p>
            )}
            {signedOut && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700" data-testid="signed-out-notice">
                <span>You&rsquo;ve been signed out, so your last answers haven&rsquo;t saved. Don&rsquo;t close this page.</span>
                <button type="button" onClick={() => setSignedOut("asking")} className="font-semibold underline">
                  Sign in
                </button>
              </div>
            )}
            {live && !signedOut && savesFailing(failingSince, now) && (
              <p role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700" data-testid="save-failing">
                Your last answers haven&rsquo;t saved yet. Check your connection; we&rsquo;ll keep trying. Don&rsquo;t close this
                page.
              </p>
            )}
            {notice && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="left-notice">
                <span>You left the {kindWord}. Your teacher has been notified.</span>
                <button type="button" onClick={() => setNotice(false)} className="font-medium underline">
                  OK
                </button>
              </div>
            )}
            {submitError && (
              <p role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
                {submitError}
              </p>
            )}
            </div>

            {phase === "gate" ? (
              <div className="panel p-6 text-center">
                <h2 className="text-lg font-semibold text-slate-900">The {kindWord} opens in full screen</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                  {lockOn
                    ? "You’ve already started, so the clock is running. If you leave, the questions are hidden until your teacher lets you back in."
                    : "You’ve already started, so the clock is running. Stay on this screen until you submit: leaving full screen, switching tabs or opening another window is reported to your teacher."}
                </p>
                {lockOn && !paused && <FullscreenLimit seconds={inMacApp() ? 60 : 30} onOver={() => departRef.current("not_full_screen")} />}
                <button type="button" onClick={() => void enterFullscreen()} className={`${primaryButtonClass} mt-5`} data-testid="enter-fullscreen">
                  Enter full screen
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_12rem]">
                {oneAtATime ? (
                  <div className="space-y-4">
                    {paper[position - 1]?.passage && (
                      <PassageView key={paper[position - 1].passage!.id} html={paper[position - 1].passage!.html} />
                    )}
                    <ol start={position}>
                      {paper.slice(position - 1, position).map((q) => (
                        <QuestionCard
                          key={q.question_id}
                          number={position}
                          question={q}
                          answer={answers[q.question_id] ?? { choice: null, typed: null, flagged: false }}
                          onChange={(next) => change(q.question_id, next)}
                          disabled={busy || paused}
                          saved={!saving}
                          files={files}
                        />
                      ))}
                    </ol>
                    <div className="flex flex-wrap items-center justify-between gap-3" data-testid="one-at-a-time">
                      {canGoBack ? (
                        <button
                          type="button"
                          onClick={() => goTo(position - 1)}
                          disabled={position <= 1 || busy || paused}
                          className={secondaryButtonClass}
                        >
                          ← Previous
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">You can&rsquo;t go back to earlier questions.</span>
                      )}
                      <span className="text-sm text-slate-600" data-testid="question-position">
                        Question {position} of {paper.length}
                      </span>
                      {position < paper.length ? (
                        <button type="button" onClick={() => goTo(position + 1)} disabled={busy || paused} className={primaryButtonClass}>
                          Next →
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || phase !== "paper" || paused}
                          onClick={() => setConfirming(true)}
                          className={primaryButtonClass}
                        >
                          Review and submit
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                <ol className="space-y-4">
                  {paper.map((q, i) => (
                    <Fragment key={q.question_id}>
                      {breaks[i] && (
                        <li className="list-none scroll-mt-28" id={`passage-at-${i + 1}`}>
                          <p className="mb-2 text-sm font-medium text-slate-600">{passageRange(paper, i)}</p>
                          <PassageView html={breaks[i]!.html} />
                        </li>
                      )}
                      <QuestionCard
                        number={i + 1}
                        question={q}
                        answer={answers[q.question_id] ?? { choice: null, typed: null, flagged: false }}
                        onChange={(next) => change(q.question_id, next)}
                        disabled={busy || paused}
                        saved={!saving}
                        files={files}
                        passageAnchor={q.passage ? `passage-at-${passageStart(breaks, i) + 1}` : undefined}
                      />
                    </Fragment>
                  ))}
                </ol>
                )}
                <nav aria-label="Questions" className="order-first lg:order-none">
                  <div className="sticky top-24 panel p-3">
                    <p className="text-xs font-medium text-slate-500">Questions</p>
                    <ol className="mt-2 grid grid-cols-6 gap-2 lg:grid-cols-4">
                      {paper.map((q, i) => {
                        const a = answers[q.question_id];
                        const mapClass = `flex h-9 w-full items-center justify-center rounded-md border-[1.5px] text-sm font-semibold max-sm:h-11 ${
                          isAnswered(a) ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 text-slate-700"
                        } ${a?.flagged ? "shadow-[0_0_0_3px_var(--color-gold)]" : ""} ${oneAtATime && i + 1 === position ? "outline-2 outline-offset-2 outline-slate-900" : ""}`;
                        const name = `Question ${i + 1}${isAnswered(a) ? ", answered" : ""}${a?.flagged ? ", flagged" : ""}`;
                        if (oneAtATime) {
                          // Reached questions only; without "go back", none behind this one.
                          const open = i + 1 <= furthest && (canGoBack || i + 1 >= position);
                          return (
                            <li key={q.question_id}>
                              <button
                                type="button"
                                aria-label={name}
                                aria-current={i + 1 === position ? "step" : undefined}
                                disabled={!open || busy || paused}
                                onClick={() => goTo(i + 1)}
                                className={`${mapClass} disabled:cursor-default`}
                              >
                                {i + 1}
                              </button>
                            </li>
                          );
                        }
                        return (
                          <li key={q.question_id}>
                            <a
                              href={`#question-${i + 1}`}
                              aria-label={`Question ${i + 1}${isAnswered(a) ? ", answered" : ""}${a?.flagged ? ", flagged" : ""}`}
                              className={`flex h-9 items-center justify-center rounded-md border-[1.5px] text-sm font-semibold max-sm:h-11 ${
                                isAnswered(a) ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 text-slate-700"
                              } ${a?.flagged ? "shadow-[0_0_0_3px_var(--color-gold)]" : ""}`}
                            >
                              {i + 1}
                            </a>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="mt-2 text-xs text-slate-500">Filled: answered. Ringed: flagged.</p>
                  </div>
                </nav>
              </div>
            )}
          </>
        )}
      </div>

      {signInBox}

      {confirming && phase === "paper" && !paused && !away && !grace && slip === null && (
        <SubmitConfirm
          text={uploading.size > 0 ? "A file is still uploading. Wait until it says Saved, then submit." : submitConfirmText(counts.unanswered, counts.flagged, short)}
          submitting={busy || uploading.size > 0}
          onCancel={() => setConfirming(false)}
          onSubmit={() => {
            setConfirming(false);
            void finish(false);
          }}
        />
      )}

      {pausedCover}

      {slip !== null && phase !== "done" && !paused && <SlipCount title={state.title} kindWord={kindWord} until={slip} onReturn={() => void intoTest()} />}

      {choosing && phase === "paper" && !paused && slip === null && <ChoosingFile title={state.title} kindWord={kindWord} onReturn={chosen} />}

      {(away || grace) && !choosing && phase === "paper" && !unsupported && !paused && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-navy p-4" data-testid="test-away">
          <div className="pop-up max-w-md p-6 text-center">
            <h2 className="text-lg font-semibold text-slate-900">{quiet ? "Go back to full screen" : grace ? "You left full screen" : `You left the ${kindWord}`}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {quiet
                ? `${quiet === "file" ? "Choosing a file" : "Pressing Esc"} closed full screen. It doesn't count as leaving. The clock keeps running.`
                : grace
                ? "Go back within 5 seconds and it isn't reported. The clock keeps running."
                : "Your teacher has been notified. The clock keeps running; go back to full screen to continue."}
            </p>
            <button
              type="button"
              onClick={() => void (areaRef.current ?? document.documentElement).requestFullscreen().catch(() => {})}
              className={`${primaryButtonClass} mt-5`}
            >
              Return to full screen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// The submit confirm: a dialog centered over the test area, whatever the
// scroll. Focus starts on "Keep working", Tab stays inside, Esc cancels, and
// focus goes back to Submit when it closes.
function SubmitConfirm({
  text,
  submitting,
  onCancel,
  onSubmit,
}: {
  text: string;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key !== "Tab") return;
    const buttons = Array.from(boxRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (!buttons.includes(document.activeElement as HTMLButtonElement)) {
      e.preventDefault();
      first.focus();
    }
  }
  return (
    // Above the reference sheets and the calculator (100 and up), below "You left the quiz" (110).
    <div className="fixed inset-0 z-[109] flex items-center justify-center bg-[rgb(20_26_34/0.45)]" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <div
        ref={boxRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="submit-confirm-text"
        data-own-panel=""
        onKeyDown={onKeyDown}
        className="pop-up max-w-[480px]"
        data-testid="submit-confirm"
      >
        <p id="submit-confirm-text" className="bar pop-up-title min-h-14 py-3 pr-5 text-lg font-semibold">
          {text}
        </p>
        <div className="pop-up-strip border-t-0">
          <button ref={cancelRef} type="button" onClick={onCancel} className={secondaryButtonClass}>
            Keep working
          </button>
          <button type="button" disabled={submitting} onClick={onSubmit} className={primaryButtonClass}>
            Submit now
          </button>
        </div>
      </div>
    </div>
  );
}

/** Where the passage shown for question i starts (the nearest break at or before it). */
function passageStart(breaks: (unknown | null)[], i: number): number {
  let at = i;
  while (at > 0 && !breaks[at]) at -= 1;
  return at;
}

/** "Questions 3–5 are about this passage." for the run starting at index i. */
function passageRange(paper: { passage?: { id: string } }[], i: number): string {
  const id = paper[i].passage?.id;
  let end = i;
  while (end + 1 < paper.length && paper[end + 1].passage?.id === id) end += 1;
  return end === i ? `Question ${i + 1} is about this passage.` : `Questions ${i + 1}–${end + 1} are about this passage.`;
}

/** The teacher's preview: right by the key passed in (a choice's id, or a number key, checked as the database would). */
function previewPoints(q: PaperQuestion, a: Answer | undefined, key: PreviewKey | undefined): number {
  const pts = Number(q.points);
  if (isPlaced(q.answer_type)) {
    const m = key ? checkPlaced(q.answer_type, key as PlacedSpec, (a?.given as PlacedGiven | null | undefined) ?? null) : null;
    return !m || (q.part_points === false && !m.correct) ? 0 : Math.round(pts * m.part * 100) / 100;
  }
  // Fill in the blanks: right blanks / blanks of the points, as the database gives them.
  if (q.answer_type === "blanks") {
    if (!Array.isArray(key) || !filledIn(a)) return 0;
    const c = checkBlanks(key as BlankSpec[], a?.fills ?? []);
    return q.part_points === false && !c.isCorrect ? 0 : blanksPoints(pts, c.right, c.total);
  }
  // All that apply: part points, as the database gives them.
  if (Array.isArray(key)) {
    const earned = a?.ticks?.length ? partPoints(pts, tickCounts(a.ticks, key as string[]), q.choices.length) : 0;
    return q.part_points === false && earned < pts ? 0 : earned;
  }
  if (typeof key === "string") return a?.choice === key ? pts : 0;
  const number = key as NumberSpec | undefined;
  const reading = number && a?.typed ? readAnswer(a.typed, Boolean(q.asks_unit)) : null;
  if (!number || !reading) return 0;
  const c = checkNumber(number, reading.plain, reading.unit);
  // The right number with its units or significant figures off earns the share the teacher set.
  return c.isCorrect ? pts : c.offPart === "number" ? 0 : Math.round(pts * (number.part_percent ?? 0)) / 100;
}

function Done({
  title,
  byTimer,
  late,
  lateChecked,
  status,
  result,
  release,
  live,
  photosOf,
  preview,
  paper,
  answers,
  exitHref,
  back,
}: {
  title: string;
  byTimer: boolean;
  /** Numbers of the questions whose last answer came too late to save. */
  late: number[];
  /** Asked whether the server has them after all. */
  lateChecked: boolean;
  status: string | null;
  result: MyResult | null;
  release: "after_close" | "on_submit" | "manual";
  live: boolean;
  /** The attempt whose paper answers can still get photos. */
  photosOf: string | null;
  preview: Preview | null;
  paper: PaperQuestion[];
  answers: Record<string, Answer>;
  exitHref: string;
  back: React.ReactNode;
}) {
  // However the paper ended (Submit, the timer, the teacher), the result
  // starts at the top, not wherever the paper was scrolled.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  // The preview grades itself with the keys the teacher's page passed in.
  const byHand = preview ? paper.filter((q) => isGraded(q.answer_type)).reduce((n, q) => n + Number(q.points), 0) : 0;
  const previewScore =
    preview &&
    paper.reduce(
      (acc, q) => {
        const pts = isGraded(q.answer_type) ? 0 : Number(q.points);
        return {
          earned: acc.earned + previewPoints(q, answers[q.question_id], preview.keys[q.question_id]),
          possible: acc.possible + pts,
        };
      },
      { earned: 0, possible: 0 },
    );
  const score = live && result?.released ? { earned: result.pointsEarned ?? 0, possible: result.pointsPossible ?? 0, percent: result.scorePercent ?? 0, overridden: result.overridden, lateDeduction: result.lateDeduction } : null;
  return (
    <div className="space-y-5" data-testid="test-done">
      <PageTop>
        {back}
        <h1 ref={headingRef} tabIndex={-1} className="page-title outline-none">
          {doneHeading(status, byTimer)}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{title}</p>
      </PageTop>
      {late.length > 0 && !lateChecked && (
        <p role="status" className="text-sm text-slate-600" data-testid="late-checking">
          Checking that your last {late.length === 1 ? "answer" : "answers"} saved…
        </p>
      )}
      {late.length > 0 && lateChecked && (
        <Message kind="warn" testId="late-answers">
          Your last {late.length === 1 ? "answer to question" : "answers to questions"} {new Intl.ListFormat("en-US").format(late.map(String))} may not have saved before it ended. Tell your teacher.
        </Message>
      )}
      {/* Once it's submitted for sure: there's a result. */}
      {photosOf && result && <PaperPhotos attemptId={photosOf} />}
      <div className="panel p-6">
        {!live && previewScore && (
          <p className="text-lg text-slate-900" data-testid="preview-score">
            Preview score: {previewScore.earned} / {previewScore.possible}.{byHand > 0 && ` Another ${byHand} ${byHand === 1 ? "point is" : "points are"} for you to grade.`} Nothing was saved.
          </p>
        )}
        {live && !result && <p className="text-sm text-slate-500">Loading your result…</p>}
        {live && result?.soFar && <ScoreSoFar s={result.soFar} />}
        {live && result && !result.released && !result.soFar && (
          <p className="text-slate-700">{result.beingGraded ? BEING_GRADED : releaseSentence(release === "on_submit" ? "manual" : release)}</p>
        )}
        {/* One of several attempts, and which one counts: it may not be this one. */}
        {live && result?.released && (result.attemptNumber ?? 1) > 1 && result.attemptCounts && (
          <h2 className="mb-1 text-sm font-semibold text-slate-700" data-testid="done-attempt">
            Attempt {result.attemptNumber}. {countsSentence(result.attemptCounts)}
          </h2>
        )}
        {score && (
          <p className="text-lg font-semibold text-slate-900" data-testid="test-score">
            {finishedText(score)}
          </p>
        )}
        {score && score.lateDeduction > 0 && (
          <p className="mt-1 text-sm font-medium text-amber-800" data-testid="test-late">
            {lateLine(score)}
          </p>
        )}
        <Link href={exitHref} className={`${secondaryButtonClass} mt-5`}>
          {live ? "Back to Home" : "Back to the test"}
        </Link>
      </div>
      {live && result?.answers && <AnswerList answers={result.answers} rubrics={result.rubrics} />}
      {live && result && !result.answers && !!result.rubrics?.length && <RubricScores rubrics={result.rubrics} />}
    </div>
  );
}

type Answers = NonNullable<MyResult["answers"]>;
/** It cost points: not all of them were earned. Not one the teacher left ungraded. */
const costPoints = (a: Answers[number]) => !a.ungraded && (a.earned == null ? !a.correct : a.earned < a.points);

/**
 * The answers on a result, starting with the questions that cost points
 * (docs/after-score-design.md); the rest are one button away. With none lost,
 * all of them.
 */
export function ResultAnswers({ answers, rubrics }: { answers: Answers; rubrics?: MyResult["rubrics"] }) {
  const missed = answers.filter(costPoints);
  const some = missed.length > 0 && missed.length < answers.length;
  const [all, setAll] = useState(false);
  return (
    <section aria-label={some && !all ? "Questions that cost you points" : "All questions"}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-navy" data-testid="answers-heading">
          {some && !all ? `Questions that cost you points (${missed.length})` : answers.length === 1 ? "Your answer" : `All ${answers.length} questions`}
        </h2>
        {some && (
          <button type="button" className="btn btn-small btn-plain" onClick={() => setAll(!all)} data-testid="show-all-answers">
            {all ? "Show only the ones that cost points" : `Show all ${answers.length}`}
          </button>
        )}
      </div>
      <AnswerList answers={some && !all ? missed : answers} rubrics={rubrics} />
    </section>
  );
}

/** What the rubric gave this answer, when the teacher gave it other points. */
function overrideOf(r: NonNullable<MyResult["rubrics"]>[number]) {
  const gave = overridden(r.rubric, rowPoints(r.rubric, r.rows), r.earned, r.points);
  return gave !== null && r.earned !== null ? <OverrideLine gave={gave} final={r.earned} outOf={r.points} /> : null;
}

/** Answers scored with a rubric, when the answers themselves aren't shown. */
export function RubricScores({ rubrics }: { rubrics: NonNullable<MyResult["rubrics"]> }) {
  return (
    <section className="space-y-4" aria-label="How each row went" data-testid="rubric-scores">
      {rubrics.map((r) => (
        <div key={r.position}>
          <RubricResult rubric={r.rubric} earned={r.rows} comments={r.comments} title={`Question ${r.position} · ${r.earned ?? 0} of ${r.points} ${r.points === 1 ? "point" : "points"}`} footer={<>{overrideOf(r)}{r.comment && <p className="border-t border-itemline px-4 py-3 text-sm whitespace-pre-wrap"><span className="font-semibold">Your teacher:</span> {r.comment}</p>}</>} />
        </div>
      ))}
    </section>
  );
}

export function AnswerList({ answers, rubrics }: { answers: Answers; rubrics?: MyResult["rubrics"] }) {
  const rubricAt = new Map((rubrics ?? []).map((r) => [r.position, r]));
  return (
    <ol className="space-y-3" data-testid="test-answers">
      {answers.map((a, i) => (
        <Fragment key={a.position}>
        {a.passage && a.passage.id !== answers[i - 1]?.passage?.id && (
          <li className="list-none">
            <PassageView html={a.passage.html} fold />
          </li>
        )}
        <li id={`question-${a.position}`} className="panel scroll-mt-24 p-5">
          <p className="text-sm font-semibold text-slate-500">
            Question {a.position} ·{" "}
            {isGraded(a.answerType) ? (
              <span className="text-slate-800" data-testid="graded-points">
                {a.ungraded ? "Not graded" : `${a.earned ?? 0} of ${a.points} ${a.points === 1 ? "point" : "points"}`}
              </span>
            ) : a.correct ? (
              <span className="text-accent-700">Right</span>
            ) : a.answerType !== "choice" && (a.earned ?? 0) > 0 ? (
              <span className="text-amber-800" data-testid="part-points">
                Partly right: {a.earned} of {a.points} {a.points === 1 ? "point" : "points"}
              </span>
            ) : (
              <span className="text-red-700">Wrong</span>
            )}
          </p>
          {a.answerType === "blanks" ? (
            <div className="mt-2">
              <BlanksText
                html={a.promptHtml}
                text={a.prompt}
                pictures={a.pictures}
                layout={a.blanks ?? []}
                values={a.blankAnswers ?? []}
                disabled
                results={a.blankAnswers ? a.blankResults : (a.blanks ?? []).map(() => false)}
                shown={a.blanksShown}
                testId={`result-blanks-${a.position}`}
              />
              {!a.blankAnswers && <p className="mt-2 text-xs text-slate-500">Not answered</p>}
            </div>
          ) : (
          <div className="mt-2">
            <QuestionText text={a.prompt} html={a.promptHtml} pictures={a.pictures} />
          </div>
          )}
          {a.answerType === "blanks" ? null : isGraded(a.answerType) ? (
            <div className="mt-3 space-y-2">
              <GivenAnswer ask={a.answerType === "written" ? writtenAsk(a.ask) : paperAsk(a.ask)} given={a.given} own />
              {a.comment && (
                <p className="rounded-md bg-brand-50 px-3 py-2 whitespace-pre-wrap text-slate-900" data-testid="teacher-comment">
                  <span className="font-semibold">Your teacher:</span> {a.comment}
                </p>
              )}
              {rubricAt.has(a.position) && <RubricResult rubric={rubricAt.get(a.position)!.rubric} earned={rubricAt.get(a.position)!.rows} comments={rubricAt.get(a.position)!.comments} title="How you did on each row" footer={overrideOf(rubricAt.get(a.position)!)} />}
            </div>
          ) : isPlaced(a.answerType) ? (
            <>
              <PlacedAnswer type={a.answerType} ask={a.ask as PlacedAsk} given={(a.given as PlacedGiven | null | undefined) ?? null} marks={a.placed ?? null} pictures={a.pictures} disabled />
              {a.given ? a.placed && !a.correct && <p className="mt-2 text-sm text-slate-700">{marksLine(a.answerType, a.placed)}</p> : <p className="mt-2 text-xs text-slate-500">Not answered</p>}
            </>
          ) : a.answerType === "number" ? (
            <div className="mt-3 space-y-1 text-sm" data-testid="test-answer-number">
              <p className={a.correct ? "text-accent-800" : "text-slate-800"}>
                Your answer: {a.typedAnswer ? `${showNumber(a.typedAnswer)}${a.typedUnit ? ` ${a.typedUnit}` : ""}` : "Not answered"}
              </p>
              {!a.correct && a.typedAnswer && a.offPart !== "number" && <p className="text-red-700">{hintFor(a.offPart)}</p>}
              {a.numberAnswer && <p className="font-medium text-accent-800">The answer: {shownAnswerText(a.numberAnswer)}</p>}
            </div>
          ) : (
          <>
          {a.answerType === "choices" && <p className="mt-2 text-xs text-slate-500">{SELECT_ALL}</p>}
          <ul className="mt-3 space-y-1.5">
            {a.choices.map((c, i) => {
              const multi = a.answerType === "choices";
              const mine = multi ? Boolean(a.choiceIds?.includes(c.id)) : c.id === a.choiceId;
              const right = multi ? Boolean(a.correctChoiceIds?.includes(c.id)) : c.id === a.correctChoiceId;
              return (
                <li
                  key={c.id}
                  className={`flex gap-2 rounded-md border-[1.5px] px-3 py-1.5 text-sm ${mine && a.choiceFeedback?.[c.id] ? "flex-wrap" : ""} ${right ? "border-accent-500 bg-accent-50 text-accent-800" : mine ? "border-red-400 bg-red-50 text-red-900" : "border-transparent text-slate-700"}`}
                >
                  <span className="w-4 shrink-0 font-medium text-slate-500">{LETTERS[i]}</span>
                  <span className="min-w-0 flex-1">
                    <QuestionText as="span" text={c.body} html={c.body_html} pictures={a.pictures} className="whitespace-pre-wrap" label="Picture in the choice" />
                  </span>
                  {right && <span className="shrink-0 font-medium">{multi && mine ? "Correct answer · ticked" : "Correct answer"}</span>}
                  {mine && !right && <span className="shrink-0 font-medium">{multi ? "Ticked · not right" : "Your answer"}</span>}
                  {mine && <PickedFeedback said={a.choiceFeedback?.[c.id]} small />}
                </li>
              );
            })}
          </ul>
          {a.answerType === "choices" && !a.correct && a.correctChoiceIds && (
            <p className="mt-2 text-sm font-medium text-accent-800">{answersLine(rightLetters(a.choices, a.correctChoiceIds))}</p>
          )}
          {!a.choiceId && !(a.choiceIds?.length) && <p className="mt-2 text-xs text-slate-500">Not answered</p>}
          </>
          )}
          {a.explanation && (
            <div className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-sm" data-testid="result-explanation">
              <QuestionText text={a.explanation} html={a.explanationHtml} pictures={a.pictures} className="whitespace-pre-wrap text-slate-700" label="Picture in the explanation" />
            </div>
          )}
        </li>
        </Fragment>
      ))}
    </ol>
  );
}

/** The start page's rules (also the teacher's preview): time, sheets, full screen, when scores show. */
export function TestRules({
  title,
  kind,
  minutes,
  extraTime,
  questions,
  closesAt,
  now,
  sheetIds,
  release,
  handGraded = "none",
  instructionsHtml,
  instructionsFiles,
  oneAtATime = null,
  lockOnLeave = false,
  back = null,
  note = null,
}: {
  title: string;
  kind: "quiz" | "test";
  /** The time limit with this student's extra time. */
  minutes: number;
  extraTime: boolean;
  /** Questions each student gets. */
  questions: number;
  /** This student's close time; null in preview. */
  closesAt: string | null;
  /** The server's time when the page was made. */
  now: number;
  sheetIds: string[];
  release: "after_close" | "on_submit" | "manual";
  /** How many of its questions the teacher grades. */
  handGraded?: HandGraded;
  /** The teacher's instructions (sanitized rich text). */
  instructionsHtml: string | null;
  /** Links to the files and pictures in the instructions (R2). */
  instructionsFiles?: FileMap;
  /** One question at a time, and whether students can go back. */
  oneAtATime?: { allowBack: boolean } | null;
  /** Leaving locks them out until the teacher lets them back in. */
  lockOnLeave?: boolean;
  /** "← Unit 2", above the name. */
  back?: React.ReactNode;
  /** Which attempt this is, between the name and the rules. */
  note?: React.ReactNode;
}) {
  const inBrowser = useInBrowser();
  const sheets = allowedSheets(sheetIds);
  const kindWord = kind === "test" ? "test" : "quiz";
  const closeLabel =
    closesAt && inBrowser ? new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(closesAt)) : "…";
  const late = closesAt ? lateStartNote(kindWord, closesAt, minutes, now, closeLabel) : null;
  return (
    <div data-testid="test-rules">
      <PageTop>
        {back}
        <h1 className="mt-1 page-title">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {kind === "test" ? "Test" : "Quiz"} ·{" "}
          <span data-testid="test-size">{questions} {questions === 1 ? "question" : "questions"} · {minutes} {minutes === 1 ? "minute" : "minutes"}</span>
        </p>
      </PageTop>
      {note}
      <div className="panel p-6">
      {instructionsHtml && <RichContent html={instructionsHtml} files={instructionsFiles} className="mb-4 text-slate-700" testId="test-instructions" />}
      {lockOnLeave && (
        <p className="mb-4 rounded-lg border border-late bg-amber-50 px-4 py-3.5 text-amber-900" data-testid="lock-rule">
          <strong>Stay on the {kindWord} until you submit.</strong> If you switch tabs, open something else or close the page, the
          questions are hidden until your teacher lets you back in.
        </p>
      )}
      <ul className="list-disc space-y-1.5 pl-5 text-slate-700">
        <li data-testid="test-minutes">
          You&rsquo;ll have {minutes} {minutes === 1 ? "minute" : "minutes"}
          {extraTime && " (your extra time is included)"}. The clock starts when the first question shows,
          and keeps running if you leave.
        </li>
        {late && (
          <li className="font-medium text-amber-800" data-testid="late-start">
            {late}
          </li>
        )}
        <li>
          {sheets.length > 0
            ? `Reference sheets you can open: ${sheets.map((id) => SHEETS.find((s) => s.id === id)?.title ?? id).join(", ")}.${lockOnLeave ? (sheets.length > 1 ? " Opening them isn’t leaving." : " Opening it isn’t leaving.") : ""}`
            : "No reference sheets are allowed."}
        </li>
        {lockOnLeave ? (
          <li>Start opens the {kindWord} in full screen. Close other apps and silence notifications first.</li>
        ) : (
          <li>
            Start opens the {kindWord} in full screen. Leaving full screen, switching tabs or opening another window is reported to
            your teacher.
          </li>
        )}
        {oneAtATime && (
          <li className={oneAtATime.allowBack ? undefined : "font-medium text-amber-800"} data-testid="one-at-a-time-rule">
            {oneAtATime.allowBack
              ? "You see one question at a time. You can go back to earlier questions."
              : "You see one question at a time, and you can't go back to a question once you move on."}
          </li>
        )}
        <li>
          Your answers save as you go. If your computer restarts, open the {kindWord} again
          {lockOnLeave ? ", then speak with your teacher to be let back in." : " to pick up where you left off."}
        </li>
        <li>{releaseSentence(release, handGraded)}</li>
      </ul>
      </div>
    </div>
  );
}
