// Matching, put in order, sort into groups and click the picture
// (docs/review/question-types.md, part 7): what the teacher sets, what a
// student is shown and gives, and the marks. The database checks and scores
// with the same rules (migration 20270522120000); this module also scores a
// preview, where nothing is saved. Safe on both sides.

export type PlacedType = "match" | "order" | "sort" | "click";
export const isPlaced = (type: string | null | undefined): type is PlacedType => type === "match" || type === "order" || type === "sort" || type === "click";

/** In percent of the picture, from its top left corner. */
export type Point = [number, number];
type Span = { x: number; y: number; w: number; h: number; label?: string | null };
export type Area = ({ shape: "box" } & Span) | ({ shape: "oval" } & Span) | { shape: "outline"; points: Point[]; label?: string | null };

export type MatchSpec = { items: string[]; answers: string[]; extra: string[] };
export type OrderSpec = { items: string[]; top: string | null; bottom: string | null };
export type SortSpec = { groups: { name: string; items: string[] }[]; extra: string[] };
export type ClickSpec = { picture: string; areas: Area[]; every: boolean };
export type PlacedSpec = MatchSpec | OrderSpec | SortSpec | ClickSpec;

export type MatchAsk = { items: string[]; answers: string[]; /** An answer can be used more than once. */ again: boolean };
export type OrderAsk = { items: string[]; top: string | null; bottom: string | null };
export type SortAsk = { groups: string[]; items: string[]; /** Some items may fit no group. */ loose: boolean };
export type ClickAsk = { picture: string; pins: number };
export type PlacedAsk = MatchAsk | OrderAsk | SortAsk | ClickAsk;

export type PlacedGiven = { put: (string | null)[] } | { order: string[] } | { in: Record<string, number> } | { pins: Point[] };

/** Once it's answered: each part's mark (by item for a sort), and the right answers. */
export type PlacedMarks = { correct: boolean; right: number; total: number; marks: boolean[] | Record<string, boolean>; key: PlacedSpec };

export const LIMITS = { word: 500, label: 60, end: 100, match: 30, extra: 20, order: 20, groups: 8, sort: 40, areas: 20, outline: 100 } as const;

const tidy = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const wordsOf = (v: unknown) => (Array.isArray(v) ? v.map(tidy) : []);
const twice = (list: string[]) => list.find((w, i) => list.indexOf(w) !== i);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : NaN);
const inside = (...v: number[]) => v.every((n) => n >= 0 && n <= 100);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function readArea(v: unknown): Area | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const label = tidy(o.label).slice(0, LIMITS.label) || null;
  if (o.shape === "outline") {
    const points = (Array.isArray(o.points) ? o.points : []).map((p): Point => [num(p?.[0]), num(p?.[1])]);
    return points.length >= 3 && points.length <= LIMITS.outline && inside(...points.flat()) ? { shape: "outline", points, label } : null;
  }
  if (o.shape !== "box" && o.shape !== "oval") return null;
  const [x, y, w, h] = [num(o.x), num(o.y), num(o.w), num(o.h)];
  return inside(x, y) && w >= 0.5 && h >= 0.5 && x + w <= 100.01 && y + h <= 100.01 ? { shape: o.shape, x, y, w, h, label } : null;
}

/** The editor's form ("spec", as JSON), or what to fix. Rows left empty are dropped. */
export function readPlacedSpec(type: PlacedType, raw: unknown): PlacedSpec | string {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(String(raw)) as Record<string, unknown>;
  } catch {
    return "Reload the page and try again.";
  }
  if (!v || typeof v !== "object") return "Reload the page and try again.";
  const long = (list: string[]) => list.some((w) => w.length > LIMITS.word);
  const TOO_LONG = `Keep each one to ${LIMITS.word} characters or fewer.`;
  if (type === "match") {
    const left = wordsOf(v.items);
    const right = wordsOf(v.answers);
    const rows = left.map((item, i) => ({ item, answer: right[i] ?? "" })).filter((r) => r.item || r.answer);
    const extra = [...new Set(wordsOf(v.extra).filter(Boolean))];
    const half = rows.findIndex((r) => !r.item || !r.answer);
    if (half >= 0) return rows[half].item ? `Add the match for “${rows[half].item}”.` : `Add the item that goes with “${rows[half].answer}”.`;
    if (rows.length < 2) return "Add at least 2 pairs.";
    if (rows.length > LIMITS.match) return `Use at most ${LIMITS.match} pairs.`;
    if (extra.length > LIMITS.extra) return `Use at most ${LIMITS.extra} extra wrong answers.`;
    const [items, answers] = [rows.map((r) => r.item), rows.map((r) => r.answer)];
    if (long([...items, ...answers, ...extra])) return TOO_LONG;
    if (twice(items)) return `“${twice(items)}” is there twice.`;
    const both = extra.find((e) => answers.includes(e));
    if (both) return `“${both}” is a right answer, so it can't be an extra wrong answer.`;
    if (new Set([...answers, ...extra]).size < 2) return "Add at least 2 different answers.";
    return { items, answers, extra };
  }
  if (type === "order") {
    const items = wordsOf(v.items).filter(Boolean);
    if (items.length < 2) return "Add at least 2 steps.";
    if (items.length > LIMITS.order) return `Use at most ${LIMITS.order} steps.`;
    if (long(items)) return TOO_LONG;
    if (twice(items)) return `“${twice(items)}” is there twice.`;
    const [top, bottom] = [tidy(v.top), tidy(v.bottom)];
    if (top.length > LIMITS.end || bottom.length > LIMITS.end) return `Keep each label to ${LIMITS.end} characters or fewer.`;
    return { items, top: top || null, bottom: bottom || null };
  }
  if (type === "sort") {
    const groups = (Array.isArray(v.groups) ? (v.groups as Record<string, unknown>[]) : [])
      .map((g) => ({ name: tidy(g?.name), items: wordsOf(g?.items).filter(Boolean) }))
      .filter((g) => g.name || g.items.length);
    const extra = wordsOf(v.extra).filter(Boolean);
    if (groups.some((g) => !g.name)) return "Give every group a name.";
    if (groups.length < 2) return "Add at least 2 groups.";
    if (groups.length > LIMITS.groups) return `Use at most ${LIMITS.groups} groups.`;
    const names = groups.map((g) => g.name);
    if (twice(names)) return `Two groups are named “${twice(names)}”.`;
    const sorted = groups.flatMap((g) => g.items);
    const all = [...sorted, ...extra];
    if (sorted.length < 2) return "Add at least 2 items to sort.";
    if (all.length > LIMITS.sort || extra.length > LIMITS.extra) return `Use at most ${LIMITS.sort} items.`;
    if (long([...names, ...all])) return TOO_LONG;
    if (twice(all)) return `“${twice(all)}” is there twice. An item can be in only one group.`;
    return { groups, extra };
  }
  if (typeof v.picture !== "string" || !UUID.test(v.picture)) return "Add the picture students click.";
  const areas = (Array.isArray(v.areas) ? v.areas : []).map(readArea);
  if (areas.length === 0) return "Mark at least one right area on the picture.";
  if (areas.length > LIMITS.areas) return `Mark at most ${LIMITS.areas} right areas.`;
  if (areas.some((a) => a === null)) return "One of the right areas can't be read. Remove it and draw it again.";
  return { picture: v.picture, areas: areas as Area[], every: v.every === true && areas.length > 1 };
}

/** A seeded shuffle: the same seed always gives the same order. */
function mixed<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Any of the four, by its shape, for a save that doesn't say which it is. */
export function readAnyPlaced(v: unknown): PlacedGiven | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const type = "put" in o ? "match" : "order" in o ? "order" : "in" in o ? "sort" : "pins" in o ? "click" : null;
  return type && readPlacedGiven(type, o);
}

/** Click the picture: the picture's id, from what's asked or the teacher's settings. */
export const askedPicture = (v: unknown): string | null => {
  const id = (v as { picture?: unknown } | null | undefined)?.picture;
  return typeof id === "string" ? id : null;
};

export const pinsAsked = (spec: ClickSpec) => (spec.every ? spec.areas.length : 1);

/** What a preview or a printed page shows, as private.placed_ask does for students (its own mixed-up order). */
export function placedAsk(type: PlacedType, spec: PlacedSpec, seed: string): PlacedAsk {
  if (type === "match") {
    const s = spec as MatchSpec;
    return { items: s.items, answers: mixed([...new Set([...s.answers, ...s.extra])], seed), again: new Set(s.answers).size < s.answers.length };
  }
  if (type === "order") {
    const s = spec as OrderSpec;
    const m = mixed(s.items, seed);
    return { top: s.top, bottom: s.bottom, items: m.every((x, i) => x === s.items[i]) ? [...m.slice(1), m[0]] : m };
  }
  if (type === "sort") {
    const s = spec as SortSpec;
    return { groups: s.groups.map((g) => g.name), items: mixed([...s.groups.flatMap((g) => g.items), ...s.extra], seed), loose: s.extra.length > 0 };
  }
  const s = spec as ClickSpec;
  return { picture: s.picture, pins: pinsAsked(s) };
}

/** From the browser: the right shape, or null. The database checks the words against the question. */
export function readPlacedGiven(type: PlacedType, v: unknown): PlacedGiven | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const word = (x: unknown): x is string => typeof x === "string" && x.length <= LIMITS.word;
  if (type === "match") {
    const put = Array.isArray(o.put) && o.put.length <= LIMITS.match && o.put.every((x) => x === null || word(x)) ? (o.put as (string | null)[]) : null;
    return put?.some((x) => x !== null) ? { put } : null;
  }
  if (type === "order") return Array.isArray(o.order) && o.order.length > 0 && o.order.length <= LIMITS.order && o.order.every(word) ? { order: o.order } : null;
  if (type === "sort") {
    if (!o.in || typeof o.in !== "object" || Array.isArray(o.in)) return null;
    const list = Object.entries(o.in as Record<string, unknown>);
    const ok = list.length > 0 && list.length <= LIMITS.sort && list.every(([k, n]) => word(k) && typeof n === "number" && Number.isInteger(n) && n >= 0 && n < LIMITS.groups);
    return ok ? { in: Object.fromEntries(list) as Record<string, number> } : null;
  }
  const pins = (Array.isArray(o.pins) ? o.pins : []).map((p): Point => [num(p?.[0]), num(p?.[1])]);
  return pins.length > 0 && pins.length <= LIMITS.areas && inside(...pins.flat()) ? { pins } : null;
}

/** What's left to place: practice checks an answer only at 0. */
export function leftToPlace(type: PlacedType, ask: PlacedAsk, given: PlacedGiven | null): number {
  if (type === "match") return given && "put" in given ? given.put.filter((x) => x === null).length : (ask as MatchAsk).items.length;
  // The steps start in some order: it's an answer once it's been looked at and changed.
  if (type === "order") return given ? 0 : 1;
  if (type === "sort") {
    const a = ask as SortAsk;
    const n = given && "in" in given ? Object.keys(given.in).length : 0;
    return a.loose ? (n > 0 ? 0 : 1) : a.items.length - n;
  }
  return (ask as ClickAsk).pins - (given && "pins" in given ? given.pins.length : 0);
}

/** The middle of an area's top edge: where its label goes. */
export function areaTop(a: Area): Point {
  if (a.shape !== "outline") return [a.x + a.w / 2, a.y];
  const xs = a.points.map((p) => p[0]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...a.points.map((p) => p[1]))];
}

export function inArea(a: Area, [x, y]: Point): boolean {
  if (a.shape === "box") return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
  if (a.shape === "oval") return ((x - a.x - a.w / 2) / (a.w / 2)) ** 2 + ((y - a.y - a.h / 2) / (a.h / 2)) ** 2 <= 1;
  let hit = false;
  for (let i = 0, j = a.points.length - 1; i < a.points.length; j = i, i += 1) {
    const [[xi, yi], [xj, yj]] = [a.points[i], a.points[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The marks, as private.check_placed gives them. `part`: the share of the points with partial points on. */
export function checkPlaced(type: PlacedType, spec: PlacedSpec, given: PlacedGiven | null): PlacedMarks & { part: number } {
  const done = (marks: boolean[] | Record<string, boolean>, right: number, total: number, correct = right === total) => {
    const ok = given !== null && correct;
    return { correct: ok, right, total, marks, key: spec, part: ok ? 1 : given === null || type === "click" ? 0 : right / total };
  };
  const list = (key: string[], mine: (string | null)[]) => {
    const marks = key.map((k, i) => mine[i] === k);
    return done(marks, marks.filter(Boolean).length, key.length);
  };
  if (type === "match") return list((spec as MatchSpec).answers, given && "put" in given ? given.put : []);
  if (type === "order") return list((spec as OrderSpec).items, given && "order" in given ? given.order : []);
  if (type === "sort") {
    const s = spec as SortSpec;
    const mine = given && "in" in given ? given.in : {};
    const marks: Record<string, boolean> = {};
    s.groups.forEach((g, n) => g.items.forEach((i) => (marks[i] = mine[i] === n)));
    const [right, total] = [Object.values(marks).filter(Boolean).length, Object.keys(marks).length];
    const off = s.extra.filter((e) => mine[e] !== undefined).length;
    s.extra.forEach((e) => (marks[e] = mine[e] === undefined));
    return done(marks, Math.max(0, right - off), total, right === total && off === 0);
  }
  const s = spec as ClickSpec;
  const pins = given && "pins" in given ? given.pins : [];
  const marks = pins.map((p) => s.areas.some((a) => inArea(a, p)));
  if (!s.every) return done(marks, marks.some(Boolean) ? 1 : 0, 1);
  const hit = s.areas.filter((a) => pins.some((p) => inArea(a, p))).length;
  return done(marks, hit, s.areas.length, hit === s.areas.length && marks.every(Boolean));
}

/** Under a wrong answer: "2 of 3 are matched right." */
export function marksLine(type: PlacedType, m: { right: number; total: number }): string {
  const n = `${m.right} of ${m.total}`;
  if (type === "match") return `${n} ${m.right === 1 ? "is" : "are"} matched right.`;
  if (type === "order") return `${n} ${m.right === 1 ? "is" : "are"} in the right place.`;
  if (type === "sort") return `${n} ${m.right === 1 ? "is" : "are"} in the right group.`;
  return m.total > 1 ? `You found ${n} areas.` : "The right area is shaded.";
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One line about it, for the teacher's lists. */
export function placedSummary(type: PlacedType, spec: PlacedSpec | null | undefined): string {
  if (!spec) return "";
  if (type === "match") return count((spec as MatchSpec).items.length, "pair");
  if (type === "order") return count((spec as OrderSpec).items.length, "step");
  if (type === "sort") return `${count((spec as SortSpec).groups.flatMap((g) => g.items).length, "item")} in ${(spec as SortSpec).groups.length} groups`;
  return count((spec as ClickSpec).areas.length, "right area");
}

/** The answer in words, for the printed key and lists. */
export function placedKeyText(type: PlacedType, spec: PlacedSpec): string {
  if (type === "match") return (spec as MatchSpec).items.map((x, i) => `${x} = ${(spec as MatchSpec).answers[i]}`).join("; ");
  if (type === "order") return (spec as OrderSpec).items.map((x, i) => `${i + 1}. ${x}`).join("  ");
  if (type === "sort") return (spec as SortSpec).groups.map((g) => `${g.name}: ${g.items.join(", ") || "none"}`).join("; ");
  const named = (spec as ClickSpec).areas.flatMap((a) => (a.label ? [a.label] : []));
  return named.length ? named.join(", ") : "The shaded area";
}
