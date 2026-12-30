import { atMostTwoDecimals } from "@/lib/two-decimals";

// The grader's rules in one place (docs/hand-in-grader-calendar-design.md,
// Part 2; docs/review/grader.md): marks, scores and the student switcher.
// Pure functions, safe in client components.

export const MARK_KINDS = ["comment", "highlight", "draw", "text", "box", "check", "cross"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export const MARK_COLORS = ["red", "blue", "green"] as const;
export type MarkColor = (typeof MARK_COLORS)[number];
export type Tool = "select" | MarkKind;

/** Positions are fractions of the page (0 to 1), so marks stay put at any zoom. */
export type MarkShape =
  | { x: number; y: number }
  | { x: number; y: number; w: number; h: number }
  | { points: [number, number][]; width: number };

export type Mark = {
  id: string;
  page: number;
  kind: MarkKind;
  color: MarkColor;
  shape: MarkShape;
  body: string;
  /** Comment pins only: 1, 2, 3 … */
  number: number | null;
};

export const TOOL_LABELS: Record<Tool, string> = {
  select: "Select",
  comment: "Comment",
  highlight: "Highlight",
  draw: "Draw",
  text: "Text",
  box: "Box",
  check: "✓",
  cross: "✕",
};

/** The key for each tool (shown in its tooltip). */
export const TOOL_KEYS: Partial<Record<Tool, string>> = { select: "V", comment: "C", highlight: "H", draw: "D", text: "T", box: "B" };

export const COLOR_LABELS: Record<MarkColor, string> = { red: "Red", blue: "Blue", green: "Green" };
export const COLOR_HEX: Record<MarkColor, string> = { red: "#dc2626", blue: "#2563eb", green: "#16a34a" };

/** The next comment pin's number: one more than the highest on this version. */
export function nextPinNumber(marks: Mark[]): number {
  return marks.reduce((n, m) => (m.kind === "comment" && m.number && m.number > n ? m.number : n), 0) + 1;
}

/** Comment pins in number order (the side list and the student's list). */
export function commentsInOrder(marks: Mark[]): Mark[] {
  return marks.filter((m) => m.kind === "comment").sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** A rectangle from two corners, in page fractions. */
export function rectFrom(a: { x: number; y: number }, b: { x: number; y: number }) {
  const x = clamp(Math.min(a.x, b.x));
  const y = clamp(Math.min(a.y, b.y));
  return { x, y, w: clamp(Math.max(a.x, b.x)) - x, h: clamp(Math.max(a.y, b.y)) - y };
}

/** A drawn line, thinned to at most 400 points rounded to 4 places (a mark is at most 40 KB). */
export function tidyStroke(points: [number, number][]): [number, number][] {
  const step = Math.max(1, Math.ceil(points.length / 400));
  const kept = points.filter((_, i) => i % step === 0 || i === points.length - 1);
  return kept.map(([x, y]) => [Math.round(clamp(x) * 10000) / 10000, Math.round(clamp(y) * 10000) / 10000]);
}

/** What a mark is, in words (the side list, screen readers). */
export function markLabel(m: Mark): string {
  const where = `page ${m.page}`;
  switch (m.kind) {
    case "comment":
      return `Comment ${m.number ?? ""}, ${where}${m.body ? `: ${m.body}` : ""}`;
    case "text":
      return `Text, ${where}${m.body ? `: ${m.body}` : ""}`;
    case "check":
      return `✓, ${where}`;
    case "cross":
      return `✕, ${where}`;
    default:
      return `${TOOL_LABELS[m.kind]}, ${where}`;
  }
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export type RubricRow = { title: string; points: number };

/** The rubric rows' sum, or null while no row is scored. */
export function rubricTotal(points: (number | null)[]): number | null {
  const scored = points.filter((p): p is number => p !== null);
  return scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) * 100) / 100 : null;
}

/** The point buttons for a rubric row: 0 to its points in whole steps (and the half at the end, if any). Null: a box instead (more than 10). */
export function pointChoices(max: number): number[] | null {
  if (max > 10) return null;
  const whole = Array.from({ length: Math.floor(max) + 1 }, (_, i) => i);
  return whole[whole.length - 1] === max ? whole : [...whole, max];
}

/** A typed score, checked: a number from 0 to max with at most 2 decimals, or null when empty. */
export function parseScore(text: string, max: number): { ok: true; value: number | null } | { ok: false; message: string } {
  const t = text.trim();
  if (t === "") return { ok: true, value: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > max) return { ok: false, message: `Type a score from 0 to ${num(max)}.` };
  if (!atMostTwoDecimals(n)) return { ok: false, message: "Use at most 2 decimals." };
  return { ok: true, value: n };
}

export const num = (n: number) => String(Math.round(n * 100) / 100);

// ---------------------------------------------------------------------------
// The student switcher
// ---------------------------------------------------------------------------

export type RosterStudent = {
  studentId: string;
  name: string;
  /** The newest version; null: nothing handed in. */
  versionId: string | null;
  /** Graded: the newest version has a score. */
  graded: boolean;
  /** Excused: nothing to grade. */
  excused?: boolean;
  late: boolean;
  /** Student view's Test student: last, in no count. */
  isTest?: boolean;
  /** Grading every period together: the student's own period, and its assignment. */
  period?: string;
  assignmentId?: string;
  /** One entry for a whole group: `name` is the group's, and these are its students. `studentId` is one of them. */
  group?: { id: string; name: string }[];
};

/** A group's hand-in is one thing to grade: its students become one entry, where the first of them was. `same`: what they share (the version that was handed in). */
export function groupRoster(rows: (RosterStudent & { group?: undefined; same: { id: string; group: string; by: boolean } | null })[]): RosterStudent[] {
  const groups = new Map<string, typeof rows>();
  for (const r of rows) if (r.same) groups.set(r.same.id, [...(groups.get(r.same.id) ?? []), r]);
  const alone = rows.flatMap(({ same, ...r }): RosterStudent[] => (same ? [] : [r]));
  const together = [...groups.values()].map((kids): RosterStudent => {
    // Whoever handed it in stands for the group, unless they've left the period.
    const { same, ...one } = kids.find((k) => k.same!.by) ?? kids[0];
    const counted = kids.filter((k) => !k.excused);
    return {
      ...one,
      name: same!.group,
      group: kids.map((k) => ({ id: k.studentId, name: k.name })),
      excused: counted.length === 0,
      graded: (counted.length > 0 ? counted : kids).every((k) => k.graded),
      late: kids.some((k) => k.late),
    };
  });
  return [...together.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), ...alone];
}

/** The entry a student is in: their own, or their group's. */
export const entryOf = (roster: RosterStudent[], studentId: string) => roster.find((s) => s.studentId === studentId || s.group?.some((k) => k.id === studentId)) ?? null;

/** The students the switcher steps through: those who handed in, in roster order. */
export const switchable = (roster: RosterStudent[]) => roster.filter((s) => s.versionId !== null);

/** "3 of 28 · 12 left to grade". */
export function rosterLine(roster: RosterStudent[], studentId: string): string {
  if (roster.find((s) => s.studentId === studentId)?.isTest) return "Test student · doesn't count";
  const list = switchable(roster).filter((s) => !s.isTest);
  const at = list.findIndex((s) => s.studentId === studentId) + 1;
  const left = list.filter((s) => !s.graded && !s.excused).length;
  return `${at} of ${list.length} · ${left === 0 ? "all graded" : `${left} left to grade`}`;
}

/**
 * The student before or after this one (wrapping round), or null when there's
 * no other. `open`: students another teacher has open, passed over.
 */
export function stepStudent(roster: RosterStudent[], studentId: string, by: 1 | -1, open: Record<string, string> = {}): RosterStudent | null {
  const list = switchable(roster).filter((s) => s.studentId === studentId || !(s.studentId in open));
  if (list.length < 2) return null;
  const i = list.findIndex((s) => s.studentId === studentId);
  return list[(i + by + list.length) % list.length];
}

/** Where the grader opens without a student: the first not graded yet that nobody else has open, else the first who handed in. */
export function firstToGrade(roster: RosterStudent[], open: Record<string, string> = {}): RosterStudent | null {
  const list = switchable(roster);
  const left = list.filter((s) => !s.graded && !s.excused && !s.isTest);
  return left.find((s) => !(s.studentId in open)) ?? left[0] ?? list[0] ?? null;
}

/** "Student 4" when names are hidden: the place in the roster, never the name. */
export function shownName(roster: RosterStudent[], studentId: string, hide: boolean): string {
  const i = roster.findIndex((s) => s.studentId === studentId);
  if (hide && !roster[i]?.isTest) return `${roster[i]?.group ? "Group" : "Student"} ${i + 1}`;
  return roster[i]?.name ?? "A student";
}

/** A file size in words: "2.1 MB", "480 KB". */
export function fileSize(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}
