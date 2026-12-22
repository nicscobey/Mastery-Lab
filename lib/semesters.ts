// Semesters (docs/letter-grades-semesters-design.md, step 4): the dates, and
// a first guess at them from the school calendar. Pure, safe in client
// components. Days are "2026-12-18".

export type Term = 1 | 2;
export const TERMS: Term[] = [1, 2];
export type TermDates = { startsOn: string; s1EndsOn: string; s2StartsOn: string; endsOn: string };
/** `current`: Semester 1 until Semester 2 starts. `only`: the class runs for that semester, so it has one grade. */
export type Terms = TermDates & { today: string; current: Term; only: Term | null };

export const termName = (t: Term) => `Semester ${t}`;
export const toTerm = (v: unknown): Term | null => (Number(v) === 1 ? 1 : Number(v) === 2 ? 2 : null);

/** What the database sends; null when the class has no semesters. */
export function toTerms(raw: unknown): Terms | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const day = (k: string) => (typeof r[k] === "string" ? (r[k] as string).slice(0, 10) : null);
  const [startsOn, s1EndsOn, s2StartsOn, endsOn, today] = ["starts_on", "s1_ends_on", "s2_starts_on", "ends_on", "today"].map(day);
  if (!startsOn || !s1EndsOn || !s2StartsOn || !endsOn || !today) return null;
  return { startsOn, s1EndsOn, s2StartsOn, endsOn, today, current: toTerm(r.only) ?? toTerm(r.current) ?? 1, only: toTerm(r.only) };
}

/** The semester has started. */
export const hasStarted = (terms: Terms, t: Term) => t === 1 || terms.today >= terms.s2StartsOn;

/** The semester a page shows: the one asked for, else the current one. Null: one grade for the class. */
export const shownTerm = (terms: Terms | null, asked: Term | null | undefined): Term | null => (terms && !terms.only ? (asked ?? terms.current) : null);

/** "Dec 18, 2026" */
export const dayText = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** What's wrong with typed dates, if anything. */
export function datesProblem(d: TermDates): string | null {
  const all = [d.startsOn, d.s1EndsOn, d.s2StartsOn, d.endsOn];
  if (all.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x))) return "Fill in all four dates.";
  if (d.s1EndsOn < d.startsOn) return "Semester 1 ends before it starts.";
  if (d.s2StartsOn <= d.s1EndsOn) return "Semester 2 has to start after Semester 1 ends.";
  if (d.endsOn < d.s2StartsOn) return "Semester 2 ends before it starts.";
  return null;
}

// The guess --------------------------------------------------------------------

/** A calendar event, on every date it covers. */
export type TermEvent = { title: string; from: string; to: string };
export type Guess = TermDates & {
  /** Dates the calendar names; the rest are worked out. */
  found: (keyof TermDates)[];
};

const WHICH: [Term, RegExp][] = [
  [1, /\b(?:semester|sem)\.?\s*(?:1|one|i)\b|\b(?:1st|first|fall)\s+(?:semester|sem)\b/i],
  [2, /\b(?:semester|sem)\.?\s*(?:2|two|ii)\b|\b(?:2nd|second|spring)\s+(?:semester|sem)\b/i],
];
const ENDS = /\bends?\b|\bending\b|\blast day\b|\bfinal day\b|\bclos(?:es|e|ing)\b/i;
const STARTS = /\bbegins?\b|\bbeginning\b|\bstarts?\b|\bfirst day\b|\bopens?\b/i;

/**
 * The semester dates, from events such as "Semester 1 ends" or "End of First
 * Semester", else an even split of the school days. Null without either:
 * there's nothing to go on. `days`: the school days, in order.
 */
export function guessDates(events: TermEvent[], days: string[]): Guess | null {
  const named: Partial<TermDates> = {};
  const note = (key: keyof TermDates, day: string) => {
    named[key] ??= day;
  };
  for (const e of [...events].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    // "End of Semester 1 / Semester 2 begins" is two.
    for (const part of e.title.split(/\s*(?:[/;&,|]|\band\b| - )\s*/i)) {
      const which = WHICH.filter(([, re]) => re.test(part)).map(([t]) => t);
      if (which.length !== 1) continue;
      const [t] = which;
      const end = ENDS.test(part);
      if (end === STARTS.test(part)) continue;
      if (end) note(t === 1 ? "s1EndsOn" : "endsOn", e.to);
      else note(t === 1 ? "startsOn" : "s2StartsOn", e.from);
    }
  }
  if (days.length < 2 && !(named.s1EndsOn && named.s2StartsOn)) return null;
  const found = (Object.keys(named) as (keyof TermDates)[]).sort();
  const startsOn = named.startsOn ?? days[0];
  const endsOn = named.endsOn ?? days[days.length - 1];
  const inYear = days.filter((d) => d >= (startsOn ?? "") && d <= (endsOn ?? "9999"));
  const s1EndsOn =
    named.s1EndsOn ??
    (named.s2StartsOn ? (days.filter((d) => d < named.s2StartsOn!).at(-1) ?? addDays(named.s2StartsOn, -1)) : inYear[Math.ceil(inYear.length / 2) - 1]);
  if (!startsOn || !endsOn || !s1EndsOn) return null;
  const s2StartsOn = named.s2StartsOn ?? days.find((d) => d > s1EndsOn) ?? addDays(s1EndsOn, 1);
  const guess = { startsOn, s1EndsOn, s2StartsOn, endsOn };
  // Events that don't fit together are no better than none.
  if (datesProblem(guess)) return found.length > 0 ? guessDates([], days) : null;
  return { ...guess, found };
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
