// Rubrics (docs/rubrics-design.md): what one is, how its levels fill in, and
// what a score on a row means. Shared by the pages and the server; the
// database checks it all again (private.valid_rubric, 20270701120000).

export type RubricLevel = { name: string; min: number; max: number; desc: string };
/** levels: pick one; points: any number from 0; note: only a comment. */
export type RubricRowKind = "levels" | "points" | "note";
export type RubricRow = { title: string; desc: string; kind: RubricRowKind; points: number; levels: RubricLevel[] };
export type Rubric = {
  name: string;
  /** feedback: levels without points. */
  scoring: "points" | "feedback";
  /** How levels are shown. They're kept highest first. */
  order: "high" | "low";
  /** New levels cover a range of points ("1 to 2"). */
  range: boolean;
  rows: RubricRow[];
};

/** A rubric on a hand-in (public.hand_in_rubrics). */
export type RubricUse = {
  rubric: Rubric;
  /** The class's rubric it was copied from. */
  rubric_id: string | null;
  sets_score: boolean;
  show_before: boolean;
  show_total: boolean;
  self_score: boolean;
  /** Only when saving a change to graded work: keep those scores (the default), or grade them again. */
  regrade?: "keep" | "redo";
};

/** A rubric on a question, in its settings (public.question_specs). */
export type QuestionRubric = { rubric: Rubric; from: string | null; before: boolean };

/** One entry per row. */
export type RowPoints = (number | null)[];

export const MAX_ROWS = 20;
export const MAX_LEVELS = 8;

const cents = (n: number) => Math.round(n * 100) / 100;
/** 2.50 → "2.5". */
export const plainNumber = (n: number) => String(cents(n));
export const pointsWord = (n: number) => `${plainNumber(n)} ${cents(n) === 1 ? "point" : "points"}`;
export const rowsWord = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
export const rubricTotal = (r: { rows: { points: number }[] }) => cents(r.rows.reduce((n, x) => n + x.points, 0));
/** "6 rows · 20 points", "4 rows · feedback only". */
export const rubricLine = (r: Rubric) => `${rowsWord(r.rows.length)} · ${r.scoring === "points" ? pointsWord(rubricTotal(r)) : "feedback only"}`;
/** "1 to 2", or "3". */
export const span = (l: { min: number; max: number }) => (l.min === l.max ? plainNumber(l.min) : `${plainNumber(l.min)} to ${plainNumber(l.max)}`);

/** Whether a row takes a score at all (in feedback, a row of points alone has nothing to pick). */
export const takesScore = (r: Pick<Rubric, "scoring">, row: Pick<RubricRow, "kind">) => row.kind === "levels" || (row.kind === "points" && r.scoring === "points");

/** The level a score reaches: the highest one it's enough for. -1 without a score or levels. */
export function levelOf(row: Pick<RubricRow, "levels">, points: number | null | undefined): number {
  if (points === null || points === undefined || row.levels.length === 0) return -1;
  let best = -1;
  let low = 0;
  row.levels.forEach((l, i) => {
    if (l.min <= points && (best < 0 || l.min > row.levels[best].min)) best = i;
    if (l.min < row.levels[low].min) low = i;
  });
  return best < 0 ? low : best;
}

export const highestLevel = (row: Pick<RubricRow, "levels">) => row.levels.reduce((best, l, i) => (l.max > row.levels[best].max ? i : best), 0);

/** Rows still to score. */
export const rowsLeft = (r: Rubric, points: RowPoints) => r.rows.filter((row, i) => takesScore(r, row) && (points[i] ?? null) === null).length;
/** The rows' points so far; null before the first one. */
export function rowsSum(points: RowPoints): number | null {
  const given = points.filter((p): p is number => typeof p === "number");
  return given.length ? cents(given.reduce((n, p) => n + p, 0)) : null;
}
/** A question's points from its rubric: the rows' share of what the question is worth, at most all of it. Null until every row is scored. */
export function rubricShare(r: Rubric, points: RowPoints, worth: number): number | null {
  const sum = rowsSum(points);
  return sum === null || rowsLeft(r, points) > 0 ? null : Math.min(worth, cents((sum / rubricTotal(r)) * worth));
}
/** What the rubric gave, when the teacher made the final score something else; null when they're the same, or a row has no score. `worth`: a question's points, which the rubric is scaled to. */
export function overridden(r: Rubric, points: RowPoints, final: number | null, worth?: number): number | null {
  const gave = rowsLeft(r, points) > 0 ? null : worth === undefined ? rowsSum(points) : rubricShare(r, points, worth);
  // A cent apart is the database rounding a question's share the other way.
  return final === null || gave === null || Math.abs(gave - final) < 0.011 ? null : gave;
}
/** Points lined up with a rubric's rows, whatever was stored. */
export const rowPoints = (r: { rows: unknown[] }, value: unknown): RowPoints =>
  r.rows.map((_, i) => {
    const p = Array.isArray(value) ? value[i] : null;
    return p === null || p === undefined || p === "" || !Number.isFinite(Number(p)) ? null : Number(p);
  });
export const rowComments = (r: { rows: unknown[] }, value: unknown): string[] => r.rows.map((_, i) => (Array.isArray(value) && typeof value[i] === "string" ? value[i] : ""));

/** The points of n levels, highest first, from the row's points. One number each, or a range. */
export function spread(top: number, n: number, range: boolean): [number, number][] {
  const T = Math.max(0, cents(top) || 0);
  if (n < 2) return [[T, T]];
  const middle = n - 2;
  const inner = T - 1;
  if (range && middle > 0 && Number.isInteger(T) && inner >= middle) {
    const out: [number, number][] = [[T, T]];
    let high = inner;
    for (let i = 0; i < middle; i++) {
      const size = Math.floor(high / (middle - i));
      out.push([high - size + 1, high]);
      high -= size;
    }
    return [...out, [0, 0]];
  }
  for (const step of [1, 0.5, 0.25, 0.01]) {
    const a = Array.from({ length: n }, (_, i) => (i ? cents(Math.round((T * (n - 1 - i)) / (n - 1) / step) * step) : T));
    if (a.every((x, i) => !i || x < a[i - 1])) return a.map((x) => [x, x]);
  }
  return Array.from({ length: n }, () => [0, 0]);
}

// ---------------------------------------------------------------------------
// A fast start

export const LEVEL_SETS = {
  complete: { label: "Complete to missing", names: { 2: ["Yes", "No"], 3: ["Complete", "Partly", "Missing"], 4: ["Complete", "Mostly", "Partly", "Missing"], 5: ["Complete", "Mostly", "Partly", "A little", "Missing"] } },
  beyond: { label: "Beyond to not yet", names: { 2: ["Met", "Not yet"], 3: ["Met", "Almost", "Not yet"], 4: ["Beyond", "Met", "Almost", "Not yet"], 5: ["Beyond", "Met", "Almost", "Started", "Not yet"] } },
  excellent: { label: "Excellent to missing", names: { 2: ["Good", "Missing"], 3: ["Excellent", "Good", "Missing"], 4: ["Excellent", "Good", "Fair", "Missing"], 5: ["Excellent", "Good", "Fair", "Weak", "Missing"] } },
} as const;
export type LevelSet = keyof typeof LEVEL_SETS;

/** Names for n levels; past five, the extra ones in the middle are left to name. */
export function levelNames(set: LevelSet, n: number): string[] {
  const names = LEVEL_SETS[set].names;
  if (n <= 5) return [...names[Math.max(2, n) as 2 | 3 | 4 | 5]];
  return [...names[5].slice(0, 4), ...Array<string>(n - 5).fill(""), names[5][4]];
}

/** Descriptions are for the highest, middle and lowest of three levels. */
export type Kit = { label: string; name: string; rows: { title: string; points: number; desc?: [string, string, string] }[] };
export const KITS = {
  blank: { label: "My own rows", name: "", rows: [{ title: "", points: 4 }, { title: "", points: 4 }, { title: "", points: 4 }] },
  lab: {
    label: "Lab report",
    name: "Lab report",
    rows: [
      { title: "Question and hypothesis", points: 3, desc: ["Says what will change, what will be measured, and why.", "Can be tested, but a part is missing.", "None, or it can’t be tested."] },
      { title: "Data table", points: 4, desc: ["Every trial, with units and the right number of digits.", "Some trials, units or digits are missing.", "No data."] },
      { title: "Calculations", points: 6, desc: ["Every step shown, with units and sig figs.", "The method is right, with a mistake along the way.", "No work shown."] },
      { title: "Conclusion", points: 5, desc: ["Answers the question, uses the data as proof, and explains the error.", "Answers it, but the proof or the error is left out.", "No conclusion."] },
      { title: "Safety and cleanup", points: 2, desc: ["Safe the whole time, and the bench is clean.", "One reminder needed.", "Unsafe, or left a mess."] },
    ],
  },
  cer: {
    label: "Claim, evidence, reasoning",
    name: "Claim, evidence, reasoning",
    rows: [
      { title: "Claim", points: 2, desc: ["Answers the question fully, and it’s right.", "Partly right, or not a full answer.", "No claim, or it’s wrong."] },
      { title: "Evidence", points: 4, desc: ["Enough data, and all of it fits the claim.", "Some data, but not enough, or some doesn’t fit.", "No data."] },
      { title: "Reasoning", points: 4, desc: ["Uses a science idea to explain why the data proves the claim.", "Names the idea, but doesn’t connect it to the data.", "No explanation."] },
    ],
  },
  talk: {
    label: "Presentation",
    name: "Presentation",
    rows: [
      { title: "Science is right", points: 8, desc: ["Everything is correct and explained.", "Mostly correct, with a gap or a mistake.", "Mostly wrong or missing."] },
      { title: "Easy to follow", points: 4, desc: ["Clear order, clear voice, on time.", "Hard to follow in places.", "Hard to follow all the way through."] },
      { title: "Slides or poster", points: 4, desc: ["Pictures and data help explain the idea.", "Too much text, or pictures that don’t help.", "None."] },
      { title: "Answers questions", points: 4, desc: ["Answers and explains.", "Answers some.", "Can’t answer."] },
    ],
  },
} satisfies Record<string, Kit>;
export type KitName = keyof typeof KITS;

/** A kit row's description for level i of n; only the ones that fit any number of levels: highest, second and lowest. */
export function kitDesc(desc: readonly string[] | undefined, i: number, n: number): string {
  if (!desc) return "";
  if (i === 0) return desc[0];
  if (i === n - 1) return desc[2];
  return n === 3 ? desc[1] : "";
}

/** What "Start my next rubric this way" keeps (public.rubric_starts). */
export type RubricStart = { levels: 2 | 3 | 4 | 5; names: LevelSet; range: boolean };
export const FIRST_START: RubricStart = { levels: 3, names: "complete", range: false };
export function cleanStart(v: unknown): RubricStart {
  const s = (v ?? {}) as Partial<Record<keyof RubricStart, unknown>>;
  return {
    levels: [2, 3, 4, 5].includes(s.levels as number) ? (s.levels as RubricStart["levels"]) : FIRST_START.levels,
    names: typeof s.names === "string" && s.names in LEVEL_SETS ? (s.names as LevelSet) : FIRST_START.names,
    range: s.range === true,
  };
}

// ---------------------------------------------------------------------------
// Being edited: points are text, as typed ("1 to 2")

export type DraftLevel = { name: string; points: string; desc: string };
export type DraftRow = {
  /** For React, and to keep the place when rows move. */
  id: number;
  title: string;
  desc: string;
  kind: RubricRowKind;
  /** The row's points, as typed; its levels fill in from it. */
  points: string;
  levels: DraftLevel[];
};
export type RubricDraft = Omit<Rubric, "rows"> & { rows: DraftRow[] };

/** "1 to 2", "1-2" and "1–2" are 1 and 2; null when it isn't one or two numbers. */
export function readSpan(text: string): { min: number; max: number } | null {
  const m = /^\s*(\d*\.?\d+|\d+\.)\s*(?:(?:to|-|–|—)\s*(\d*\.?\d+|\d+\.)\s*)?$/i.exec(text);
  if (!m) return null;
  const a = cents(Number(m[1]));
  const b = m[2] === undefined ? a : cents(Number(m[2]));
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

let nextId = 1;
export const newRowId = () => nextId++;

export const toDraft = (r: Rubric): RubricDraft => ({
  ...r,
  rows: r.rows.map((row) => ({
    id: newRowId(),
    title: row.title,
    desc: row.desc,
    kind: row.kind,
    points: row.kind === "note" ? "" : plainNumber(row.points),
    levels: row.levels.map((l) => ({ name: l.name, points: span(l), desc: l.desc })),
  })),
});

/** The row's points now: its highest level, or what's typed. */
export function draftTop(row: DraftRow): number {
  if (row.kind === "note") return 0;
  if (row.kind === "points") return readSpan(row.points)?.max ?? 0;
  return Math.max(0, ...row.levels.map((l) => readSpan(l.points)?.max ?? 0));
}
export const draftTotal = (d: RubricDraft) => cents(d.rows.reduce((n, r) => n + draftTop(r), 0));

export const spreadText = (top: number, n: number, range: boolean) => spread(top, n, range).map(([min, max]) => span({ min, max }));

/** Two levels that both include a number: the first number in both, or null. */
export function overlap(row: Pick<DraftRow, "levels">): number | null {
  const spans = row.levels.map((l) => readSpan(l.points)).filter((s) => s !== null).sort((a, b) => a.min - b.min || a.max - b.max);
  for (let i = 1; i < spans.length; i++) if (spans[i].min <= spans[i - 1].max) return spans[i].min;
  return null;
}

const says = (row: { title: string }, i: number) => (row.title.trim() ? `“${row.title.trim()}”` : `Row ${i + 1}`);

/** The rubric to save, or what to fix first. */
export function fromDraft(d: RubricDraft): { rubric: Rubric; problem?: undefined } | { rubric?: undefined; problem: string } {
  const name = d.name.trim().replace(/\s+/g, " ");
  if (!name) return { problem: "Give the rubric a name." };
  if (d.rows.length === 0) return { problem: "Add a row." };
  const rows: RubricRow[] = [];
  for (const [i, r] of d.rows.entries()) {
    const title = r.title.trim().replace(/\s+/g, " ");
    if (!title) return { problem: `Give row ${i + 1} a name.` };
    const row: RubricRow = { title, desc: r.desc.trim(), kind: r.kind, points: 0, levels: [] };
    if (r.kind === "points") {
      const p = readSpan(r.points);
      if (!p || p.max <= 0 || p.max > 1000) return { problem: `${says(r, i)} needs points, from 0.01 to 1000.` };
      row.points = p.max;
    } else if (r.kind === "levels") {
      if (r.levels.length < 2) return { problem: `${says(r, i)} needs at least 2 levels.` };
      for (const [n, l] of r.levels.entries()) {
        const s = readSpan(l.points);
        if (!s || s.max > 1000) return { problem: `${says(r, i)}: type the points for ${l.name.trim() ? `“${l.name.trim()}”` : `level ${n + 1}`}, like 3 or 1 to 2.` };
        row.levels.push({ name: l.name.trim(), min: s.min, max: s.max, desc: l.desc.trim() });
      }
      row.levels.sort((a, b) => b.max - a.max || b.min - a.min);
      row.points = row.levels[0].max;
      if (row.points <= 0) return { problem: `${says(r, i)} needs a level worth more than 0 points.` };
    }
    rows.push(row);
  }
  if (rubricTotal({ rows }) > 1000) return { problem: "The rubric’s points can add up to at most 1000." };
  return { rubric: { name, scoring: d.scoring, order: d.order, range: d.range, rows } };
}

/** Read from the database or a form; null when it isn't one. Old rubrics had only names and points. */
export function readRubric(value: unknown): Rubric | null {
  const v = value as Partial<Rubric> | null;
  if (!v || typeof v !== "object" || !Array.isArray(v.rows) || v.rows.length > MAX_ROWS) return null;
  return {
    name: text(v.name, 200),
    scoring: v.scoring === "feedback" ? "feedback" : "points",
    order: v.order === "low" ? "low" : "high",
    range: v.range === true,
    rows: v.rows.map(readRow),
  };
}
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const amount = (v: unknown) => (Number.isFinite(Number(v)) ? cents(Number(v)) : 0);
export function readRow(value: unknown): RubricRow {
  const r = (value ?? {}) as Partial<RubricRow>;
  const kind: RubricRowKind = r.kind === "levels" || r.kind === "note" ? r.kind : "points";
  return {
    title: text(r.title, 200),
    desc: text(r.desc, 1000),
    kind,
    points: amount(r.points),
    levels: kind === "levels" && Array.isArray(r.levels) ? r.levels.slice(0, MAX_LEVELS).map((l) => ({ name: text(l?.name, 60), min: amount(l?.min), max: amount(l?.max), desc: text(l?.desc, 1000) })) : [],
  };
}

/** Checked on the server before the database checks it: a clean rubric, or what's wrong. */
export function checkRubric(value: unknown): Rubric | string {
  const r = readRubric(value);
  if (!r) return "Reload the page and try again.";
  const out = fromDraft(toDraft(r));
  return out.rubric ?? out.problem;
}

export function checkRubricUse(value: unknown): RubricUse | string {
  const v = (value ?? {}) as Partial<RubricUse>;
  const rubric = checkRubric(v.rubric);
  if (typeof rubric === "string") return rubric;
  const sets_score = v.sets_score !== false && rubric.scoring === "points";
  if (sets_score && rubricTotal(rubric) <= 0) return "A rubric that sets the score needs a row with points.";
  return {
    rubric,
    rubric_id: typeof v.rubric_id === "string" ? v.rubric_id : null,
    sets_score,
    show_before: v.show_before !== false,
    show_total: v.show_total !== false,
    self_score: v.self_score === true,
    ...(v.regrade === "redo" || v.regrade === "keep" ? { regrade: v.regrade } : {}),
  };
}

/** A hand-in's rubric as the database keeps it; null without one. */
export function readRubricUse(value: unknown): RubricUse | null {
  const v = value as Partial<RubricUse> | null;
  const rubric = v ? readRubric(v.rubric) : null;
  return v && rubric ? { rubric, rubric_id: v.rubric_id ?? null, sets_score: v.sets_score === true, show_before: v.show_before === true, show_total: v.show_total === true, self_score: v.self_score === true } : null;
}

/** Whether a change matters to scores already given: rows, their names and their points, not descriptions. */
export const scoringKey = (r: Rubric | null) => (r ? JSON.stringify(r.rows.map((x) => [x.title, x.kind, x.points, x.levels.map((l) => [l.min, l.max])])) : "");
export const sameScoring = (a: { rubric: Rubric; sets_score: boolean } | null, b: { rubric: Rubric; sets_score: boolean } | null) =>
  (a?.sets_score ?? false) === (b?.sets_score ?? false) && scoringKey(a?.rubric ?? null) === scoringKey(b?.rubric ?? null);
