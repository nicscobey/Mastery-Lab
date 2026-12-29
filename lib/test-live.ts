// The live view's rules (docs/redesign-phase-8-plan.md §8b; decisions 11,
// 12, 15). Pure functions: safe in client components, unit-tested in
// lib/test/test-live.test.ts.

/** No sign of life for this long while a test is in progress: "Lost connection". */
export const LOST_AFTER_MS = 45_000;
/** A "left" that may yet be excused (reference sheet open, or a reload) waits this long before alerting. */
export const EXCUSE_HOLD_MS = 5_500;
/** The full refresh, also run on reconnect and when the tab is visible again. */
export const REFRESH_MS = 20_000;
/**
 * While a student on screen is away, the full refresh also runs this often,
 * so a return shows within a few seconds even if its live message never
 * arrives (docs/review/live-return.md).
 */
export const AWAY_REFRESH_MS = 2_500;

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
  /** Left, and locked out until a teacher lets them back in. `back`: they're on the page, waiting, since then; null: still away. */
  locked: { at: string; from: string; reason: string | null; back: string | null } | null;
  /** The server's time of the lock above: a live message from before it is stale. */
  lockAsOf: string;
  /** Student view's Test student: listed last, in no count, never alerted. */
  isTest?: boolean;
  /**
   * The newest event whose effect on "away" and "lost" this row already
   * shows: a live message about an older event is stale and must not undo it
   * (a late "left" after a "returned", or a refresh read before her return).
   */
  awayAsOf: number;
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
  /** Leaving locked them out, or opening it again did. */
  locked?: boolean;
  /** Back on the page, but locked out. */
  waiting?: boolean;
  /** The one 5-second return: how many seconds they were gone, when they made it. */
  slip?: boolean;
  backAfter?: number | null;
  /** Who did it (let_in). */
  byId?: string | null;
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
  /** The teacher looking. */
  me: string | null;
  test: { id: string; title: string; kind: "quiz" | "test"; timeLimitMinutes: number };
  periods: LivePeriod[];
  students: LiveStudent[];
  events: LiveEvent[];
};

type Raw = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

const toLock = (r: Raw): LiveStudent["locked"] =>
  r.locked_at ? { at: String(r.locked_at), from: String(r.locked_from ?? r.locked_at), reason: str(r.locked_reason), back: str(r.back_at) } : null;

/** get_assessment_live's JSON, typed. */
export function toLiveState(raw: Raw): LiveState {
  const test = raw.test as Raw;
  // The snapshot shows every event up to its newest one for each student.
  const newest = new Map<string, number>();
  for (const e of (raw.events as Raw[]) ?? []) {
    const id = Number(e.id);
    const who = String(e.student_id);
    if (id > (newest.get(who) ?? 0)) newest.set(who, id);
  }
  const slips = new Set(((raw.events as Raw[]) ?? []).filter((e) => e.slip === true).map((e) => Number(e.id)));
  return {
    serverNow: String(raw.server_now),
    me: str(raw.me),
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
        locked: toLock(s),
        lockAsOf: String(raw.server_now),
        isTest: s.is_test === true,
        awayAsOf: newest.get(String(s.student_id)) ?? 0,
      };
    }),
    events: ((raw.events as Raw[]) ?? []).filter((e) => !hiddenByReload(e) && !(e.kind === "returned" && slips.has(Number(e.excuses_event_id)))).map((e) => ({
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
      locked: e.locked === true,
      waiting: e.waiting === true,
      slip: e.slip === true,
      backAfter: e.back_after === null || e.back_after === undefined ? null : Number(e.back_after),
      byId: str(e.by_id),
    })),
  };
}

/** A live message on a period's channel (record_assessment_event and friends). */
export type LiveMessage = {
  kind: string;
  event_id?: number;
  attempt_id: string | null;
  student_id: string;
  reason?: string | null;
  may_be_excused?: boolean;
  excuses_event_id?: number | null;
  by?: string | null;
  by_id?: string | null;
  locked?: boolean;
  waiting?: boolean;
  slip?: boolean;
  /** kind "lock": the attempt's lock as it is now (locked_at null: let back in, or it was a reload). */
  locked_at?: string | null;
  locked_from?: string | null;
  back_at?: string | null;
  at: string;
};

/** Kinds shown in "What's happened". */
export const LOGGED_KINDS = new Set([
  "started",
  "resumed",
  "reloaded",
  "left",
  "returned",
  "connection_lost",
  "submitted",
  "reference_opened",
  "copy_blocked",
  "page_modified",
  "fullscreen_unavailable",
  "time_added",
  "paused",
  "unpaused",
  "code_wrong",
  "code_unlocked",
  "locked",
  "let_in",
  "file_opened",
  "panel_esc",
]);

/** Kinds that change whether a student is away or lost. */
const AWAY_KINDS = new Set(["left", "returned", "reloaded", "connection_lost", "let_in"]);

function patchStudent(s: LiveState, studentId: string, changes: Partial<LiveStudent>): LiveState {
  return { ...s, students: s.students.map((x) => (x.studentId === studentId ? { ...x, ...changes } : x)) };
}

/**
 * One live message applied to the state (pure; alerts are the caller's).
 * A message about an event older than what the row already shows (awayAsOf)
 * still goes in the log but never changes away or lost: messages can arrive
 * out of order, and a refresh can carry a newer state than a late message.
 */
export function applyMessage(s: LiveState, m: LiveMessage): LiveState {
  if (m.kind === "seen") return patchStudent(s, m.student_id, { lastSeenAt: m.at, lostAt: null });
  const before = s.students.find((x) => x.studentId === m.student_id);
  if (m.kind === "lock") {
    if (!before || Date.parse(m.at) < Date.parse(before.lockAsOf)) return s;
    return patchStudent(s, m.student_id, { locked: toLock({ ...m, locked_reason: m.reason }), lockAsOf: m.at });
  }
  const stale = AWAY_KINDS.has(m.kind) && !!m.event_id && !!before && m.event_id <= before.awayAsOf;
  let next = patchStudent(s, m.student_id, m.kind === "connection_lost" || m.kind === "code_wrong" || m.kind === "code_unlocked" || m.kind === "let_in" ? {} : { lastSeenAt: m.at });
  if (m.event_id && LOGGED_KINDS.has(m.kind)) {
    const e: LiveEvent = {
      id: m.event_id,
      attemptId: m.attempt_id,
      studentId: m.student_id,
      periodTestId: before?.periodTestId ?? "",
      kind: m.kind,
      reason: m.reason ?? null,
      excused: m.kind === "reloaded",
      at: m.at,
      by: m.by ?? null,
      minutes: null,
      locked: m.locked === true,
      waiting: m.waiting === true,
      slip: m.slip === true,
      backAfter: null,
      byId: m.by_id ?? null,
    };
    // Kept newest first, whatever order the messages came in.
    next = { ...next, events: [e, ...next.events.filter((x) => x.id !== e.id)].sort((a, b) => b.id - a.id).slice(0, 200) };
  }
  if (m.kind === "returned" && m.excuses_event_id) {
    const slip = next.events.find((x) => x.id === m.excuses_event_id)?.slip;
    next = {
      ...next,
      events: next.events
        // The line for a 5-second return says that they came back.
        .filter((x) => !(slip && x.id === m.event_id))
        .map((x) => (x.id === m.excuses_event_id ? { ...x, excused: true, backAfter: Math.max(0, (Date.parse(m.at) - Date.parse(x.at)) / 1000) } : x)),
    };
  }
  // A reload: the "left" it excuses leaves the log (the "reloaded" stands for it).
  if (m.kind === "reloaded" && m.excuses_event_id) next = { ...next, events: next.events.filter((x) => x.id !== m.excuses_event_id) };
  if (m.kind === "code_wrong" && m.reason === "locked") next = patchStudent(next, m.student_id, { codeLocked: true });
  if (m.kind === "code_unlocked") next = patchStudent(next, m.student_id, { codeLocked: false });
  if (stale || !AWAY_KINDS.has(m.kind)) return next;
  const asOf = m.event_id ? { awayAsOf: m.event_id } : {};
  if (m.kind === "left") return patchStudent(next, m.student_id, { away: { since: m.at, reason: m.reason ?? null }, ...asOf });
  if (m.kind === "connection_lost") return patchStudent(next, m.student_id, { lostAt: m.at, ...asOf });
  return patchStudent(next, m.student_id, { away: null, lostAt: null, ...asOf });
}

/**
 * A full refresh's state with the live messages that came while it was
 * loading applied on top: a refresh read before a student's return must not
 * put her back to "Away" (stale ones are skipped by applyMessage).
 */
export function withMessagesSince(snapshot: LiveState, messages: LiveMessage[]): LiveState {
  return messages.reduce(applyMessage, snapshot);
}

/** Someone on screen is away right now: refresh often until they're back. */
export function anyoneAway(students: LiveStudent[]): boolean {
  return students.some((s) => s.status === "in_progress" && !s.pausedAt && (s.locked ? s.locked.back === null : s.away !== null));
}

/**
 * A "left" from the page unloading that the database excused (a reload):
 * timelines show only the "reloaded" that follows it.
 */
export function hiddenByReload(e: { kind?: unknown; reason?: unknown; excused?: unknown }): boolean {
  return e.kind === "left" && e.reason === "page_left" && Boolean(e.excused);
}

export type Look = "away" | "lost" | "waiting" | null;

/** Why a student needs a look now: waiting (locked out, and back on the page), away (left and not back) or lost (no sign of life for 45 seconds). */
export function lookOf(s: LiveStudent, serverNow: number): Look {
  if (s.status === "in_progress" && s.locked) return s.locked.back ? "waiting" : "away";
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
  return s.locked?.back ?? s.locked?.from ?? s.away?.since ?? s.lostAt ?? s.lastSeenAt ?? s.startedAt ?? "";
}

/** "Needs a look" first (longest first), then everyone else by name; the Test student last. */
export function liveOrder(students: LiveStudent[], serverNow: number): LiveStudent[] {
  return [...students].sort((a, b) => {
    if (Boolean(a.isTest) !== Boolean(b.isTest)) return a.isTest ? 1 : -1;
    const la = lookOf(a, serverNow) ? 0 : 1;
    const lb = lookOf(b, serverNow) ? 0 : 1;
    if (la !== lb) return la - lb;
    const wait = Number(lookOf(b, serverNow) === "waiting") - Number(lookOf(a, serverNow) === "waiting");
    if (wait !== 0) return wait;
    if (la === 0) return lookSince(a).localeCompare(lookSince(b)) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
}

export const needsLookCount = (students: LiveStudent[], serverNow: number) =>
  students.filter((s) => !s.isTest && lookOf(s, serverNow) !== null).length;

/** Locked out and back on the page: only a teacher can let them in. Longest first; never the Test student. */
export const waitingStudents = (students: LiveStudent[], serverNow: number) =>
  students
    .filter((s) => !s.isTest && lookOf(s, serverNow) === "waiting")
    .sort((a, b) => a.locked!.back!.localeCompare(b.locked!.back!) || a.name.localeCompare(b.name));

/** "2 waiting to get back in". */
export const waitingText = (n: number) => `${n} waiting to get back in`;
/** "Let both back in"; for one, there's the button beside their name. */
export const letAllText = (n: number) => (n === 2 ? "Let both back in" : `Let all ${n} back in`);

/** "Switched tab for 1:12. Waiting 2:05. 26:35 left." */
export function waitingLine(w: { reason: string | null; from: string; back: string; deadlineAt: string | null; pausedAt?: string | null }, kindWord: string, serverNow: number): string {
  const what = lockWords(w.reason, kindWord);
  const gone = Date.parse(w.back) - Date.parse(w.from);
  const left = w.deadlineAt ? Math.max(0, Date.parse(w.deadlineAt) - (w.pausedAt ? Date.parse(w.pausedAt) : serverNow)) : null;
  return [
    `${what[0].toUpperCase()}${what.slice(1)}${w.reason === "opened_again" ? "" : ` for ${clock(gone)}`}.`,
    `Waiting ${clock(serverNow - Date.parse(w.back))}.`,
    ...(left === null ? [] : [`${clock(left)} left.`]),
  ].join(" ");
}
const clock = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return t >= 3600 ? `${Math.floor(t / 3600)}:${two(Math.floor((t % 3600) / 60))}:${two(t % 60)}` : `${Math.floor(t / 60)}:${two(t % 60)}`;
};
const lockWords = (reason: string | null, kindWord: string) => (reason === "opened_again" ? `opened the ${kindWord} again` : reasonWords(reason));

/** "2 need a look", "1 needs a look", "Nobody needs a look"; under those waiting, "2 more need a look". */
export function needsLookText(n: number, more = false): string {
  if (more && n > 0) return n === 1 ? "1 more needs a look" : `${n} more need a look`;
  if (n === 0) return "Nobody needs a look";
  return n === 1 ? "1 needs a look" : `${n} need a look`;
}

/** Counts for the summary cards. */
export function liveCounts(all: LiveStudent[], serverNow: number) {
  const students = all.filter((s) => !s.isTest);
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
    case "other_app":
      return "opened another app";
    case "mac_slept":
      return "the Mac went to sleep";
    case "user_switched":
      return "switched to another account on the Mac";
    case "lock_ended":
      return "turned off the lock";
    case "not_full_screen":
      return "didn't go to full screen in time";
    default:
      return "left the page";
  }
}

/** A row's status in words. */
export function liveStatusText(s: LiveStudent, serverNow: number): string {
  const look = lookOf(s, serverNow);
  if (look === "waiting") return "Waiting for you";
  if (look === "away") return `Away: ${s.locked ? lockWords(s.locked.reason, "test") : reasonWords(s.away?.reason ?? null)}`;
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
  if (reason === "opened_again") return `${name} opened the ${kindWord} again and is waiting for you`;
  return kind === "connection_lost" ? `${name} lost connection` : `${name} left the ${kindWord}: ${reasonWords(reason)}`;
}

/** One line of "What's happened". */
export function logText(e: Pick<LiveEvent, "kind" | "reason" | "excused"> & Partial<Pick<LiveEvent, "by" | "minutes" | "locked" | "waiting" | "slip" | "backAfter" | "byId">>, kindWord: string, me: string | null = null): string {
  switch (e.kind) {
    case "started":
      return `started the ${kindWord}`;
    case "resumed":
      return `opened the ${kindWord} again${e.locked ? ". Waiting for you" : ""}`;
    case "reloaded":
      return "reloaded the page (not counted)";
    case "left":
      if (e.excused && e.slip) {
        const n = Math.max(1, Math.round(e.backAfter ?? 1));
        return `${e.reason === "fullscreen_exit" ? "lost full screen" : "had something open over the page"} for ${n} ${n === 1 ? "second" : "seconds"} and came back. Not locked out`;
      }
      return e.excused ? "left full screen (excused: reference sheet or calculator open)" : `left: ${reasonWords(e.reason)}${e.locked ? ". Locked out" : ""}`;
    case "locked":
      return e.reason === "fullscreen_exit" || e.reason === "window_blur" ? "wasn't back in 5 seconds. Locked out" : `left: ${reasonWords(e.reason)}. Locked out`;
    case "file_opened":
      return "opened the window for choosing a file";
    case "panel_esc":
      return "pressed Esc on the calculator or another box, which closed full screen (not counted)";
    case "let_in":
      return e.byId && e.byId === me ? "was let back in by you" : "was let back in";
    case "returned":
      return e.waiting ? "came back. Waiting for you" : "came back";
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

/** Whose settings can hold an alert back: a Mac's or a Windows computer's. Null when it can't be told, and then both are shown. An iPad calls itself a Mac, but has a touch screen. */
export type AlertsComputer = "mac" | "windows" | null;
export function alertsComputer(userAgent: string, touchPoints: number): AlertsComputer {
  if (/Windows NT/.test(userAgent)) return "windows";
  return /Macintosh/.test(userAgent) && touchPoints <= 1 ? "mac" : null;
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
