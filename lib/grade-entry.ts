import { cellChanged, cellGrade } from "@/lib/class-grade";
import { byHand, cellText, isLate, isMissing, scoreText, type GradeCell, type ShownAs } from "@/lib/grades";
import { lateScore, type LatePolicy } from "@/lib/late-policy";
import { markOf, noScore, typedScore, type GradeMark, type ScoreChange } from "@/lib/score-changes";
import { sixText } from "@/lib/lessons/kind";

// Typing grades and statuses in the gradebook (docs/gradebook-typing-design.md):
// what a cell shows, what typed text means, and what to save for it. Pure
// functions, safe in client components.

export type CellStatusWord = "late" | "missing" | "excused";
export const STATUS_WORDS: Record<CellStatusWord, string> = { late: "Late", missing: "Missing", excused: "Excused" };

// ---------------------------------------------------------------------------
// What a cell shows

export type CellLook = {
  /** The score, or words where there isn't one: "8 / 10", "Not started", "Excused". */
  main: string;
  /** The score it shows, as a percent; null without one. */
  pct: number | null;
  /** The whole cell has its color. */
  status: CellStatusWord | null;
  /** The status in small words beside the score; null when `main` says it. */
  word: string | null;
  /** Small lines under it. */
  notes: string[];
  /** The teacher typed the score or picked the status. */
  entered: boolean;
};

const LESSON_DONE: ReadonlySet<GradeCell["status"]> = new Set(["complete", "graded", "handed_in", "late"]);

const points = (n: number) => String(Math.round(n * 100) / 100);

/** A cell on the teacher's Grades. Never only a color: a colored cell always has its word. */
export function cellLook(cell: GradeCell | null, show?: ShownAs): CellLook {
  const plain: CellLook = { main: "—", pct: null, status: null, word: null, notes: [], entered: false };
  if (!cell) return plain;
  if (cell.status === "excused") return { ...plain, main: "Excused", status: "excused" };
  const status = isMissing(cell) ? "missing" : isLate(cell) ? "late" : null;
  const mark = markOf(cell.status, cell.change);
  const entered = typedScore(cell.status, cell.change) !== null || mark !== null;
  const own = ownLook(cell, show);
  const notes = [...own.notes];
  let { main, pct } = own;
  if (cell.changed) {
    pct = cell.changed.pct;
    // Its own words are for the score it had.
    notes.length = 0;
    if (cell.changed.word === "Curved" && cell.change) {
      const change = { ...cell.change, curve: null };
      const before = { ...cell, change };
      notes.push(`Curved · was ${cellLook({ ...before, changed: cellChanged(before) }, show).main}`);
    }
    if (pct !== null) main = scoreText(pct, show);
    else if (mark?.is === "none" && cell.status === "missing") main = "No score";
    else if (cell.status === "missing" || cell.status === "not_started") main = status ? STATUS_WORDS[status] : main;
  }
  // How many of a lesson's six they got, also when finishing it is the grade.
  if (cell.lesson && LESSON_DONE.has(cell.status)) notes.push(`Got ${sixText(cell.currentPct)}`);
  const off = !status || status !== "late" ? 0 : mark ? mark.percent : typedScore(cell.status, cell.change) === null ? (cell.lateDeduction ?? 0) : 0;
  const word = !status || main === STATUS_WORDS[status] ? null : off > 0 ? `Late −${points(off)}%` : STATUS_WORDS[status];
  return { main, pct, status, word, notes, entered };
}

/** The student's own work, with its status left to the color and the word beside it. */
function ownLook(cell: GradeCell, show?: ShownAs): { main: string; pct: number | null; notes: string[] } {
  const score = (pct: number, notes: string[] = []) => ({ main: scoreText(pct, show), pct, notes });
  const lateNote = cell.latePct !== null && !isLate({ ...cell, change: null }) ? [`Late: ${scoreText(cell.latePct, show)}`] : [];
  switch (cell.status) {
    case "missing":
      return cell.mode === "graded" ? score(cell.gradePct ?? 0, lateNote) : { main: "Missing", pct: null, notes: lateNote };
    case "late":
      if (cell.policyOn) return cell.gradePct === null ? { main: "Late", pct: null, notes: [] } : score(cell.gradePct);
      // No late policy: it counts as 0 until the teacher says otherwise.
      return cell.latePct === null ? { main: "Late", pct: null, notes: ["Counts as 0"] } : score(cell.latePct, cell.latePct > 0 && !cell.gradePct ? ["Counts as 0"] : []);
    case "late_score_pending":
      return { main: byHand(cell) ? "To grade" : "Score pending", pct: null, notes: [] };
    case "graded":
      return score(cell.gradePct ?? 0, lateNote);
    case "submitted":
      return cell.overridden ? score(cell.currentPct, ["Set by you"]) : { main: cellText({ ...cell, policyOn: false }, show).main, pct: cell.gradePct ?? cell.currentPct, notes: [] };
    case "handed_in":
      return score(cell.currentPct);
    case "complete":
      if (cell.lesson) return score(100);
      return { main: cellText(cell, show).main, pct: 100, notes: [] };
    case "proficient":
      return { main: cellText(cell, show).main, pct: 100, notes: [] };
    case "in_progress":
      // No score until it counts; the skills are the small line under it.
      return {
        main: cellText(cell, show).main,
        pct: null,
        notes: cell.kind === "practice" ? [`${cell.skillsProficient} of ${cell.skillsTotal} ${cell.skillsTotal === 1 ? "skill" : "skills"}`] : [],
      };
    default:
      return { main: cellText(cell, show).main, pct: null, notes: [] };
  }
}

/** "8 / 10, Late", for messages and screen readers. */
export const lookText = (look: CellLook) => (look.word ? `${look.main}, ${look.word}` : look.main);

/** What the box starts with when a cell is opened for typing. */
export function editText(cell: GradeCell, show: ShownAs): string {
  const look = cellLook(cell, show);
  if (look.status === "excused") return "EX";
  if (look.pct === null) return "";
  return show.as === "points" && show.worth > 0 ? points((look.pct * show.worth) / 100) : points(look.pct);
}

// ---------------------------------------------------------------------------
// What was typed

export type Status = "none" | CellStatusWord;
export type Typed = { is: "score"; pct: number } | { is: "status"; status: Status } | { is: "own" } | { is: "error"; message: string };

const CODES: Record<string, CellStatusWord> = { ex: "excused", mi: "missing", la: "late" };
/** The status letters being typed mean, from the first one: "e", "EX", "excused". */
export function statusFor(text: string): CellStatusWord | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  return CODES[t] ?? (["excused", "missing", "late"] as const).find((s) => s.startsWith(t)) ?? null;
}

/** "8", "8/10", "80%", "EX", or nothing (back to the student's own score). */
export function readTyped(text: string, show: ShownAs): Typed {
  const t = text.trim().replace(/\u2212/g, "-");
  if (t === "" || t === "-" || t === "—") return { is: "own" };
  if (/^[a-z]+$/i.test(t)) {
    const status = statusFor(t);
    return status ? { is: "status", status } : { is: "error", message: "Use EX, MI or LA for a status." };
  }
  const inPoints = show.as === "points" && show.worth > 0;
  const ask = inPoints ? `Type a number out of ${points(show.worth)}, or a percent like 80%.` : "Type a percent, such as 80.";
  const m = t.match(/^(\d{1,6}(?:\.\d+)?|\.\d+)\s*(%|\/\s*(\d{1,6}(?:\.\d+)?|\.\d+))?$/);
  if (!m) return { is: "error", message: ask };
  if (m[3] !== undefined && (show.worth <= 0 || Number(m[3]) !== Number(points(show.worth)))) {
    return { is: "error", message: show.worth > 0 ? `This is worth ${points(show.worth)} points. ${ask}` : ask };
  }
  const asPoints = m[3] !== undefined || (inPoints && m[2] !== "%");
  const pct = asPoints ? (Number(m[1]) * 100) / show.worth : Number(m[1]);
  if (pct > 200) return { is: "error", message: asPoints ? `That's more than twice the ${points(show.worth)} points it's worth.` : "That's more than 200%." };
  return { is: "score", pct: Math.round(pct * 1e6) / 1e6 };
}

/**
 * Under a cell that shows percents: a number alone is a percent, also under a
 * heading that says "10 points", so one that could be points says what it will be.
 */
export function percentHint(text: string, worth: number): string {
  if (worth <= 0) return "A percent, such as 80";
  const n = text.trim();
  const of = points(worth);
  if (/^(\d+(\.\d+)?|\.\d+)$/.test(n) && Number(n) > 0 && Number(n) <= worth && worth < 100) return `${n} is ${n}%. For points, type ${n}/${of}`;
  return `A percent, such as 80, or points, such as ${points(worth * 0.8)}/${of}`;
}

// ---------------------------------------------------------------------------
// What to save

/** Only what changes, as set_grade_entries takes it. */
export type Entry = {
  fill?: number | null;
  /** False only when Undo puts back a score that Fill in empty scores gave. */
  fill_by_hand?: boolean;
  set?: number | null;
  curve?: number | null;
  curve_over?: boolean;
  mark?: GradeMark["is"] | null;
  mark_percent?: number;
  over_score?: boolean;
  note?: string | null;
  excused?: boolean;
  hand_in?: boolean;
};
export type Pick = Exclude<Typed, { is: "error" }> | { is: "late"; off: boolean };

/** Graded work given to a student: what a teacher can type over. */
export const canEnter = (cell: GradeCell | null): cell is GradeCell => cell !== null && cell.mode === "graded";
const hasScore = (cell: GradeCell) => (cell.status === "excused" ? (cell.keptPct ?? null) !== null : !noScore(cell.status));

/** A lab graded on completion has no score of its own to go back to: done late is still done. */
const doneLate = (cell: GradeCell) => cell.completion === true && cell.status === "late" && typedScore(cell.status, cell.change) === null;

/** The score late points come off: typed, or the student's own before any did. */
export function wholeScore(cell: GradeCell): number | null {
  const typed = typedScore(cell.status, cell.change);
  if (typed !== null) return typed;
  if (noScore(cell.status) || cell.status === "excused") return null;
  if (doneLate(cell)) return 100;
  const own = { ...cell, change: null };
  return Math.max(cellGrade(own) ?? 0, isLate(own) ? cell.currentPct : 0);
}

/** Points the class's late policy takes off this work; 0 when it takes none. */
export function latePointsFor(cell: GradeCell, policy: LatePolicy | null): number {
  if (!policy?.late_on) return 0;
  const off = cell.lateDeduction && cell.lateDeduction > 0 ? cell.lateDeduction : policy.late_percent;
  const score = wholeScore(cell);
  return score === null ? off : Math.max(0, score - lateScore(policy, score, off));
}

/** What to save for what the teacher typed or picked; null when nothing changes. */
export function entryFor(cell: GradeCell, pick: Pick, policy: LatePolicy | null): Entry | null {
  const { change } = cell;
  const over = hasScore(cell);
  const excused = cell.status === "excused";
  const e: Entry = excused ? { excused: false } : {};
  if (pick.is === "own") {
    if (change?.filled != null) e.fill = null;
    if (change?.set != null) e.set = null;
    if (change?.curve) e.curve = null;
    if (change?.mark) e.mark = null;
  } else if (pick.is === "score") {
    const now = cellGrade(cell);
    if (!excused && now !== null && Math.abs(now - pick.pct) < 0.005) return null;
    if (over) e.set = pick.pct;
    else {
      e.fill = pick.pct;
      if (change?.set != null) e.set = null;
    }
    // The number typed is the number that counts.
    if (change?.curve) e.curve = null;
    if (isMissing(cell) && !over && typedScore(cell.status, change) === null && pick.pct > 0) Object.assign(e, { mark: "none", mark_percent: 0, over_score: over });
    else if (change?.mark?.is === "late" && change.mark.percent > 0) Object.assign(e, { mark: "late", mark_percent: 0, over_score: change.mark.over });
  } else if (pick.is === "late") {
    Object.assign(e, { mark: "late", mark_percent: pick.off ? latePointsFor(cell, policy) : 0, over_score: over });
  } else if (pick.status === "excused") {
    return excused ? null : { excused: true };
  } else {
    const natural = { ...cell, change: null };
    const was = excused ? null : isMissing(natural) ? "missing" : isLate(natural) ? "late" : "none";
    const now = excused ? null : isMissing(cell) ? "missing" : isLate(cell) ? "late" : "none";
    if (now === pick.status) return null;
    if (pick.status === was || (excused && pick.status === "none")) {
      if (change?.mark) e.mark = null;
    } else {
      const percent = pick.status === "late" ? latePointsFor(cell, policy) : pick.status === "missing" && policy?.missing_on ? policy.missing_percent : 0;
      Object.assign(e, { mark: pick.status, mark_percent: percent, over_score: over });
    }
  }
  if ((e.mark === "late" || e.mark === "none") && e.set === undefined && doneLate(cell)) e.set = 100;
  return Object.keys(e).length > 0 ? e : null;
}

/** What puts a cell back as it was before `e`. */
export function undoOf(cell: GradeCell, e: Entry, note: string | null = null): Entry {
  const { change } = cell;
  const back: Entry = {};
  if ("fill" in e) {
    back.fill = change?.filled ?? null;
    if (back.fill !== null && !change?.byHand) back.fill_by_hand = false;
  }
  if ("set" in e) back.set = change?.set ?? null;
  if ("curve" in e) Object.assign(back, { curve: change?.curve?.add ?? null, curve_over: change?.curve?.over ?? false });
  if ("mark" in e) Object.assign(back, { mark: change?.mark?.is ?? null, mark_percent: change?.mark?.percent ?? 0, over_score: change?.mark?.over ?? false });
  if ("excused" in e) back.excused = cell.status === "excused";
  if ("note" in e) back.note = note;
  return back;
}

/** The cell as it will be once `e` is saved, until the page has the real one. */
export function withEntry(cell: GradeCell, e: Entry): GradeCell {
  const was: ScoreChange = cell.change ?? { filled: null, curve: null };
  const change: ScoreChange = {
    filled: e.fill !== undefined ? e.fill : was.filled,
    ...((e.fill !== undefined ? e.fill !== null && e.fill_by_hand !== false : was.byHand) ? { byHand: true } : {}),
    set: e.set !== undefined ? e.set : (was.set ?? null),
    curve: e.curve !== undefined ? (e.curve === null ? null : { add: e.curve, over: e.curve_over === true }) : was.curve,
    mark: e.mark !== undefined ? (e.mark === null ? null : { is: e.mark, percent: e.mark_percent ?? 0, over: e.over_score === true }) : (was.mark ?? null),
  };
  const next: GradeCell = { ...cell, change };
  if (e.excused === true && cell.status !== "excused") Object.assign(next, { status: "excused", keptPct: hasScore(cell) ? cell.currentPct : null });
  if (e.excused === false && cell.status === "excused") {
    const kept = cell.keptPct ?? null;
    Object.assign(next, kept === null ? { status: "not_started", gradePct: null } : { status: "graded", gradePct: kept, currentPct: kept });
  }
  next.changed = cellChanged(next);
  return next;
}
