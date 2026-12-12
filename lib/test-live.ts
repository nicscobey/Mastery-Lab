// The live view's rules (docs/redesign-phase-8-plan.md §8b; decisions 11,
// 12, 15). Pure functions: safe in client components, unit-tested in
// lib/test/test-live.test.ts.

/** No sign of life for this long while a test is in progress: "Lost connection". */
export const LOST_AFTER_MS = 45_000;
/** A "left" that may yet be excused (reference sheet open, or a reload) waits this long before alerting. */
export const EXCUSE_HOLD_MS = 5_500;
/** The full refresh, also run on reconnect and when the tab is visible again. */
export const REFRESH_MS = 20_000;

export type LiveStudent = {
  studentId: string;
  name: string;
  periodTestId: string;
  periodId: string;
  attemptId: string | null;
  status: "not_started" | "in_progress" | "submitted" | "submitted_by_timer" | "submitted_by_teacher";
  startedAt: string | null;
  deadlineAt: string | null;
  submittedAt: string | null;
  lastSeenAt: string | null;
  extraMinutes: number;
  answered: number;
  questions: number;
  departures: number;
  away: { since: string; reason: string | null } | null;
  lostAt: string | null;
  /** Paused by the teacher since then (the clock is stopped). */
  pausedAt: string | null;
  attemptNumber: number | null;
  attemptsAllowed: number;
  /** Locked out by wrong access codes until the teacher lets them try again. */
  codeLocked: boolean;
};

export type LiveEvent = {
  id: number;
  /** Null only for a wrong access code (no attempt yet). */
  attemptId: string | null;
  studentId: string;
  periodTestId: string;
  kind: string;
  reason: string | null;
  /** The database's decision: a reference-sheet blip (shown greyed, never counted or alerted). */
  excused: boolean;
  at: string;
  /** Who did it: "teacher" for the teacher's controls and Submit for student; "timer" when time ran out. */
  by: string | null;
  /** Minutes added (time_added). */
  minutes: number | null;
};

/** What a teacher's control returns: the attempt's clock now. */
export type AttemptClock = {
  attemptId: string;
  status: string;
  deadlineAt: string;
  pausedAt: string | null;
  serverNow: string;
};

/** closesAt null: no close time (open until "Close now"). */
export type LivePeriod = { id: string; periodId: string; opensAt: string; closesAt: string | null };

export type LiveState = {
  serverNow: string;
  test: { id: string; title: string; kind: "quiz" | "test"; timeLimitMinutes: number };
  periods: LivePeriod[];
  students: LiveStudent[];
  events: LiveEvent[];
};

type Raw = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** get_assessment_live's JSON, typed. */
export function toLiveState(raw: Raw): LiveState {
  const test = raw.test as Raw;
  return {
    serverNow: String(raw.server_now),
    test: {
      id: String(test.id),
      title: String(test.title),
      kind: test.kind === "test" ? "test" : "quiz",
      timeLimitMinutes: Number(test.time_limit_minutes),
    },
    periods: ((raw.periods as Raw[]) ?? []).map((p) => ({
      id: String(p.id),
      periodId: String(p.class_id),
      opensAt: String(p.opens_at),
      closesAt: p.closes_at === null || p.closes_at === undefined ? null : String(p.closes_at),
    })),
    students: ((raw.students as Raw[]) ?? []).map((s) => {
      const away = s.away as Raw | null;
      return {
        studentId: String(s.student_id),
        name: String(s.name ?? "Unknown student"),
        periodTestId: String(s.assignment_id),
        periodId: String(s.class_id),
        attemptId: str(s.attempt_id),
        status: (s.status as LiveStudent["status"]) ?? "not_started",
        startedAt: str(s.started_at),
        deadlineAt: str(s.deadline_at),
        submittedAt: str(s.submitted_at),
        lastSeenAt: str(s.last_seen_at),
        extraMinutes: Number(s.extra_minutes ?? 0),
        answered: Number(s.answered ?? 0),
        questions: Number(s.questions ?? 0),
        departures: Number(s.departures ?? 0),
        away: away ? { since: String(away.since), reason: str(away.reason) } : null,
        lostAt: str(s.lost_at),
        pausedAt: str(s.paused_at),
        attemptNumber: s.attempt_number === null || s.attempt_number === undefined ? null : Number(s.attempt_number),
        attemptsAllowed: Number(s.attempts_allowed ?? 1),
        codeLocked: Boolean(s.code_locked),
      };
    }),
    events: ((raw.events as Raw[]) ?? []).filter((e) => !hiddenByReload(e)).map((e) => ({
      id: Number(e.id),
      attemptId: str(e.attempt_id),
      studentId: String(e.student_id),
      periodTestId: String(e.assignment_id),
      kind: String(e.kind),
      reason: str(e.reason),
      excused: Boolean(e.excused) || e.kind === "reloaded",
      at: String(e.at),
      by: str(e.by),
      minutes: e.minutes === null || e.minutes === undefined ? null : Number(e.minutes),
    })),
  };
}

/**
 * A "left" from the page unloading that the database excused (a reload):
 * timelines show only the "reloaded" that follows it.
 */
export function hiddenByReload(e: { kind?: unknown; reason?: unknown; excused?: unknown }): boolean {
  return e.kind === "left" && e.reason === "page_left" && Boolean(e.excused);
}

export type Look = "away" | "lost" | null;

/** Why a student needs a look now: away (left and not back) or lost (no sign of life for 45 seconds). */
export function lookOf(s: LiveStudent, serverNow: number): Look {
  // Paused: the teacher knows where they are (and their page stays quiet).
  if (s.status !== "in_progress" || s.pausedAt) return null;
  if (s.away) return "away";
  if (s.lostAt) return "lost";
  const seen = s.lastSeenAt ?? s.startedAt;
  if (seen && serverNow - Date.parse(seen) >= LOST_AFTER_MS) return "lost";
  return null;
}

/** Since when they've needed a look (for the order: longest first). */
function lookSince(s: LiveStudent): string {
  return s.away?.since ?? s.lostAt ?? s.lastSeenAt ?? s.startedAt ?? "";
}

/** "Needs a look" first (longest first), then everyone else by name. */
export function liveOrder(students: LiveStudent[], serverNow: number): LiveStudent[] {
  return [...students].sort((a, b) => {
    const la = lookOf(a, serverNow) ? 0 : 1;
    const lb = lookOf(b, serverNow) ? 0 : 1;
    if (la !== lb) return la - lb;
    if (la === 0) return lookSince(a).localeCompare(lookSince(b)) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
}

export const needsLookCount = (students: LiveStudent[], serverNow: number) =>
  students.filter((s) => lookOf(s, serverNow) !== null).length;

/** "2 need a look", "1 needs a look", "Nobody needs a look". */
export function needsLookText(n: number): string {
  if (n === 0) return "Nobody needs a look";
  return n === 1 ? "1 needs a look" : `${n} need a look`;
}

/** Counts for the summary cards. */
export function liveCounts(students: LiveStudent[], serverNow: number) {
  return {
    notStarted: students.filter((s) => s.status === "not_started").length,
    inProgress: students.filter((s) => s.status === "in_progress").length,
    submitted: students.filter((s) => s.status !== "not_started" && s.status !== "in_progress").length,
    needsLook: needsLookCount(students, serverNow),
  };
}

/** How a student left, in words: "switched tab". */
export function reasonWords(reason: string | null): string {
  switch (reason) {
    case "fullscreen_exit":
      return "left full screen";
    case "tab_hidden":
      return "switched tab";
    case "window_blur":
      return "switched to another window";
    case "page_left":
      return "closed the page";
    default:
      return "left the page";
  }
}

/** A row's status in words. */
export function liveStatusText(s: LiveStudent, serverNow: number): string {
  const look = lookOf(s, serverNow);
  if (look === "away") return `Away: ${reasonWords(s.away?.reason ?? null)}`;
  if (look === "lost") return "Lost connection";
  if (s.status === "in_progress") return s.pausedAt ? "Paused" : "Working";
  if (s.status === "submitted") return "Submitted";
  if (s.status === "submitted_by_timer") return "Submitted (time ran out)";
  if (s.status === "submitted_by_teacher") return "Submitted by you";
  return "Not started";
}

/**
 * Time left on an attempt in progress, in ms: frozen at the pause while
 * paused (the deadline moves later by the time paused on Resume); null when
 * not in progress.
 */
export function timeLeftMs(s: Pick<LiveStudent, "status" | "deadlineAt" | "pausedAt">, serverNow: number): number | null {
  if (s.status !== "in_progress" || !s.deadlineAt) return null;
  const at = s.pausedAt ? Date.parse(s.pausedAt) : serverNow;
  return Math.max(0, Date.parse(s.deadlineAt) - at);
}

/** Add time: whole minutes from 1 to 120. Null when fine, else what's wrong. */
export function addMinutesProblem(minutes: number): string | null {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) return "Add from 1 to 120 minutes.";
  return null;
}

export const minutesText = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;

/** The alert: "Maya Chen left the quiz: switched tab", "Maya Chen lost connection". */
export function alertText(name: string, kindWord: string, kind: "left" | "connection_lost", reason: string | null): string {
  return kind === "connection_lost" ? `${name} lost connection` : `${name} left the ${kindWord}: ${reasonWords(reason)}`;
}

/** One line of "What's happened". */
export function logText(e: Pick<LiveEvent, "kind" | "reason" | "excused"> & Partial<Pick<LiveEvent, "by" | "minutes">>, kindWord: string): string {
  switch (e.kind) {
    case "started":
      return `started the ${kindWord}`;
    case "resumed":
      return `opened the ${kindWord} again`;
    case "reloaded":
      return "reloaded the page (not counted)";
    case "left":
      return e.excused ? "left full screen (excused: reference sheet or calculator open)" : `left: ${reasonWords(e.reason)}`;
    case "returned":
      return "came back";
    case "connection_lost":
      return "lost connection";
    case "submitted":
      return e.by === "teacher" ? "was submitted by you" : e.by === "timer" ? "submitted (time ran out)" : "submitted";
    case "time_added":
      return e.minutes ? `got ${minutesText(e.minutes)} more` : "got more time";
    case "paused":
      return "was paused";
    case "unpaused":
      return "was resumed";
    case "reference_opened":
      return "opened a reference sheet";
    case "copy_blocked":
      return "tried to copy (blocked)";
    case "page_modified":
      return "something changed the page (possibly an extension)";
    case "fullscreen_unavailable":
      return "can't use full screen on this device";
    case "code_wrong":
      return e.reason === "locked" ? "entered a wrong access code and is locked out" : "entered a wrong access code";
    case "code_unlocked":
      return "can try the access code again (you let them)";
    default:
      return e.kind;
  }
}

/** "+15 min" for a student with extra time; null without. */
export const extraTimeText = (minutes: number) => (minutes > 0 ? `+${minutes} min` : null);

/**
 * A desktop notification only when the teacher isn't looking: the live view's
 * tab is hidden or its window isn't focused, and no pop-out is open (an open
 * pop-out is always on top, so it counts as looking).
 */
export const shouldNotify = (v: { hidden: boolean; focused: boolean; popoutOpen: boolean }) =>
  (v.hidden || !v.focused) && !v.popoutOpen;

/** The tab title: "(2) Live: Unit 3 quiz" while there are unseen alerts. */
export const liveTitle = (title: string, unseen: number) => (unseen > 0 ? `(${unseen}) Live: ${title}` : `Live: ${title}`);

/** What the alerts set-up shows for the browser's permission. */
export type AlertsState = "unsupported" | "ask" | "on" | "blocked";
export function alertsState(permission: NotificationPermission | "unsupported"): AlertsState {
  if (permission === "unsupported") return "unsupported";
  if (permission === "granted") return "on";
  if (permission === "denied") return "blocked";
  return "ask";
}

/** The periods to show: open now, or with someone still working (extra time past the close). */
export function openPeriods(state: LiveState, serverNow: number): LivePeriod[] {
  return state.periods.filter(
    (p) =>
      Date.parse(p.opensAt) <= serverNow &&
      (p.closesAt === null || Date.parse(p.closesAt) > serverNow || state.students.some((s) => s.periodTestId === p.id && s.status === "in_progress")),
  );
}

/** Whether the "Open live view" link shows for a period: open now, or someone still working. */
export const periodIsLive = (opensAt: string, closesAt: string | null, inProgress: number, now: number) =>
  Date.parse(opensAt) <= now && (closesAt === null || Date.parse(closesAt) > now || inProgress > 0);

/** Which browser's steps to show for alerts. Chrome-based browsers say "Chrome" or "Edg" in their user agent; Safari doesn't. */
export type AlertsBrowser = "safari" | "chrome" | "edge" | "firefox" | "other";
export function alertsBrowser(userAgent: string): AlertsBrowser {
  if (/Edg\//.test(userAgent)) return "edge";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/Chrome\/|Chromium\/|CriOS\//.test(userAgent)) return "chrome";
  if (/Safari\//.test(userAgent) && /Version\//.test(userAgent)) return "safari";
  return "other";
}

/**
 * What a click on "Turn on test alerts" ended in.
 * - Safari (WebKit) with "Allow websites to ask for permission to send
 *   notifications" off answers "denied" at once without asking, and leaves
 *   Notification.permission at "default": that's "not asked", not blocked.
 * - "default" comes back when the prompt was closed, or (answered this fast)
 *   never shown.
 */
export type AlertsOutcome = "on" | "blocked" | "not_asked" | "dismissed" | "unsupported" | "insecure" | "error";
export const NO_PROMPT_MS = 400;
export function alertsOutcome(
  result: NotificationPermission,
  elapsedMs: number,
  permissionAfter: NotificationPermission = result,
): AlertsOutcome {
  if (result === "granted") return "on";
  if (result === "denied") return permissionAfter === "denied" ? "blocked" : "not_asked";
  return elapsedMs < NO_PROMPT_MS ? "not_asked" : "dismissed";
}

/** A departure or lost connection that was alerted, for desktop notifications. */
export type AlertedDeparture = {
  at: number;
  studentId: string;
  attemptId: string;
  name: string;
  kind: "left" | "connection_lost";
  reason: string | null;
};

export const BURST_MS = 10_000;
/** Different students, not events. */
export const BURST_COUNT = 4;

/** One notification per attempt: a new one for the same student replaces it (and pops up again). */
export const studentTag = (attemptId: string) => `stemwise-attempt:${attemptId}`;
export const SUMMARY_TAG = "stemwise-live-summary";

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "4 students left Unit 2 Test: Maya, Jordan, Ava, +1" */
export function summaryText(burst: AlertedDeparture[], testTitle: string): string {
  const names: string[] = [];
  for (const d of burst) if (!names.includes(d.studentId)) names.push(d.studentId);
  const nameOf = (id: string) => firstName(burst.find((d) => d.studentId === id)!.name);
  const shown = names.slice(0, 3).map(nameOf);
  const more = names.length > 3 ? [`+${names.length - 3}`] : [];
  const kinds = new Set(burst.map((d) => d.kind));
  const what =
    kinds.size > 1
      ? `left or lost connection in ${testTitle}`
      : kinds.has("left")
        ? `left ${testTitle}`
        : `lost connection in ${testTitle}`;
  return `${names.length} students ${what}: ${[...shown, ...more].join(", ")}`;
}

/**
 * The desktop notification for a new departure, given the recent ones:
 * - 4 or more different students within 10 seconds: one summary (replacing
 *   the earlier summary), and the burst's own notifications close. Students
 *   are counted, not events: one student's several departures (a "left" and
 *   its page-hidden pair, or leaving twice) count once;
 * - otherwise one per student, tagged by attempt so it replaces that
 *   student's earlier alert, with renotify so it still pops up.
 */
export function planNotification(
  recent: AlertedDeparture[],
  next: AlertedDeparture,
  kindWord: string,
  testTitle: string,
):
  | { recent: AlertedDeparture[]; show: { kind: "student"; tag: string; title: string; studentId: string } }
  | { recent: AlertedDeparture[]; show: { kind: "summary"; tag: string; title: string }; close: string[] } {
  const burst = [...recent.filter((d) => next.at - d.at < BURST_MS), next];
  const students = new Set(burst.map((d) => d.studentId));
  if (students.size >= BURST_COUNT) {
    return {
      recent: burst,
      show: { kind: "summary", tag: SUMMARY_TAG, title: summaryText(burst, testTitle) },
      close: [...new Set(burst.map((d) => studentTag(d.attemptId)))],
    };
  }
  return {
    recent: burst,
    show: {
      kind: "student",
      tag: studentTag(next.attemptId),
      title: alertText(next.name, kindWord, next.kind, next.reason),
      studentId: next.studentId,
    },
  };
}
