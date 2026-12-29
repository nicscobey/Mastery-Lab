"use client";

import { reach } from "@/app/ui/reach";
import { useClassRole } from "@/app/ui/class-role";
import { askConfirm } from "@/app/ui/confirm";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LetTryAgain } from "@/app/ui/let-try-again";
import { LetBackIn, WaitingBox } from "@/app/ui/waiting-to-get-in";
import { LocalTime } from "@/app/ui/local-time";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { createClient } from "@/lib/supabase/client";
import { askCloseNow } from "@/app/ui/close-now";
import { closeTestPeriodNow } from "@/lib/test-actions";
import { canCloseNow } from "@/lib/test-rules";
import {
  addStudentTime,
  pauseStudent,
  recordConnectionLost,
  resumeStudent,
  submitForStudent,
} from "@/lib/test-live-actions";
import {
  addMinutesProblem,
  alertText,
  anyoneAway,
  applyMessage,
  AWAY_REFRESH_MS,
  EXCUSE_HOLD_MS,
  extraTimeText,
  LOST_AFTER_MS,
  liveCounts,
  liveOrder,
  liveStatusText,
  liveTitle,
  logText,
  lookOf,
  needsLookText,
  openPeriods,
  planNotification,
  REFRESH_MS,
  shouldNotify,
  timeLeftMs,
  toLiveState,
  waitingLine,
  waitingStudents,
  withMessagesSince,
  type AlertedDeparture,
  type AttemptClock,
  type LiveMessage,
  type LivePeriod,
  type LiveState,
  type LiveStudent,
} from "@/lib/test-live";
import { testPaperPath } from "@/lib/paths";
import { formatClock } from "@/lib/test-sitting";

// The live view of a test (docs/redesign-phase-8-plan.md §8b): every period
// of the test that's open now, with "Needs a look" first, the summary, each
// student's time left, answers and departures, and "What's happened".
// Alerts when a student leaves or loses connection: on the page (row and
// toast); a desktop notification when the teacher isn't looking (tab hidden
// or window unfocused, and no pop-out open); the tab title and icon turn red
// with a count; an optional sound. Alerts are raised in the Realtime message
// handler, never by a timer, so a throttled background tab still alerts.
// The teacher's controls (§8c) on each student working: Add time,
// Pause/Resume and Submit for student.

type Message = LiveMessage;

type Toast = { id: number; text: string };
type Pending = { studentId: string; reason: string | null; heldSince: number };

const SOUND_KEY = "stemwise.liveSound";

declare global {
  interface Window {
    documentPictureInPicture?: { requestWindow: (options?: { width?: number; height?: number }) => Promise<Window> };
  }
}

const noSubscribe = () => () => {};
const usePopoutSupported = () => useSyncExternalStore(noSubscribe, () => "documentPictureInPicture" in window, () => false);

export function LiveView({
  courseId,
  testId,
  initial,
  periodLabels,
  initialPeriod,
}: {
  courseId: string;
  testId: string;
  initial: Record<string, unknown>;
  periodLabels: Record<string, string>;
  initialPeriod: string | null;
}) {
  const paperHref = (attemptId: string) => testPaperPath(courseId, testId, attemptId);
  const [state, setState] = useState<LiveState>(() => toLiveState(initial));
  const [offset, setOffset] = useState(() => Date.parse(toLiveState(initial).serverNow) - Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [period, setPeriod] = useState<string | null>(initialPeriod);
  const [popout, setPopout] = useState<Window | null>(null);
  const [lastAlerts, setLastAlerts] = useState<{ id: number; text: string; at: number }[]>([]);
  // The row a clicked desktop notification points at, briefly highlighted.
  const [highlight, setHighlight] = useState<string | null>(null);
  const sound = useSyncExternalStore(
    (l) => {
      window.addEventListener("storage", l);
      return () => window.removeEventListener("storage", l);
    },
    () => window.localStorage.getItem(SOUND_KEY) === "on",
    () => false,
  );
  const [soundOn, setSoundOn] = useState<boolean | null>(null);
  const soundEnabled = soundOn ?? sound;
  const popoutSupported = usePopoutSupported();

  const stateRef = useRef(state);
  const offsetRef = useRef(offset);
  const popoutRef = useRef<Window | null>(null);
  const soundRef = useRef(soundEnabled);
  const pending = useRef(new Map<number | string, Pending>());
  const alerted = useRef(new Set<string>());
  const lostAsked = useRef(new Set<string>());
  const toastId = useRef(0);
  const recentDepartures = useRef<AlertedDeparture[]>([]);
  const notifications = useRef(new Map<string, Notification>());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    stateRef.current = state;
    offsetRef.current = offset;
    popoutRef.current = popout;
    soundRef.current = soundEnabled;
  }, [state, offset, popout, soundEnabled]);

  const serverNow = now + offset;
  const kindWord = state.test.kind === "test" ? "test" : "quiz";

  // The full state: first load, every 20 seconds (every few seconds while
  // someone is away), on reconnect and when the tab is visible again. Live
  // messages that arrive while it loads are applied on top of it, so a state
  // read before a student's return never puts her back to "Away"; an older
  // load finishing after a newer one is dropped.
  const received = useRef<{ n: number; m: Message }[]>([]);
  const receivedCount = useRef(0);
  const loads = useRef({ started: 0, applied: 0, inFlight: 0 });
  const refresh = useCallback(async () => {
    const sentAt = Date.now();
    const mine = ++loads.current.started;
    const from = receivedCount.current;
    loads.current.inFlight++;
    // From a Route Handler (app/api/assessment-live), not a Server Action:
    // those run one at a time per page, so a load would wait behind (and hold
    // up) the teacher's controls.
    let r: Record<string, unknown> | null = null;
    try {
      const res = await fetch("/api/assessment-live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assessmentId: stateRef.current.test.id }),
      });
      if (res.ok && res.headers.get("content-type")?.includes("application/json")) r = (await res.json()) as Record<string, unknown>;
    } catch {
      // Offline for a moment: the next refresh tries again.
    } finally {
      loads.current.inFlight--;
    }
    if (!r || mine < loads.current.applied) return;
    loads.current.applied = mine;
    const since = received.current.filter((x) => x.n > from).map((x) => x.m);
    if (loads.current.inFlight === 0) received.current = [];
    const next = withMessagesSince(toLiveState(r), since);
    setOffset(Date.parse(next.serverNow) - (sentAt + Date.now()) / 2);
    setState(next);
  }, []);
  const refreshSoon = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => void refresh(), 1500);
  }, [refresh]);

  // Raising an alert: toast, the last alerts (pop-out), the title count, a
  // desktop notification when not looking, and the sound if on.
  const raise = useCallback(
    (key: string, studentId: string, kind: "left" | "connection_lost", reason: string | null) => {
      if (alerted.current.has(key)) return;
      alerted.current.add(key);
      const s = stateRef.current;
      const student = s.students.find((x) => x.studentId === studentId);
      // That's the teacher, in student view.
      if (student?.isTest) return;
      const text = alertText(student?.name ?? "A student", kindWordOf(s), kind, reason);
      const id = ++toastId.current;
      setToasts((t) => [...t.slice(-3), { id, text }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 8000);
      setLastAlerts((a) => [{ id, text, at: Date.now() }, ...a].slice(0, 5));
      const hidden = document.hidden;
      const focused = document.hasFocus();
      if (hidden || !focused) setUnseen((n) => n + 1);
      const plan = planNotification(
        recentDepartures.current,
        { at: Date.now(), studentId, attemptId: student?.attemptId ?? studentId, name: student?.name ?? "A student", kind, reason },
        kindWordOf(s),
        s.test.title,
      );
      recentDepartures.current = plan.recent;
      if (shouldNotify({ hidden, focused, popoutOpen: popoutRef.current !== null }) && typeof Notification !== "undefined" && Notification.permission === "granted") {
        if ("close" in plan) {
          for (const tag of plan.close) {
            notifications.current.get(tag)?.close();
            notifications.current.delete(tag);
          }
        }
        const show = plan.show;
        // Same tag replaces (one per student; one summary); renotify pops the replacement up again.
        const options = { body: show.kind === "summary" ? "Open the live view to see who." : s.test.title, tag: show.tag, renotify: true };
        const n = new Notification(show.title, options as NotificationOptions);
        notifications.current.set(show.tag, n);
        n.onclick = () => {
          window.focus();
          n.close();
          notifications.current.delete(show.tag);
          if (show.kind === "student") {
            setPeriod((p) => (p && stateRef.current.students.find((x) => x.studentId === show.studentId)?.periodId !== p ? null : p));
            setHighlight(show.studentId);
          } else {
            setHighlight(null);
            window.scrollTo({ top: 0 });
          }
        };
      }
      if (soundRef.current) beep();
    },
    [],
  );

  // A clicked notification's row: scrolled to, then the highlight fades after a few seconds.
  useEffect(() => {
    if (!highlight) return;
    document.querySelector(`[data-testid="live-row"][data-student-id="${highlight}"]`)?.scrollIntoView({ block: "center" });
    const t = setTimeout(() => setHighlight(null), 8000);
    return () => clearTimeout(t);
  }, [highlight]);

  // Holds for a "left" that may yet be excused, and lost connections; run on
  // every message (other students' heartbeats arrive often) and on a timer.
  const check = useCallback(() => {
    const t = Date.now();
    for (const [eventId, p] of pending.current) {
      if (t - p.heldSince >= EXCUSE_HOLD_MS) {
        pending.current.delete(eventId);
        if (typeof eventId === "number") setState((s) => bump(s, p.studentId));
        raise(typeof eventId === "number" ? `left:${eventId}` : eventId, p.studentId, "left", p.reason);
      }
    }
    const srv = t + offsetRef.current;
    for (const s of stateRef.current.students) {
      if (s.status !== "in_progress" || !s.attemptId || s.lostAt || s.pausedAt) continue;
      const seen = s.lastSeenAt ?? s.startedAt;
      if (!seen || srv - Date.parse(seen) < LOST_AFTER_MS) continue;
      const key = `${s.attemptId}:${seen}`;
      if (lostAsked.current.has(key)) continue;
      lostAsked.current.add(key);
      // The database writes it once per silence and broadcasts it; the alert comes with that message.
      void recordConnectionLost(s.attemptId);
    }
  }, [raise]);

  const onMessage = useCallback(
    (m: Message) => {
      setState((s) => applyMessage(s, m));
      // Kept while a refresh is loading, to apply on top of what it brings.
      if (loads.current.inFlight > 0) received.current.push({ n: ++receivedCount.current, m });
      if (m.kind === "seen") {
        check();
        return;
      }
      // Opened again: held like a "left", since it may turn out to be a reload.
      if (m.kind === "lock" && m.reason === "opened_again" && m.locked_at) {
        const key = `opened:${m.attempt_id}:${m.locked_at}`;
        if (!alerted.current.has(key) && !pending.current.has(key)) pending.current.set(key, { studentId: m.student_id, reason: "opened_again", heldSince: Date.now() });
      }
      if (m.kind === "lock" && !m.locked_at) {
        for (const key of pending.current.keys()) if (typeof key === "string" && key.startsWith(`opened:${m.attempt_id}:`)) pending.current.delete(key);
      }
      if (m.kind === "left" && m.event_id) {
        if (m.may_be_excused) {
          pending.current.set(m.event_id, { studentId: m.student_id, reason: m.reason ?? null, heldSince: Date.now() });
        } else {
          setState((s) => bump(s, m.student_id));
          raise(`left:${m.event_id}`, m.student_id, "left", m.reason ?? null);
        }
      }
      if ((m.kind === "returned" || m.kind === "reloaded") && m.excuses_event_id) pending.current.delete(m.excuses_event_id);
      if (m.kind === "connection_lost" && m.event_id) {
        raise(`lost:${m.event_id}`, m.student_id, "connection_lost", null);
      }
      if (["started", "resumed", "reloaded", "answered", "submitted", "time_added", "paused", "unpaused", "lock"].includes(m.kind)) refreshSoon();
      check();
    },
    [check, raise, refreshSoon],
  );

  // One private channel per period on screen.
  const live = useMemo(() => openPeriods(state, serverNow), [state, serverNow]);
  const topicsKey = live.map((p) => p.id).sort().join(",");
  const onMessageRef = useRef(onMessage);
  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);
  useEffect(() => {
    if (!topicsKey) return;
    const supabase = createClient();
    const channels: ReturnType<typeof supabase.channel>[] = [];
    let cancelled = false;
    void (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      for (const id of topicsKey.split(",")) {
        const channel = supabase
          .channel(`assessment:${id}`, { config: { private: true } })
          .on("broadcast", { event: "live" }, ({ payload }) => onMessageRef.current(payload as Message))
          .subscribe((status) => {
            if (status === "SUBSCRIBED") {
              setConnection("live");
              void refresh();
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
              setConnection("reconnecting");
            }
          });
        channels.push(channel);
      }
    })();
    return () => {
      cancelled = true;
      for (const c of channels) void supabase.removeChannel(c);
    };
  }, [topicsKey, refresh]);

  // The clock, the 20-second refresh, and the holds and lost checks.
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
      check();
    }, 1000);
    const full = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      clearInterval(tick);
      clearInterval(full);
    };
  }, [check, refresh]);

  // Someone away: refresh every few seconds until they're back, so a return
  // shows quickly even if its live message is lost. Skipped while a load is
  // already on its way.
  const someoneAway = anyoneAway(state.students);
  useEffect(() => {
    if (!someoneAway) return;
    const fast = setInterval(() => {
      if (loads.current.inFlight === 0) void refresh();
    }, AWAY_REFRESH_MS);
    return () => clearInterval(fast);
  }, [someoneAway, refresh]);

  // Back in view: clear the count, restore the title and icon, refresh.
  useEffect(() => {
    const seen = () => {
      if (!document.hidden && document.hasFocus()) setUnseen(0);
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
    };
  }, [refresh]);

  // The tab title and icon.
  useEffect(() => {
    const before = document.title;
    document.title = liveTitle(state.test.title, unseen);
    const restoreIcon = unseen > 0 ? redIcon(unseen) : null;
    return () => {
      document.title = before;
      restoreIcon?.();
    };
  }, [state.test.title, unseen]);

  // A control's answer: the attempt's clock now (the 20-second refresh and the broadcast catch up the rest).
  const applyClock = useCallback(
    (studentId: string, c: AttemptClock) => {
      setState((s) =>
        patch(s, studentId, {
          status: c.status as LiveStudent["status"],
          deadlineAt: c.deadlineAt,
          pausedAt: c.pausedAt,
        }),
      );
      refreshSoon();
    },
    [refreshSoon],
  );

  // Let back in: off the list at once (the next refresh says the same).
  const onLetIn = useCallback(
    (attemptIds: string[]) => {
      setState((s) => ({
        ...s,
        students: s.students.map((x) => (x.attemptId && attemptIds.includes(x.attemptId) ? { ...x, locked: null, away: null, lockAsOf: new Date(Date.now() + offsetRef.current).toISOString() } : x)),
      }));
      refreshSoon();
    },
    [refreshSoon],
  );

  async function openPopout() {
    if (!window.documentPictureInPicture) return;
    const w = await window.documentPictureInPicture.requestWindow({ width: 360, height: 460 });
    for (const node of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
      w.document.head.appendChild(node.cloneNode(true));
    }
    w.document.title = `Live: ${state.test.title}`;
    w.document.body.className = "bg-white";
    w.addEventListener("pagehide", () => setPopout(null));
    setPopout(w);
  }

  const shown = period ? state.students.filter((s) => s.periodId === period) : state.students;
  const ordered = liveOrder(shown, serverNow);
  const counts = liveCounts(shown, serverNow);
  const waiting = waitingStudents(shown, serverNow);
  const look = ordered.filter((s) => !s.isTest && lookOf(s, serverNow) !== null && lookOf(s, serverNow) !== "waiting");
  const waitingBox = (
    <WaitingBox
      people={waiting.map((s) => ({
        attemptId: s.attemptId!,
        name: s.name,
        period: live.length > 1 ? (periodLabels[s.periodId] ?? null) : null,
        line: waitingLine({ reason: s.locked!.reason, from: s.locked!.from, back: s.locked!.back!, deadlineAt: s.deadlineAt, pausedAt: s.pausedAt }, kindWord, serverNow),
      }))}
      onLetIn={onLetIn}
    />
  );
  const multiplePeriods = live.length > 1;
  const events = period ? state.events.filter((e) => shown.some((s) => s.studentId === e.studentId)) : state.events;

  if (live.length === 0) {
    return (
      <div className="mt-6 panel p-6 text-slate-700" data-testid="live-none">
        No period is taking this {kindWord} right now. The live view works while a period&rsquo;s window is open.
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${connection === "live" ? "bg-accent-50 text-accent-800" : "bg-amber-50 text-amber-800"}`}
            data-testid="live-connection"
          >
            <span aria-hidden className={`size-2 rounded-full ${connection === "live" ? "bg-accent-500" : "bg-amber-500"}`} />
            {connection === "live" ? "Live" : connection === "connecting" ? "Connecting…" : "Reconnecting…"}
          </span>
          {multiplePeriods && (
            <nav aria-label="Periods" className="flex flex-wrap gap-1">
              {[null, ...live.map((p) => p.periodId)].map((id) => (
                <button
                  key={id ?? "all"}
                  type="button"
                  onClick={() => setPeriod(id)}
                  aria-pressed={period === id}
                  className={"chip"}
                >
                  {id ? (periodLabels[id] ?? "Period") : "All periods"}
                </button>
              ))}
            </nav>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => {
                setSoundOn(e.target.checked);
                window.localStorage.setItem(SOUND_KEY, e.target.checked ? "on" : "off");
              }}
            />
            Sound
          </label>
          {popoutSupported && (
            <button type="button" onClick={() => void openPopout()} disabled={popout !== null} className={secondaryButtonClass} data-testid="live-popout">
              {popout ? "Popped out" : "Pop out"}
            </button>
          )}
        </div>
      </div>

      <CloseNowBar
        courseId={courseId}
        kindWord={state.test.kind}
        periods={live.filter((p) => canCloseNow(p.opensAt, p.closesAt, false, serverNow) && (period === null || p.periodId === period))}
        periodLabels={periodLabels}
        inProgress={(id) => state.students.filter((x) => x.periodTestId === id && x.status === "in_progress" && !x.isTest).length}
        onClosed={() => void refresh()}
      />

      {/* First of all: they can't go on without their teacher. */}
      {waitingBox}

      <TestAlertsSetup variant="live" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section
            className={`rounded-xl border p-5 ${look.length ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}
            aria-labelledby="needs-look"
            data-testid="live-needs-look"
          >
            <h2 id="needs-look" className={`text-lg font-semibold ${look.length ? "text-red-900" : "text-slate-900"}`}>
              {needsLookText(look.length, waiting.length > 0)}
            </h2>
            {look.length > 0 && (
              <ul className="mt-3 space-y-2">
                {look.map((s) => (
                  <li key={s.studentId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      <span className="font-semibold text-slate-900">{s.name}</span>
                      {multiplePeriods && <span className="text-slate-500"> · {periodLabels[s.periodId]}</span>}
                      <span className="text-red-800"> · {liveStatusText(s, serverNow)}</span>
                      {(s.locked ?? s.away) && (
                        <span className="text-slate-500">
                          {" "}
                          since <LocalTime value={s.locked?.from ?? s.away!.since} />
                        </span>
                      )}
                      {lookOf(s, serverNow) === "lost" && !s.locked && <span className="text-slate-500"> · Not locked out</span>}
                    </span>
                    {s.attemptId && (
                      <Link href={paperHref(s.attemptId)} className="font-medium text-brand-700 hover:text-brand-900">
                        View timeline
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="live-summary">
            <Summary label="Not started" value={counts.notStarted} />
            <Summary label="Working" value={counts.inProgress} />
            <Summary label="Submitted" value={counts.submitted} />
            <Summary label="Need a look" value={counts.needsLook} tone={counts.needsLook ? "red" : undefined} />
          </dl>

          <div className="overflow-x-auto panel">
            <table className="site-table w-full text-sm" data-testid="live-students">
              <thead>
                <tr>
                  <th className="px-4 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Time left</th>
                  <th className="px-3 py-2">Answered</th>
                  <th className="px-3 py-2">Left the {kindWord}</th>
                  <th className="px-4 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((s) => (
                  <Row
                    key={s.studentId}
                    s={s}
                    highlighted={highlight === s.studentId}
                    serverNow={serverNow}
                    periodLabel={multiplePeriods ? periodLabels[s.periodId] : null}
                    paperHref={paperHref}
                    kindWord={kindWord}
                    onClock={applyClock}
                    onLetIn={onLetIn}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <section className="h-fit panel" aria-labelledby="live-log" data-testid="live-log">
          <h2 id="live-log" className="bar px-5 py-3 text-xl font-bold">
            What&rsquo;s happened
          </h2>
          {events.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">Nothing yet.</p>
          ) : (
            <ol className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto text-sm">
              {events.map((e) => (
                <li
                  key={e.id}
                  className={`px-5 py-2 ${e.excused ? "text-slate-400" : e.kind === "left" || e.kind === "locked" || e.kind === "connection_lost" ? "text-red-800" : "text-slate-700"}`}
                  data-testid="live-log-row"
                  data-excused={e.excused || undefined}
                >
                  <span className="block text-xs text-slate-500">
                    <LocalTime value={e.at} />
                  </span>
                  <span className="font-medium">{stateNameOf(state, e.studentId)}</span> {logText(e, kindWord, state.me)}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2" aria-live="assertive">
        {toasts.map((t) => (
          <p key={t.id} role="alert" className="pointer-events-auto rounded-lg border-2 border-white bg-red-700 px-4 py-3 text-sm font-medium text-white shadow-lg" data-testid="live-toast">
            {t.text}
          </p>
        ))}
      </div>

      {popout &&
        createPortal(
          <Popout
            title={state.test.title}
            look={look}
            waiting={waitingBox}
            waitingCount={waiting.length}
            serverNow={serverNow}
            lastAlerts={lastAlerts}
            periodLabels={multiplePeriods ? periodLabels : null}
          />,
          popout.document.body,
        )}
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: number; tone?: "red" }) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${tone === "red" ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "red" ? "text-red-800" : "text-slate-900"}`}>{value}</dd>
    </div>
  );
}

function Row({
  s,
  highlighted,
  serverNow,
  periodLabel,
  paperHref,
  kindWord,
  onClock,
  onLetIn,
}: {
  s: LiveStudent;
  highlighted: boolean;
  serverNow: number;
  periodLabel: string | null;
  paperHref: (attemptId: string) => string;
  kindWord: string;
  onClock: (studentId: string, c: AttemptClock) => void;
  onLetIn: (attemptIds: string[]) => void;
}) {
  const look = s.isTest ? null : lookOf(s, serverNow);
  const left = timeLeftMs(s, serverNow);
  const extra = extraTimeText(s.extraMinutes);
  return (
    <tr
      className={`${look ? "bg-red-50" : s.pausedAt ? "bg-amber-50" : ""} ${highlighted ? "outline-2 -outline-offset-2 outline-amber-500" : ""}`}
      data-testid="live-row"
      data-student-id={s.studentId}
      data-look={look ?? undefined}
      data-paused={s.pausedAt ? true : undefined}
      data-highlighted={highlighted || undefined}
    >
      <td className="px-4 py-2.5">
        <span className="font-medium text-slate-900">{s.name}</span>
        {s.isTest && <span className="block text-xs text-slate-600">Doesn&rsquo;t count</span>}
        {periodLabel && <span className="block text-xs text-slate-500">{periodLabel}</span>}
      </td>
      <td className={`px-3 py-2.5 ${look ? "font-semibold text-red-800" : "text-slate-700"}`}>{liveStatusText(s, serverNow)}</td>
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-700">
        {left === null ? "—" : s.pausedAt ? <span className="font-medium text-amber-800">Paused {formatClock(left)}</span> : formatClock(left)}
        {extra && <span className="ml-1.5 text-xs text-slate-500">{extra}</span>}
      </td>
      <td className="px-3 py-2.5 tabular-nums text-slate-700">{s.attemptId ? `${s.answered} / ${s.questions}` : "—"}</td>
      <td className={`px-3 py-2.5 tabular-nums ${s.departures > 0 ? "font-semibold text-red-700" : "text-slate-600"}`} data-testid="live-departures">
        {s.attemptId ? s.departures : "—"}
      </td>
      <td className="px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
          {s.attemptId && (
            <Link href={paperHref(s.attemptId)} className="font-medium whitespace-nowrap text-brand-700 hover:text-brand-900">
              View timeline
            </Link>
          )}
          {s.locked?.back && s.attemptId && s.status === "in_progress" && <LetBackIn attemptIds={[s.attemptId]} name={s.name} onLetIn={onLetIn} small />}
          {s.codeLocked && <LetTryAgain periodTestId={s.periodTestId} studentId={s.studentId} name={s.name} />}
          {s.status === "in_progress" && s.attemptId && (
            <Controls attemptId={s.attemptId} studentId={s.studentId} name={s.name} paused={s.pausedAt !== null} kindWord={kindWord} onClock={onClock} />
          )}
        </div>
      </td>
    </tr>
  );
}

const controlClass = "btn btn-small btn-plain whitespace-nowrap";

/** Add time, Pause/Resume and Submit for student, on a student working. */
function Controls({
  attemptId,
  studentId,
  name,
  paused,
  kindWord,
  onClock,
}: {
  attemptId: string;
  studentId: string;
  name: string;
  paused: boolean;
  kindWord: string;
  onClock: (studentId: string, c: AttemptClock) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [minutes, setMinutes] = useState("5");
  const inputId = `add-${attemptId}`;

  async function run(action: () => Promise<{ ok: true; value: AttemptClock } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    onClock(studentId, r.value);
    return true;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(minutes);
    const problem = addMinutesProblem(n);
    if (problem) {
      setError(problem);
      return;
    }
    if (await run(() => addStudentTime(attemptId, n))) setAdding(false);
  }

  return (
    <div className="flex flex-col items-end gap-1" data-testid="live-controls">
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" className={controlClass} disabled={busy} aria-expanded={adding} onClick={() => setAdding((a) => !a)} data-testid="live-add-time">
          Add time
        </button>
        <button
          type="button"
          className={controlClass}
          disabled={busy}
          onClick={() => void run(() => (paused ? resumeStudent(attemptId) : pauseStudent(attemptId)))}
          data-testid={paused ? "live-resume" : "live-pause"}
        >
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          className={controlClass}
          disabled={busy}
          onClick={async () => {
            if (await askConfirm({ message: `Submit ${name}'s ${kindWord} now? Their answers so far are graded, and they can't change them.`, action: "Submit for student" })) {
              void run(() => submitForStudent(attemptId));
            }
          }}
          data-testid="live-submit-for"
        >
          Submit for student
        </button>
      </div>
      {adding && (
        <form onSubmit={(e) => void add(e)} className="flex items-center gap-1.5" data-testid="live-add-form">
          <label htmlFor={inputId} className="text-slate-600">
            Minutes
          </label>
          <input
            id={inputId}
            type="number"
            min={1}
            max={120}
            step={1}
            required
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right tabular-nums"
          />
          <button type="submit" className={controlClass} disabled={busy}>
            Add
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="max-w-56 text-right text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Popout({
  title,
  look,
  waiting,
  waitingCount,
  serverNow,
  lastAlerts,
  periodLabels,
}: {
  title: string;
  look: LiveStudent[];
  waiting: React.ReactNode;
  waitingCount: number;
  serverNow: number;
  lastAlerts: { id: number; text: string; at: number }[];
  periodLabels: Record<string, string> | null;
}) {
  return (
    <div className="space-y-3 p-4 text-sm">
      <p className="truncate font-semibold text-slate-900">Live: {title}</p>
      {waiting}
      <p className={`rounded-lg px-3 py-2 text-base font-semibold ${look.length ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`}>
        {needsLookText(look.length, waitingCount > 0)}
      </p>
      {look.length > 0 && (
        <ul className="space-y-1">
          {look.map((s) => (
            <li key={s.studentId}>
              <span className="font-medium text-slate-900">{s.name}</span>
              {periodLabels && <span className="text-slate-500"> · {periodLabels[s.periodId]}</span>}
              <span className="text-red-800"> · {liveStatusText(s, serverNow)}</span>
            </li>
          ))}
        </ul>
      )}
      {lastAlerts.length > 0 && (
        <div>
          <p className="text-xs font-medium text-slate-500">Last alerts</p>
          <ul className="mt-1 space-y-1 text-slate-700">
            {lastAlerts.map((a) => (
              <li key={a.id}>{a.text}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function patch(s: LiveState, studentId: string, changes: Partial<LiveStudent>): LiveState {
  return { ...s, students: s.students.map((x) => (x.studentId === studentId ? { ...x, ...changes } : x)) };
}

/** One more departure on screen (until the next refresh brings the database's count). */
function bump(s: LiveState, studentId: string): LiveState {
  return { ...s, students: s.students.map((x) => (x.studentId === studentId ? { ...x, departures: x.departures + 1 } : x)) };
}

const kindWordOf = (s: LiveState) => (s.test.kind === "test" ? "test" : "quiz");
const stateNameOf = (s: LiveState, studentId: string) => s.students.find((x) => x.studentId === studentId)?.name ?? "A student";

/** A short tone (sound is off unless the teacher turns it on; remembered on this device). */
function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    osc.onended = () => void ctx.close();
  } catch {
    // No audio: the other alerts still show.
  }
}

/** Swaps the tab icon for a red one with the count; returns how to put the original back. */
function redIcon(count: number): () => void {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
  const saved = links.map((l) => l.href);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(32, 32, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 40px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(count > 9 ? "9+" : String(count), 32, 35);
  const url = canvas.toDataURL("image/png");
  let added: HTMLLinkElement | null = null;
  if (links.length === 0) {
    added = document.createElement("link");
    added.rel = "icon";
    document.head.appendChild(added);
    links.push(added);
  }
  for (const l of links) l.href = url;
  return () => {
    links.forEach((l, i) => {
      if (l === added) l.remove();
      else l.href = saved[i];
    });
  };
}

/** "Close now" for each open period shown (with a confirm); the live view refreshes after. */
function CloseNowBar({
  courseId,
  kindWord,
  periods,
  periodLabels,
  inProgress,
  onClosed,
}: {
  courseId: string;
  kindWord: string;
  periods: LivePeriod[];
  periodLabels: Record<string, string>;
  inProgress: (periodTestId: string) => number;
  onClosed: () => void;
}) {
  const { canEdit } = useClassRole();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (periods.length === 0 || !canEdit) return null;
  async function close(p: LivePeriod) {
    const label = periodLabels[p.periodId] ?? "this period";
    setError(null);
    if (!(await askCloseNow(p.id, label, kindWord, inProgress(p.id)))) return;
    setBusy(p.id);
    const r = await reach(closeTestPeriodNow(courseId, p.id));
    setBusy(null);
    if (r?.error) setError(r.error);
    else onClosed();
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="live-close-now">
      {periods.map((p) => (
        <span key={p.id} className="inline-flex items-center gap-2">
          <span className="text-slate-600">
            {periodLabels[p.periodId] ?? "Period"}:{" "}
            {p.closesAt ? (
              <>
                closes <LocalTime value={p.closesAt} />
              </>
            ) : (
              "open until you close it"
            )}
          </span>
          <button type="button" onClick={() => void close(p)} disabled={busy !== null} className={secondaryButtonClass}>
            {busy === p.id ? "Closing…" : periods.length > 1 ? `Close ${periodLabels[p.periodId] ?? "period"} now` : "Close now"}
          </button>
        </span>
      ))}
      {error && (
        <p role="alert" className="w-full text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
