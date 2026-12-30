// Rules and labels for the test builder (docs/redesign-phase-8-plan.md, 8a).
// Pure functions: safe to import from client components, and unit-tested in
// lib/test/test-rules.test.ts. The database checks the same rules; these let
// the page say what's wrong before saving.

import { canDraw, nearestDrawable, poolSize, type DrawPool } from "./passage-draw";
import { atMostTwoDecimals } from "@/lib/two-decimals";

export const MIN_TIME_LIMIT = 1;
export const MAX_TIME_LIMIT = 300;
export const MAX_DRAW = 50;
export const MAX_POINTS = 100;
export const MAX_ITEMS = 200;

/** A random block whose N can't be made from whole passage groups (as private.test_items_problem says it). */
export const PASSAGE_GROUPS_PROBLEM =
  "A random block can't be made from whole passage groups. Change how many it draws, or add questions that don't use a passage to its skill.";

export type TestKind = "quiz" | "test";

/** One line of a test: a picked question, or "N random from a skill". */
export type BuilderItem =
  | { kind: "question"; questionId: string; points: number }
  | { kind: "random"; objectiveId: string; count: number; points: number };

/** "Quiz" or "Test". */
export const kindLabel = (kind: TestKind) => (kind === "test" ? "Test" : "Quiz");

/** Questions each student gets: a random block counts as its N. */
export const questionCount = (items: BuilderItem[]) =>
  items.reduce((n, i) => n + (i.kind === "random" ? i.count : 1), 0);

/** Total points: a random block gives N × its points. */
export const totalPoints = (items: BuilderItem[]) =>
  roundPoints(items.reduce((n, i) => n + (i.kind === "random" ? i.count * i.points : i.points), 0));

const roundPoints = (n: number) => Math.round(n * 100) / 100;

/** "1 point", "2.5 points". */
export const pointsLabel = (n: number) => `${roundPoints(n)} ${n === 1 ? "point" : "points"}`;

/** "1 question", "12 questions". */
export const questionsLabel = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;

/** Points must be more than 0 and at most 100, in hundredths. */
export function pointsProblem(points: number): string | null {
  if (!Number.isFinite(points) || points <= 0) return "Points must be more than 0.";
  if (points > MAX_POINTS) return `Points can be at most ${MAX_POINTS}.`;
  if (!atMostTwoDecimals(points)) return "Use at most two decimal places for points.";
  return null;
}

/**
 * What's wrong with "N random from a skill" (null = fine). `pool`: how many
 * questions it can draw, or each group's size when some share a passage (a
 * passage's questions are drawn together, so N must be made exactly).
 */
export function randomBlockProblem(count: number, pool: DrawPool): string | null {
  if (!Number.isInteger(count) || count < 1) return "Draw at least 1 question.";
  if (count > MAX_DRAW) return `Draw at most ${MAX_DRAW} questions from one skill.`;
  const size = poolSize(pool);
  if (count > size) {
    return size === 0
      ? "This skill has no questions left to draw from."
      : `This skill has only ${questionsLabel(size)} to draw from.`;
  }
  if (!canDraw(pool, count)) {
    const { below, above } = nearestDrawable(pool, count, Math.min(MAX_DRAW, size));
    const tries = [below, above].filter((n): n is number => n !== null);
    const instead = tries.length ? `Draw ${tries.join(" or ")} instead, or add` : "Add";
    return `A passage's questions are drawn together, so ${count} can't be made exactly from this skill. ${instead} questions that don't use a passage.`;
  }
  return null;
}

/** "1–300 minutes" as a whole number, or what's wrong. */
export function timeLimitProblem(minutes: number): string | null {
  if (!Number.isInteger(minutes) || minutes < MIN_TIME_LIMIT || minutes > MAX_TIME_LIMIT) {
    return `The time limit must be a whole number of minutes from ${MIN_TIME_LIMIT} to ${MAX_TIME_LIMIT}.`;
  }
  return null;
}

/**
 * Why the test can't be published yet (null = it can). `pools` gives each
 * random block's skill its pool size; `drafts` the picked questions that are
 * drafts.
 */
export function publishProblem(items: BuilderItem[], pools: Map<string, DrawPool>, drafts: Set<string>): string | null {
  if (items.length === 0) return "Add at least one question before publishing.";
  if (items.some((i) => i.kind === "question" && drafts.has(i.questionId))) {
    return "A draft question is on this assessment. Activate it on its skill page, or take it off the assessment.";
  }
  for (const i of items) {
    if (i.kind !== "random") continue;
    const pool = pools.get(i.objectiveId) ?? 0;
    if (i.count > poolSize(pool)) return "A random block asks for more questions than its skill has.";
    if (!canDraw(pool, i.count)) return PASSAGE_GROUPS_PROBLEM;
  }
  return null;
}

/** Swaps an item with its neighbor (up or down); the same list when at the edge. */
export function moveItem<T>(items: T[], index: number, direction: "up" | "down"): T[] {
  const other = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= items.length || other < 0 || other >= items.length) return items;
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** The items as set_test_items takes them. */
export const itemsPayload = (items: BuilderItem[]) =>
  items.map((i) =>
    i.kind === "question"
      ? { kind: "question", question_id: i.questionId, points: i.points }
      : { kind: "random", objective_id: i.objectiveId, count: i.count, points: i.points },
  );

/** A row of assessment_items. */
export type ItemRow = { kind: string; question_id: string | null; objective_id: string | null; draw_count: number | null; points: number };

/** The items as saved now. */
export const itemRows = (rows: ItemRow[]): BuilderItem[] =>
  rows.map((i) =>
    i.kind === "question"
      ? { kind: "question", questionId: i.question_id as string, points: Number(i.points) }
      : { kind: "random", objectiveId: i.objective_id as string, count: Number(i.draw_count), points: Number(i.points) },
  );

/** Reads and checks the items a browser sent (null = malformed). */
export function readItems(value: unknown, isId: (v: string) => boolean): BuilderItem[] | null {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) return null;
  const items: BuilderItem[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    const points = Number(r.points);
    if (pointsProblem(points)) return null;
    if (r.kind === "question" && typeof r.questionId === "string" && isId(r.questionId)) {
      items.push({ kind: "question", questionId: r.questionId, points });
    } else if (
      r.kind === "random" &&
      typeof r.objectiveId === "string" &&
      isId(r.objectiveId) &&
      Number.isInteger(r.count) &&
      (r.count as number) >= 1 &&
      (r.count as number) <= MAX_DRAW
    ) {
      items.push({ kind: "random", objectiveId: r.objectiveId, count: r.count as number, points });
    } else {
      return null;
    }
  }
  const picked = items.filter((i) => i.kind === "question").map((i) => i.questionId);
  const blocks = items.filter((i) => i.kind === "random").map((i) => i.objectiveId);
  if (new Set(picked).size !== picked.length || new Set(blocks).size !== blocks.length) return null;
  return items;
}

/** When students see their results in a period. */
export type ReleaseRule = "after_close" | "on_submit" | "manual";

export const RELEASE_CHOICES: [ReleaseRule, string][] = [
  ["after_close", "After the window closes"],
  ["on_submit", "Right after they submit"],
  ["manual", "When you release them"],
];

/** "After the window closes", … (the period row's summary). */
export const releaseLabel = (rule: ReleaseRule) => RELEASE_CHOICES.find(([r]) => r === rule)?.[1] ?? "After the window closes";

/** "12 not started · 3 in progress · 9 submitted", with "2 missing" once the window has closed. */
export function periodCountsText(c: { notStarted: number; inProgress: number; submitted: number; missing: number }): string {
  return [
    `${c.notStarted} not started`,
    `${c.inProgress} in progress`,
    `${c.submitted} submitted`,
    c.missing > 0 && `${c.missing} missing`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The skill page's note on a held question. */
export const heldNote = (testTitle: string, assigned: boolean) =>
  assigned ? `Held for ${testTitle} until it closes` : `Held for ${testTitle} (not assigned yet)`;

// Results (docs/redesign-phase-8-plan.md, 8a) ----------------------------

/** The middle score (the mean of the middle two for an even count); null for none. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The mean; null for none. */
export const average = (values: number[]) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);

/** "83%", "82.5%". */
export const percentLabel = (pct: number) => `${Math.round(pct * 10) / 10}%`;

/** "17 / 20" (points to two places at most). */
export const scoreLabel = (earned: number, possible: number) => `${Math.round(earned * 100) / 100} / ${Math.round(possible * 100) / 100}`;

/** Time used: "32 min", "under 1 min", "1 h 5 min". */
export function durationLabel(startedAt: string, endedAt: string): string {
  const minutes = Math.floor((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** How long a pause lasted: "45 s", "3 min", "1 h 5 min". */
export function pausedLabel(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Extra time on one test: "Their usual extra time", "None", "1.5×". */
export const TEST_TIME_CHOICES: [string, string][] = [
  ["standing", "Their usual extra time"],
  ["1", "None on this assessment"],
  ...[1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].map((m): [string, string] => [String(m), `${m}×`]),
];

/**
 * Students who can still take the test in a period: working now (paused
 * too), or before their own close time (their window, an extra attempt,
 * extra time) with an attempt left (null attempts allowed: unlimited).
 */
export function stillTakingCount(
  rows: { removed: boolean; status: TestStudentStatus; pastClose: boolean; attemptsUsed: number; attemptsAllowed: number | null }[],
): number {
  return rows.filter(
    (r) => !r.removed && r.status !== "excused" && (r.status === "in_progress" || (!r.pastClose && (r.attemptsAllowed === null || r.attemptsUsed < r.attemptsAllowed))),
  ).length;
}

/** Submitted papers with every answer graded, those still waiting, and whether some questions score themselves. */
export type StillGrading = { done: number; waiting: number; soFar: boolean };

/** The confirm before "Release results". With answers shown and students still able to take it, it asks about the answers. */
export function releaseConfirmText(periodLabel: string, kindWord: string, showAnswers: boolean, stillTaking: number, grading?: StillGrading): string {
  if (showAnswers && stillTaking > 0) {
    return `${stillTaking} ${stillTaking === 1 ? "student" : "students"} can still take this ${kindWord}. Release answers anyway?`;
  }
  if (grading && grading.waiting > 0) {
    const { done, waiting, soFar } = grading;
    const now = done === 0 ? "" : `${done} ${done === 1 ? "student sees" : "students see"} their final score${showAnswers ? " and the answers" : ""} now. `;
    const who = done === 0 ? `${waiting} ${waiting === 1 ? "student" : "students"}` : waiting;
    return `Release results in ${periodLabel}? ${now}${who} still ${waiting === 1 ? "has" : "have"} answers for you to grade: they see ${soFar ? "a score so far, and their final score" : "their score"} as soon as you finish.`;
  }
  return `Release results in ${periodLabel}? Students who have submitted see their scores${showAnswers ? " and the answers" : ""} now.`;
}

/** A student whose own later date outlasts "Close now", and whether they're taking it. */
export type OwnDate = { name: string; until: string; taking: boolean };

/**
 * "Close now" confirm: who is taking it now ends as if time ran out; extra
 * time keeps only its extra minutes after the close. Students with a date of
 * their own keep it (docs/redesign-phase-8-plan.md, D), so it names them.
 * `own`: null when they couldn't be read. `inProgress` counts everyone taking
 * it. `when` writes a date.
 */
export function closeNowAsk(periodLabel: string, kindWord: string, inProgress: number, own: OwnDate[] | null, when: (iso: string) => string): { message: string; points?: string[]; after?: string } {
  const ending = Math.max(0, inProgress - (own ?? []).filter((s) => s.taking).length);
  if (own?.length === 0) return { message: closeNowConfirmText(periodLabel, kindWord, ending) };
  const [question, ...rest] = closeNowConfirmText(periodLabel, kindWord, ending).split("? ");
  const others = rest.join("? ").replace("Nobody can start it after this.", "").trim();
  const change = "remove their different dates under Periods & results.";
  if (own === null) {
    return {
      message: `${question}? Nobody can start it after this, unless you gave them a later date of their own.${others && ` ${others}`}`,
      after: `To close it for them too, ${change}`,
    };
  }
  const shown = own.length > NAMED + 1 ? own.slice(0, NAMED) : own;
  const more = own.length - shown.length;
  const one = own.length === 1;
  return {
    message: `${question}? ${others && `${others} `}Nobody can start it after this, except ${one ? "a student with their own later date" : `${own.length} students with their own later dates`}:`,
    points: [...shown.map((s) => `${s.name}: until ${when(s.until)}${s.taking ? " (taking it now)" : ""}`), ...(more > 0 ? [`and ${more} more`] : [])],
    after: `To close it for ${one ? "them" : "any of them"} too, ${change}`,
  };
}
const NAMED = 6;

function closeNowConfirmText(periodLabel: string, kindWord: string, inProgress: number): string {
  const taking =
    inProgress > 0
      ? ` ${inProgress} ${inProgress === 1 ? "student is" : "students are"} taking it: their answers are submitted now, as if time ran out (students with extra time get only their extra minutes).`
      : "";
  return `Close this ${kindWord} in ${periodLabel} now? Nobody can start it after this.${taking}`;
}

/** Can "Close now" be offered: opened, not archived, and not closed yet. */
export const canCloseNow = (opensAt: string, closesAt: string | null, archived: boolean, now: number) =>
  !archived && Date.parse(opensAt) <= now && (closesAt === null || Date.parse(closesAt) > now);

/** "Left the test" count: "Never", "Once", "3 times". */
export const departuresLabel = (n: number) => (n === 0 ? "Never" : n === 1 ? "Once" : `${n} times`);

export type TestStudentStatus = "submitted" | "missing" | "in_progress" | "not_started" | "excused";

/** The status words on results and in Grades. */
export function testStatusText(status: TestStudentStatus, byTimer = false, extra: { byTeacher?: boolean; paused?: boolean } = {}): string {
  if (status === "submitted") return byTimer ? "Submitted (time ran out)" : extra.byTeacher ? "Submitted by you" : "Submitted";
  if (status === "excused") return "Excused";
  if (status === "missing") return "Missing";
  if (status === "in_progress") return extra.paused ? "Paused" : "In progress";
  return "Not started";
}

/**
 * One line of a timeline, from an assessment_events row. `excused` is the
 * database's decision (never the page's): a reference-sheet blip.
 */
export function eventText(kind: string, detail: Record<string, unknown>, excused = false): string {
  const reason = detail.reason as string | undefined;
  const why =
    reason === "fullscreen_exit"
      ? "left full screen"
      : reason === "tab_hidden"
        ? "switched tabs"
        : reason === "window_blur"
          ? "switched windows"
          : reason === "page_left"
            ? "closed or left the page"
            : reason === "other_app"
              ? "opened another app"
              : reason === "mac_slept"
                ? "the Mac went to sleep"
                : reason === "user_switched"
                  ? "switched to another account on the Mac"
                  : reason === "lock_ended"
                    ? "turned off the lock"
                    : reason === "not_full_screen"
                      ? "didn't go to full screen in time"
                      : null;
  switch (kind) {
    case "started":
      return "Started";
    case "resumed":
      return detail.locked ? "Opened it again. Locked out until let back in" : "Opened it again (resumed)";
    case "reloaded":
      return "Reloaded the page (not counted)";
    case "answered":
      return "Answered";
    case "left":
      if (excused && detail.slip) return why ? `Away for a moment, and back within 5 seconds: ${why}` : "Away for a moment, and back within 5 seconds";
      if (excused) return "Left full screen (excused: reference sheet or calculator open)";
      return `${why ? `Left the test: ${why}` : "Left the test"}${detail.locked ? ". Locked out" : ""}`;
    case "locked":
      return detail.reason === "window_blur" || detail.reason === "fullscreen_exit" ? "Wasn't back in 5 seconds. Locked out" : `Left the test${why ? `: ${why}` : ""}. Locked out`;
    case "file_opened":
      return "Opened the window for choosing a file";
    case "file_closed":
      return "Closed the window for choosing a file";
    case "panel_esc":
      return "Pressed Esc on the calculator or another box, which closed full screen (not counted)";
    case "let_in":
      return "Was let back in";
    case "returned":
      return detail.waiting ? "Came back. Waiting to be let in" : "Came back";
    case "reference_opened":
      return "Opened a reference sheet or the calculator";
    case "reference_closed":
      return "Closed the reference sheets and calculator";
    case "connection_lost":
      return "Lost connection";
    case "copy_blocked":
      return "Tried to copy (blocked)";
    case "page_modified":
      return "Something changed the page (possibly a browser extension)";
    case "fullscreen_unavailable":
      return "Full screen wasn't available on this device";
    case "submitted":
      if (detail.by === "teacher") return "Submitted by you";
      if (detail.by === "timer") {
        if (detail.reason === "still_paused") return "Submitted automatically: still paused a day after the close";
        if (detail.reason === "closed") return "Submitted when you closed the test";
        return "Submitted when time ran out";
      }
      return "Submitted";
    case "time_added": {
      const m = Number(detail.minutes);
      return Number.isFinite(m) && m > 0 ? `You added ${m} ${m === 1 ? "minute" : "minutes"}` : "You added time";
    }
    case "paused":
      return "You paused it";
    case "unpaused": {
      const sec = Number(detail.paused_seconds);
      return Number.isFinite(sec) && sec > 0 ? `You resumed it (paused ${pausedLabel(sec)})` : "You resumed it";
    }
    default:
      return kind;
  }
}
