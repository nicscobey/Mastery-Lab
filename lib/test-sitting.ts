// Rules for the student's sitting (docs/redesign-phase-8-plan.md, 8a). Pure
// functions: safe to import from client components, and unit-tested in
// lib/test/test-sitting.test.ts.

/** The paper and attempt as start_assessment_attempt returns them. */
import type { ShownPassage } from "@/lib/passages";
import type { Given, PaperAsk, WrittenAsk } from "@/lib/graded-answers";
import type { PlacedAsk, PlacedGiven } from "@/lib/placed-answers";
import type { AnswerType } from "@/lib/question-types";
import type { PictureMap } from "@/lib/question-pictures";
import type { BlankLayout } from "@/lib/blanks-answer";

export type PaperQuestion = {
  position: number;
  question_id: string;
  prompt: string;
  /** The rich version (R1b), when the teacher wrote one. */
  prompt_html?: string | null;
  points: number;
  choices: { id: string; body: string; body_html?: string | null }[];
  choice_id: string | null;
  flagged: boolean;
  /** "number": the student types a number (no choices); asks_unit: and its unit. */
  answer_type?: AnswerType;
  /** A question the teacher grades (word limits, on paper), or one with things to place (its items, mixed up): what it asks, and the answer as saved. */
  ask?: WrittenAsk | PaperAsk | PlacedAsk | null;
  given?: Given | PlacedGiven | null;
  /** Fill in the blanks: the boxes (kind, width, dropdown options), and what was written in them as saved. */
  blanks?: BlankLayout[] | null;
  blank_answers?: string[] | null;
  asks_unit?: boolean;
  /** The teacher's preview only: false when the question gives no partial points. */
  part_points?: boolean;
  /** All that apply: the boxes ticked as saved (null when none). */
  choice_ids?: string[] | null;
  /** A number answer as saved: the plain form and the unit. */
  typed_answer?: string | null;
  typed_unit?: string | null;
  /** The question's pictures, by picture id (added on the server). */
  pictures?: PictureMap;
  /** Its shared passage (K5; added on the server). */
  passage?: ShownPassage;
};

export type AttemptState = {
  attempt_id: string;
  status: "in_progress" | "submitted" | "submitted_by_timer" | "submitted_by_teacher";
  started_at: string;
  deadline_at: string;
  submitted_at: string | null;
  time_multiplier: number;
  server_now: string;
  title: string;
  kind: "quiz" | "test";
  instructions: string | null;
  /** The instructions as the teacher wrote them (sanitized rich text). */
  instructions_html?: string | null;
  reference_sheet_ids: string[];
  /** The period's calculator (docs/one-page-builder-design.md §10.1). */
  calculator?: "off" | "basic" | "scientific";
  /** One question at a time; without allow_back, never back to an earlier one. */
  one_at_a_time?: boolean;
  allow_back?: boolean;
  /** The furthest question reached (1-based), for one at a time. */
  furthest_position?: number;
  paper: PaperQuestion[] | null;
  /** Paused by the teacher since then: the clock is stopped and nothing saves. */
  paused_at?: string | null;
  paused_seconds?: number;
  attempt_number?: number;
  attempts_allowed?: number;
  /** Leaving locks them out until a teacher lets them back in (never a practice retake). */
  lock_on_leave?: boolean;
  /** Locked out since then: there's no paper, and nothing saves. */
  locked_at?: string | null;
  /** The one 5-second return is used up. */
  slip_used?: boolean;
  /** How many questions there are and how many are answered, for the page that has no paper. */
  questions?: number;
  answered?: number;
};

/** The one time an attempt may come back by itself: from a pop-up, or full screen closing. */
export const SLIP_MS = 5000;
/** Leaving that may only be a slip: the page is still on screen. */
export const isSlip = (reason: string) => reason === "window_blur" || reason === "fullscreen_exit";

/**
 * How far the browser's clock is behind the server's, from a server time read
 * at `receivedAt`. The page counts with performance.now(), which setting the
 * computer's clock doesn't move.
 */
export const clockOffset = (serverNow: string, receivedAt: number) => Date.parse(serverNow) - receivedAt;

/** The server's time is performance.now() plus `offset`, to within `within` milliseconds. */
export type ServerClock = { offset: number; within: number };
/**
 * A server time that was read somewhere between asking and the reply. The
 * quickest reply says it best, so a slow one doesn't replace it, unless the
 * two can't both be right: then this page's clock stood still meanwhile.
 */
export function heardTime(was: ServerClock | null, serverNow: string, asked: number, received: number): ServerClock {
  const next = { offset: clockOffset(serverNow, (asked + received) / 2), within: (received - asked) / 2 };
  if (!was || next.within <= was.within) return next;
  return Math.abs(next.offset - was.offset) > next.within + was.within + 100 ? next : was;
}

/** What the server said about the sitting, and when by its own clock. */
export type SittingNews = { at: number; paused: boolean; locked: boolean };
/**
 * Whether what's just been heard is newer than what was: a reply held up by
 * the connection doesn't undo a pause, or being let back in. Two that disagree
 * within 3 seconds may have crossed in the server: ask again.
 */
export function newerNews(was: SittingNews, next: SittingNews): { news: boolean; ask: boolean } {
  const disagree = was.paused !== next.paused || was.locked !== next.locked;
  return { news: next.at >= was.at, ask: disagree && Math.abs(next.at - was.at) < 3000 };
}

/** Milliseconds left, by the server's clock (never below 0). */
export const remainingMs = (deadlineAt: string, browserNow: number, offset: number) =>
  Math.max(0, Date.parse(deadlineAt) - (browserNow + offset));

/**
 * Time left in the sitting: frozen at the pause while the teacher has paused
 * it (on Resume the deadline moves later by the time paused), otherwise
 * counting down by the server's clock.
 */
export function sittingLeftMs(deadlineAt: string, pausedAt: string | null, browserNow: number, offset: number): number {
  if (pausedAt) return Math.max(0, Date.parse(deadlineAt) - Date.parse(pausedAt));
  return remainingMs(deadlineAt, browserNow, offset);
}

type Clocks = { steady: number; computer: number };
/**
 * Between two looks half a second apart, the computer slept (one of the two
 * clocks stands still meanwhile), the page was held up, or the computer's
 * clock was set: ask the server for the time again.
 */
export const woke = (before: Clocks, now: Clocks) => {
  const steady = now.steady - before.steady, computer = now.computer - before.computer;
  return steady < 0 || steady > 5000 || Math.abs(computer - steady) > 2000;
};

/** Only the server says a sitting's time is up. */
export const serverSaysTimeUp = (r: { status: string; server_now: string; deadline_at: string; paused_at?: string | null }) =>
  r.status !== "in_progress" || (!r.paused_at && Date.parse(r.server_now) >= Date.parse(r.deadline_at));

/** With more than one attempt: which one counts. */
export const countsSentence = (counts: "highest" | "latest" | "average") =>
  counts === "latest" ? "Your latest attempt counts." : counts === "average" ? "The average of your attempts counts." : "Your highest score counts.";

/** "Attempt 2 of 3"; with unlimited attempts, "Attempt 4". */
export const attemptOf = (n: number, allowed: number | null) => (allowed === null ? `Attempt ${n}` : `Attempt ${n} of ${allowed}`);

/**
 * What the result page offers next (docs/one-page-builder-design.md §7):
 * the next attempt, the wait before it, or (after the lock) a practice
 * retake; null: nothing more.
 */
export type NextStep =
  | { kind: "start"; attempt: number }
  | { kind: "wait"; attempt: number; until: string }
  | { kind: "practice" }
  | null;
export function nextStep(
  t: { anotherAttempt: boolean; nextAttemptAt: string | null; practiceRetake: boolean; attemptsUsed: number },
  now: number,
): NextStep {
  if (t.anotherAttempt) {
    if (t.nextAttemptAt && Date.parse(t.nextAttemptAt) > now) return { kind: "wait", attempt: t.attemptsUsed + 1, until: t.nextAttemptAt };
    return { kind: "start", attempt: t.attemptsUsed + 1 };
  }
  return t.practiceRetake ? { kind: "practice" } : null;
}

/** The heading once the sitting is over. */
export function doneHeading(status: string | null, byTimer: boolean): string {
  if (status === "submitted_by_teacher") return "Your teacher submitted your answers";
  if (byTimer || status === "submitted_by_timer") return "Time's up: your answers were submitted";
  return "Your answers were submitted";
}

/** "45:00", "4:59", "0:07"; hours as "1:05:00". */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** The warning to show: at 5 minutes and at 1 minute left. */
export function timeWarning(ms: number): "five" | "one" | null {
  if (ms <= 60_000) return "one";
  if (ms <= 5 * 60_000) return "five";
  return null;
}

/** The confirmation before submitting ("3 unanswered, 2 flagged. Submit anyway?"), or a plain one. */
export function submitConfirmText(unanswered: number, flagged: number, short: string | null = null): string {
  const parts = [unanswered > 0 && `${unanswered} unanswered`, flagged > 0 && `${flagged} flagged`].filter(Boolean);
  if (short) return `${parts.length ? `${parts.join(", ")}. ` : ""}${short} Submit anyway?`;
  return parts.length ? `${parts.join(", ")}. Submit anyway?` : "Submit your answers? You can't change them after.";
}

/** Whole minutes the student gets: the limit with their extra time (ceil, as the database). */
export const myMinutes = (limit: number, multiplier: number) => Math.ceil(limit * multiplier);

/**
 * The line on the start page when the window closes before the full time
 * would run out: "The quiz closes at 10:50, so you'll have 10 minutes."
 * Null when the full time fits. `closeLabel` is the formatted close time.
 */
export function lateStartNote(
  kindWord: string,
  closeAt: string,
  minutes: number,
  now: number,
  closeLabel: string,
): string | null {
  const left = Math.floor((Date.parse(closeAt) - now) / 60_000);
  if (left >= minutes) return null;
  if (left < 1) return `The ${kindWord} closes at ${closeLabel}, so you'll have less than a minute.`;
  return `The ${kindWord} closes at ${closeLabel}, so you'll have ${left} ${left === 1 ? "minute" : "minutes"}.`;
}

/** Before every answer the teacher grades has its points. */
export const BEING_GRADED = "Your teacher still has some of your answers to grade. You'll see your score after that.";

/** How many of a paper's questions the teacher grades. */
export type HandGraded = "none" | "some" | "all";
export const handGradedOf = (hand: number, other: number): HandGraded => (hand === 0 ? "none" : other === 0 ? "all" : "some");

/** When the student will see their score, for the start page. */
export function releaseSentence(rule: "after_close" | "on_submit" | "manual", hand: HandGraded = "none"): string {
  if (rule === "on_submit" && hand === "some") return "You'll see a score so far right after you submit, and your final score when your teacher has graded the rest.";
  if (rule === "on_submit" && hand === "all") return "You'll see your score when your teacher has graded it.";
  if (rule === "on_submit") return "You'll see your score right after you submit.";
  // Scores that show before the grading is done are a score so far, whenever they show.
  if (rule === "manual" && hand === "some") return "When your teacher releases the scores, you'll see a score so far until they have graded the rest, and then your final score.";
  if (rule === "after_close" && hand === "some") return "You'll see a score so far after the window closes, and your final score when your teacher has graded the rest.";
  if (rule === "after_close" && hand === "all") return "You'll see your score after the window closes and your teacher has graded it.";
  if (rule === "manual") return "You'll see your score when your teacher releases it.";
  return "You'll see your score after the window closes.";
}

/** Answered and flagged counts for the navigator and the submit check. */
export function paperCounts(
  paper: { choice_id: string | null; typed_answer?: string | null; choice_ids?: string[] | null; blank_answers?: string[] | null; given?: Given | PlacedGiven | null; flagged: boolean }[],
) {
  const answered = (q: { choice_id: string | null; typed_answer?: string | null; choice_ids?: string[] | null; blank_answers?: string[] | null; given?: Given | PlacedGiven | null }) =>
    q.choice_id !== null || (q.typed_answer ?? null) !== null || (q.choice_ids?.length ?? 0) > 0 || (q.blank_answers ?? []).some((b) => b.trim() !== "") || Boolean(q.given);
  return {
    answered: paper.filter(answered).length,
    unanswered: paper.filter((q) => !answered(q)).length,
    flagged: paper.filter((q) => q.flagged).length,
  };
}

/** Whether saves have been failing long enough to warn (10 seconds). */
export const SAVE_WARNING_MS = 10_000;
export const savesFailing = (firstFailureAt: number | null, now: number) =>
  firstFailureAt !== null && now - firstFailureAt >= SAVE_WARNING_MS;
