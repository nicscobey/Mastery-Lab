import type { GradeTrack, Why } from "@/lib/grades-over-time";
import { oneDecimal } from "@/lib/letters";

// The graph of grades over time (docs/grades-page-design.md §4a): what to draw
// and say for a range of days, a choice of classes and a day picked on it.
// Days are whole numbers (days since Jan 1, 1970) in the viewer's own time
// zone. Pure functions, safe in client components.

/** Each class keeps one color and one shape everywhere. Every pair is told apart by people who are color-blind, and each stands out on white. */
const COLORS = ["#003260", "#bd7b41", "#1ea28f", "#b0267c", "#4f84fe", "#6b1e1f", "#3d2ccd", "#566609"];
/** In a 14 by 14 box: circle, square, triangle, diamond, triangle down, plus, hexagon, X. */
const SHAPES = [
  "M7 1.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z",
  "M2 2H12V12H2z",
  "M7 1L13 12.5H1z",
  "M7 .5L13.5 7L7 13.5L.5 7z",
  "M1 1.5H13L7 13z",
  "M5 1H9V5H13V9H9V13H5V9H1V5H5z",
  "M4 1.5H10L13.5 7L10 12.5H4L.5 7z",
  "M3.2 .8L7 4.6L10.8 .8L13.2 3.2L9.4 7L13.2 10.8L10.8 13.2L7 9.4L3.2 13.2L.8 10.8L4.6 7L.8 3.2z",
];
export type Look = { color: string; shape: string };
/** A ninth class gets the first color again, with another shape. */
export const lookOf = (place: number): Look => ({ color: COLORS[place % 8], shape: SHAPES[(place + Math.floor(place / 8)) % 8] });

/** Below this many scores a grade isn't drawn as a line: one score moves it a lot. */
export const ENOUGH = 5;

// ---------------------------------------------------------------------------
// Days

const DAY = 86_400_000;
export const localDay = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
};
export const utcDay = (ms: number) => Math.floor(ms / DAY);
/** "2026-11-12" and back. */
export const dayOfIso = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
export const isoOfDay = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
const format = (d: number, o: Intl.DateTimeFormatOptions) => new Date(d * DAY).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
/** "Nov 12", "Thu, Nov 12". */
export const dayText = (d: number) => format(d, { month: "short", day: "numeric" });
export const longDayText = (d: number) => format(d, { weekday: "short", month: "short", day: "numeric" });

// ---------------------------------------------------------------------------
// A class's line, day by day

/** The grade from day `d` until the next. `by`: since the one before, in points; null when nothing came before. */
export type DayStep = { d: number; grade: number | null; letter: string | null; n: number; by: number | null; why: Why[] };
/** `from`: the day it has enough scores to be a line; null while it hasn't. */
export type Stretch = { name: string | null; steps: DayStep[]; end: number; from: number | null };
export type GraphClass = Look & { id: string; name: string; stretches: Stretch[]; semester: GradeTrack["semester"] };

/** One step a day, with everything that happened on it: an item's last change only, the biggest items first. */
export function toGraphClass(line: GradeTrack, look: Look, dayOf: (ms: number) => number, today: number): GraphClass {
  return {
    ...look,
    id: line.id,
    name: line.name,
    semester: line.semester,
    stretches: line.stretches.map((s) => {
      const steps: DayStep[] = [];
      for (const x of s.steps) {
        const d = Math.min(dayOf(x.at), today);
        const same = steps.at(-1)?.d === d ? steps.pop()! : null;
        const before = steps.at(-1)?.grade ?? null;
        const why = [...new Map([...(same?.why ?? []), ...x.why].map((w) => [w.id, w])).values()].sort((a, b) => b.points - a.points);
        steps.push({ d, grade: x.grade, letter: x.letter, n: x.n, why, by: x.grade === null || before === null ? null : oneDecimal(oneDecimal(x.grade) - oneDecimal(before)) });
      }
      const last = steps.at(-1)!.d;
      return { name: s.name, steps, end: s.endsOn ? Math.max(Math.min(dayOfIso(s.endsOn), today), last) : today, from: steps.find((p) => p.n >= ENOUGH && p.grade !== null)?.d ?? null };
    }),
  };
}

const stretchAt = (c: GraphClass, d: number) => c.stretches.filter((s) => s.steps[0].d <= d).at(-1) ?? null;
const stepAt = (c: GraphClass, d: number) => stretchAt(c, d)?.steps.filter((p) => p.d <= d).at(-1) ?? null;
const hasLine = (c: GraphClass) => c.stretches.some((s) => s.from !== null);

// ---------------------------------------------------------------------------
// What's on screen

export type Range = "2w" | "4w" | "semester" | "year" | "pick";
export type GraphChoice = { hidden: string[]; range: Range; from: number | null; to: number | null; day: number | null };

/** "Up 1.4%", "Down 3.5%", "No change". */
export const moveText = (by: number) => (Math.abs(by) < 0.05 ? "No change" : `${by > 0 ? "Up" : "Down"} ${oneDecimal(Math.abs(by))}%`);
export const gradeWords = (p: Pick<DayStep, "grade" | "letter">) => (p.grade === null ? "No grade" : `${oneDecimal(p.grade)}%${p.letter ? ` ${p.letter}` : ""}`);
const whyText = (p: DayStep) => (p.why.length === 0 ? "" : `${p.why[0].text}${p.why.length > 1 ? ` and ${p.why.length - 1} more` : ""}`);

export type GraphRow = Look & { id: string; name: string; grade: string; say: string; move: string | null; by: number; changed: boolean };

export function rangeOf(classes: GraphClass[], c: GraphChoice, today: number): { from: number; to: number; ok: boolean } {
  const all = classes.flatMap((x) => x.stretches.flatMap((s) => s.steps.map((p) => p.d)));
  const first = all.length > 0 ? Math.min(...all) : today - 28;
  const term = classes.find((x) => x.semester)?.semester;
  const from = c.range === "2w" ? today - 14 : c.range === "4w" ? today - 28 : c.range === "pick" ? (c.from ?? today - 28) : c.range === "semester" && term ? Math.max(dayOfIso(term.startsOn), first) : first;
  const to = c.range === "pick" ? (c.to ?? today) : today;
  if (c.range === "pick") return { from, to: to > from ? to : from + 1, ok: to > from };
  return { from: Math.min(from, to - 1), to, ok: true };
}

/** Everything the graph shows. x and y are percents of its width and height; `height` is in pixels, to space the names. */
export function gradeGraph(classes: GraphClass[], c: GraphChoice, today: number, height: number) {
  const graded = classes.filter((x) => x.stretches.length > 0);
  const shown = graded.filter((x) => !c.hidden.includes(x.id));
  const one = shown.length === 1;
  const { from: a, to: b, ok } = rangeOf(classes, c, today);
  const drawn = shown.filter(hasLine);
  const X = (d: number) => Math.max(0, Math.min(100, ((d - a) / (b - a)) * 100));

  let low = 100;
  let high = 100;
  for (const x of drawn) {
    for (const s of x.stretches) {
      if (s.from === null) continue;
      s.steps.forEach((p, i) => {
        // One score out of two can be 0%: before there are enough, it doesn't squash everyone's lines.
        if (p.grade === null || p.d < s.from! || (s.steps[i + 1]?.d ?? s.end) < a || p.d > b) return;
        low = Math.min(low, p.grade);
        high = Math.max(high, p.grade);
      });
    }
  }
  // 50 to 100%, further only for a grade that is: extra credit and curves can pass 100.
  const bottom = Math.max(0, Math.min(50, Math.floor(low / 10) * 10));
  const top = Math.ceil(oneDecimal(high) / 10) * 10;
  const Y = (g: number) => ((top - Math.min(top, Math.max(bottom, g))) / (top - bottom)) * 100;
  const fits = (g: number) => g >= bottom && g <= top;
  let off = false;
  const f = (n: number) => n.toFixed(2);

  const lines = drawn.map((x, at) => {
    let early = "";
    let line = "";
    let same = "";
    for (const s of x.stretches) {
      if (s.from === null) continue;
      const end = Math.min(s.end, b);
      let was: string | null = null;
      s.steps.forEach((p, i) => {
        if (p.grade === null) {
          was = null;
          return;
        }
        const y = f(Y(p.grade));
        const x0 = Math.max(p.d, a);
        const x1 = Math.min(s.steps[i + 1]?.d ?? end, end);
        if (p.d <= b && x1 >= x0) {
          const up = was !== null && p.d >= a ? `M${f(X(p.d))} ${was}V${y}` : "";
          if (p.d < s.from!) {
            // Past the edge of the graph: the line leaves it, and comes back.
            if (!fits(p.grade)) off = true;
            early += fits(p.grade) ? `${up}M${f(X(x0))} ${y}H${f(X(x1))}` : up;
          }
          else {
            if (p.d === s.from) early += up;
            else line += up;
            // Where an earlier class has the same grade, dashes, so both colors show.
            const others = drawn.slice(0, at);
            const cuts = [x0, x1, ...others.flatMap((o) => o.stretches.flatMap((t) => t.steps.map((q) => q.d))).filter((d) => d > x0 && d < x1)].sort((m, n) => m - n);
            for (let k = 0; k < cuts.length - 1; k += 1) {
              if (cuts[k] === cuts[k + 1]) continue;
              const twin = others.some((o) => {
                const t = stretchAt(o, cuts[k]);
                const q = stepAt(o, cuts[k]);
                return !!t && t.from !== null && cuts[k] >= t.from && cuts[k] < t.end && q?.grade != null && Math.abs(q.grade - p.grade!) < 0.45;
              });
              const d = `M${f(X(cuts[k]))} ${y}H${f(X(cuts[k + 1]))}`;
              if (twin) same += d;
              else line += d;
            }
          }
        }
        was = y;
      });
    }
    return { id: x.id, color: x.color, early, line, same };
  });

  // The days a shown class changed, to step through.
  const days = [...new Set(shown.flatMap((x) => x.stretches.flatMap((s) => s.steps.map((p) => p.d))))].filter((d) => d >= a && d <= b).sort((m, n) => m - n);
  const day = c.day !== null && c.day >= a && c.day <= b ? c.day : null;
  const t = day ?? b;
  const before = days.filter((d) => (day === null ? true : d < day)).at(-1) ?? null;
  const after = day === null ? null : (days.find((d) => d > day) ?? null);

  /** From the start of the range, or of the class's line if that's later. */
  const sinceStart = (x: GraphClass, until: number) => {
    const s = stretchAt(x, until);
    const p = stepAt(x, until);
    if (!s || s.from === null || s.from > until || !p || p.grade === null) return null;
    const d = Math.max(a, s.from);
    const q = s.steps.filter((r) => r.d <= d).at(-1);
    return q && q.grade !== null ? { d, was: q.grade, now: p.grade, by: oneDecimal(oneDecimal(p.grade) - oneDecimal(q.grade)) } : null;
  };

  const rows = shown
    .map((x): GraphRow & { sort: number } => {
      const p = stepAt(x, t);
      const s = stretchAt(x, t);
      const changed = day !== null && p?.d === day;
      const row = { id: x.id, name: x.name, color: x.color, shape: x.shape, grade: p ? gradeWords(p) : "No grade", sort: p?.grade ?? -1, changed, by: 0, move: null as string | null };
      if (!p || !s) return { ...row, say: "No grade yet on this day" };
      if (changed) return { ...row, say: whyText(p), by: p.by ?? 0, move: p.by !== null ? moveText(p.by) : p.grade !== null && p === s.steps[0] ? "First score" : null };
      if (s.from === null) return { ...row, say: `${p.n} ${p.n === 1 ? "score" : "scores"} so far. The line starts at ${ENOUGH}.` };
      if (day !== null) return { ...row, say: "No change this day" };
      const since = sinceStart(x, t);
      if (since?.d === t && t === s.from) return { ...row, say: `Its line starts here, with ${p.n} scores.` };
      return since ? { ...row, by: since.by, move: moveText(since.by), say: `Since ${dayText(since.d)}, from ${oneDecimal(since.was)}%` } : { ...row, say: "" };
    })
    .sort((m, n) => n.sort - m.sort);
  const hits = rows.filter((r) => r.changed);

  const moved = shown.flatMap((x) => {
    const s = sinceStart(x, b);
    return s ? [{ name: x.name, ...s }] : [];
  });
  const biggest = [...moved].sort((m, n) => Math.abs(n.by) - Math.abs(m.by))[0];
  const ups = moved.filter((m) => m.by > 0.04).length;
  const downs = moved.filter((m) => m.by < -0.04).length;
  const summary = !biggest
    ? ""
    : one
      ? Math.abs(biggest.by) < 0.05
        ? `No change since ${dayText(biggest.d)}: ${oneDecimal(biggest.now)}%.`
        : `${moveText(biggest.by)} since ${dayText(biggest.d)}, from ${oneDecimal(biggest.was)}% to ${oneDecimal(biggest.now)}%.`
      : ups + downs === 0
        ? "No changes."
        : `${[ups && `${ups} up`, downs && `${downs} down`].filter(Boolean).join(", ")}. Biggest change: ${biggest.name}, ${moveText(biggest.by).toLowerCase()}.`;

  // A dot on each change with one class; on the day picked, each class's own shape.
  const marks: (Look & { key: string; x: number; y: number; size: number })[] = [];
  for (const x of drawn) {
    if (one) {
      for (const s of x.stretches) {
        if (s.from === null) continue;
        for (const p of s.steps) {
          if (p.grade !== null && fits(p.grade) && p.d >= a && p.d <= b && p.d !== day && (p.by === null || Math.abs(p.by) >= 1)) {
            marks.push({ key: `${s.name}:${p.d}`, x: X(p.d), y: Y(p.grade), color: p.d < s.from ? "#5b6672" : x.color, shape: SHAPES[0], size: 9 });
          }
        }
      }
    }
    if (day !== null) {
      const p = stepAt(x, day);
      if (p && p.grade !== null && fits(p.grade) && stretchAt(x, day)!.from !== null) marks.push({ key: x.id, x: X(day), y: Y(p.grade), color: x.color, shape: x.shape, size: p.d === day ? 19 : 12 });
    }
  }

  return {
    from: a, to: b, ok, day, before, after, lines, marks, rows, one, summary,
    dayX: X(t),
    nearest: (part: number) => {
      const d = a + part * (b - a);
      return days.length === 0 ? null : days.reduce((m, n) => (Math.abs(n - d) < Math.abs(m - d) ? n : m));
    },
    heading: day === null ? `${b === today ? "Now, " : ""}${longDayText(b)}` : `${longDayText(day)}: ${hits.length === 1 ? `${hits[0].name}${hits[0].move ? `, ${hits[0].move.toLowerCase()}` : ""}` : `${hits.length} classes changed`}`,
    labels: spread(
      drawn.flatMap((x) => {
        const s = stretchAt(x, b);
        const p = stepAt(x, b);
        return s && s.from !== null && s.from <= b && p && p.grade !== null ? [{ id: x.id, name: x.name, color: x.color, shape: x.shape, grade: `${oneDecimal(p.grade)}%`, y: Y(p.grade) }] : [];
      }),
      height,
    ),
    grid: Array.from({ length: (top - bottom) / 10 + 1 }, (_, i) => top - i * 10).map((v) => ({ value: v, y: Y(v), base: v === bottom })),
    ticks: ticksOf(a, b).map((k) => ({ ...k, x: X(k.d) })),
    /** Some of what's drawn is from before there were enough scores. */
    early: lines.some((l) => l.early !== ""),
    /** Some of that is past the edge of the graph. */
    off,
    twins: lines.some((l) => l.same !== ""),
    empty: shown.length === 0 ? ("hidden" as const) : drawn.length === 0 ? ("few" as const) : null,
    changes: shown
      .flatMap((x) => x.stretches.flatMap((s) => s.steps.filter((p) => p.d >= a && p.d <= b).map((p) => ({
        key: `${x.id}:${s.name}:${p.d}`, d: p.d, name: x.name, color: x.color, shape: x.shape, grade: gradeWords(p),
        move: p.by !== null ? moveText(p.by) : p === s.steps[0] ? "First score" : null, why: p.why.map((w) => w.text),
      }))))
      .sort((m, n) => n.d - m.d),
  };
}
export type GradeGraph = ReturnType<typeof gradeGraph>;

const GAP = 21;
/** Names beside the ends of their lines, moved apart where they'd cover each other. */
function spread<T extends { y: number }>(ends: T[], height: number): (T & { at: number })[] {
  const out = ends.map((e) => ({ ...e, at: (e.y / 100) * height })).sort((m, n) => m.at - n.at);
  // Neighbors too close become one group, centered on where they'd be.
  let groups = out.map((e) => ({ items: [e], center: e.at }));
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < groups.length - 1; i += 1) {
      const [g, h] = [groups[i], groups[i + 1]];
      if (h.center - g.center >= ((g.items.length + h.items.length) / 2) * GAP - 0.01) continue;
      const items = [...g.items, ...h.items];
      const half = ((items.length - 1) / 2) * GAP;
      const center = items.reduce((n, e) => n + (e.y / 100) * height, 0) / items.length;
      groups = [...groups.slice(0, i), { items, center: Math.max(half - 8, Math.min(height + 8 - half, center)) }, ...groups.slice(i + 2)];
      again = true;
      break;
    }
  }
  return groups.flatMap((g) => g.items.map((e, i) => ({ ...e, at: ((g.center + (i - (g.items.length - 1) / 2) * GAP) / height) * 100 })));
}

function ticksOf(a: number, b: number): { d: number; text: string }[] {
  const span = b - a;
  if (span <= 62) {
    const step = span > 40 ? 14 : span > 20 ? 7 : Math.max(1, Math.round(span / 4));
    const out = [];
    for (let d = b - (span > 40 ? 4 : 0); d >= a; d -= step) out.push({ d, text: dayText(d) });
    return out.reverse();
  }
  const out = [];
  const start = new Date(a * DAY);
  for (let m = 1; ; m += 1) {
    const d = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1) / DAY;
    if (d > b) return out;
    out.push({ d, text: format(d, { month: "short" }) });
  }
}
