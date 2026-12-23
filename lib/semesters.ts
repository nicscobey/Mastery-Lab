// Semesters (docs/letter-grades-semesters-design.md, step 4): the dates, and
// a first guess at them from the school calendar. Pure, safe in client
// components. Days are "2026-12-18".

/** 1 and 2 are the semesters; 11 to 14, the quarters; 20, the year. The numbers are the database's. */
export type Term = 1 | 2 | 11 | 12 | 13 | 14 | 20;
/** Where an item counts: also a semester's exam, when the exam has a share of its own. */
export type Place = Term | 21 | 22;
/** What can be closed, in order. */
export const CLOSABLE: Term[] = [11, 12, 1, 13, 14, 2];
export type TermDates = { startsOn: string; s1EndsOn: string; s2StartsOn: string; endsOn: string };
/** `current`: Semester 1 until Semester 2 starts. `only`: the class runs for that semester, so it has one grade. */
export type Terms = TermDates & {
  today: string;
  current: Term;
  only: Term | null;
  /** Each semester is split into quarters, with their own grades. */
  quarters: { q1EndsOn: string; q3EndsOn: string } | null;
  rules: SemesterRules;
};

/** An admin's choices (step 6). */
export type SemesterRules = {
  terms: "semesters" | "quarters" | "year";
  /** A new semester's (or quarter's) grade goes on from the one before. */
  carryOn: boolean;
  /** Two quarters and the exam, out of 100; null: all the semester's work together. */
  shares: [number, number, number] | null;
  /** A grade for the year: the average of the semesters. */
  yearGrade: boolean;
  /** Late work can be handed in after a semester closes. */
  lateWork: boolean;
};
export const DEFAULT_RULES: SemesterRules = { terms: "semesters", carryOn: false, shares: null, yearGrade: false, lateWork: true };
/** A class's own: only what's different from the school's. */
export type OwnRules = Partial<SemesterRules>;
export function toOwnRules(raw: unknown): OwnRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    ...(r.terms === "semesters" || r.terms === "quarters" || r.terms === "year" ? { terms: r.terms } : {}),
    ...(typeof r.carry_on === "boolean" ? { carryOn: r.carry_on } : {}),
    ...(r.shares === null ? { shares: null } : Array.isArray(r.shares) && r.shares.length === 3 ? { shares: r.shares.map(Number) as [number, number, number] } : {}),
    ...(typeof r.year_grade === "boolean" ? { yearGrade: r.year_grade } : {}),
    ...(typeof r.late_work === "boolean" ? { lateWork: r.late_work } : {}),
  };
}
export const toRules = (raw: unknown): SemesterRules => ({ ...DEFAULT_RULES, ...toOwnRules(raw) });
export const fromRules = (r: OwnRules) => ({
  ...(r.terms === undefined ? {} : { terms: r.terms }),
  ...(r.carryOn === undefined ? {} : { carry_on: r.carryOn }),
  ...(r.shares === undefined ? {} : { shares: r.shares }),
  ...(r.yearGrade === undefined ? {} : { year_grade: r.yearGrade }),
  ...(r.lateWork === undefined ? {} : { late_work: r.lateWork }),
});
/** The rules in words, for a teacher; only what isn't plain from the grades themselves. */
export function rulesText(r: SemesterRules): string[] {
  if (r.terms === "year") return ["One grade for the whole year."];
  const each = r.terms === "quarters" ? "quarter" : "semester";
  return [
    r.terms === "quarters" ? "Grades for each semester and each quarter." : "One grade for each semester.",
    r.carryOn ? `Grades carry on all year: a new ${each}’s grade includes the work before it.` : `Grades start over each ${each}.`,
    ...(r.terms === "quarters" && !r.carryOn && r.shares ? [`A semester’s grade is ${sharesText(r.shares)}.`] : []),
    ...(r.yearGrade && !r.carryOn ? ["The year’s grade is the average of the semesters."] : []),
    r.lateWork ? "Late work can still be handed in after a semester closes. It doesn’t change the closed grade." : "Nothing more can be handed in for a semester once it’s closed.",
  ];
}
export const sharesText = ([a, b, exam]: [number, number, number]) =>
  exam === 0 && a === b ? "the average of its quarters" : `${a}% its first quarter, ${b}% its second${exam > 0 ? ` and ${exam}% the exam` : ""}`;

export const termName = (t: Place) => (t === 20 ? "Year" : t > 20 ? `Semester ${t - 20} exam` : t > 10 ? `Quarter ${t - 10}` : `Semester ${t}`);
export const toPlace = (v: unknown): Place | null => ([1, 2, 11, 12, 13, 14, 20, 21, 22].includes(Number(v)) ? (Number(v) as Place) : null);
export const toTerm = (v: unknown): Term | null => {
  const t = toPlace(v);
  return t === null || t > 20 ? null : (t as Term);
};
/** The semester something is in. */
export const semesterOf = (t: Place): 1 | 2 => ([1, 11, 12, 21].includes(t) ? 1 : 2);

/** What the database sends; null when the class has no semesters. */
export function toTerms(raw: unknown): Terms | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const day = (k: string) => (typeof r[k] === "string" ? (r[k] as string).slice(0, 10) : null);
  const [startsOn, s1EndsOn, s2StartsOn, endsOn, today] = ["starts_on", "s1_ends_on", "s2_starts_on", "ends_on", "today"].map(day);
  if (!startsOn || !s1EndsOn || !s2StartsOn || !endsOn || !today) return null;
  const [q1, q3] = ["q1_ends_on", "q3_ends_on"].map(day);
  const only = toTerm(r.only);
  const quarters = r.quarters === true && q1 && q3 ? { q1EndsOn: q1, q3EndsOn: q3 } : null;
  const semester = only ?? toTerm(r.current) ?? 1;
  const current: Term = !quarters ? semester : semester === 1 ? (today <= quarters.q1EndsOn ? 11 : 12) : today <= quarters.q3EndsOn ? 13 : 14;
  return { startsOn, s1EndsOn, s2StartsOn, endsOn, today, current, only, quarters, rules: toRules(r.rules) };
}

/** The semester has started. */
export const hasStarted = (terms: Terms, t: Term) =>
  t === 12 ? terms.today > (terms.quarters?.q1EndsOn ?? "") : t === 14 ? terms.today > (terms.quarters?.q3EndsOn ?? "") : t === 2 || t === 13 ? terms.today >= terms.s2StartsOn : true;

/** The grades a class has, in order: its quarters, semesters and year. */
export function termsOf(terms: Terms | null): Term[] {
  if (!terms) return [];
  const own = CLOSABLE.filter((t) => (t < 10 || terms.quarters) && (!terms.only || semesterOf(t) === terms.only));
  return terms.rules.yearGrade && !terms.rules.carryOn && !terms.only ? [...own, 20] : own;
}

/** Whether an item in this semester (and quarter or exam) counts in a grade. With grades that carry on, so does what came before. */
export function countsIn(terms: Terms | null, view: Term | null, term: Place | null, part: Place | null): boolean {
  if (view === null || view === 20 || !terms || term === null) return true;
  const on = terms.rules.carryOn;
  if (view < 10) return on ? term <= view : term === view;
  if (part === null || part > 20) return false;
  return on ? part <= view : part === view;
}

/** What a grade is put together from, when it isn't its work all at once: a share each. */
export function partsOf(terms: Terms | null, view: Term | null): { term: Place; share: number }[] | null {
  if (!terms || view === null || terms.rules.carryOn) return null;
  if (view === 20) return [{ term: 1, share: 50 }, { term: 2, share: 50 }];
  const s = terms.rules.shares;
  if (view > 10 || !terms.quarters || !s) return null;
  const at: Place[] = view === 1 ? [11, 12, 21] : [13, 14, 22];
  return at.map((term, i) => ({ term, share: s[i] })).filter((p) => p.share > 0);
}

/** The grade a page shows: the one asked for, else the current one. Null: one grade for the class. */
export const shownTerm = (terms: Terms | null, asked: Term | null | undefined): Term | null => {
  const has = termsOf(terms);
  return has.length < 2 ? null : asked && has.includes(asked) ? asked : terms!.current;
};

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

/** What's wrong with typed quarter dates, if anything. */
export function quartersProblem(d: TermDates, q1: string, q3: string): string | null {
  if (![q1, q3].every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))) return "Fill in both dates.";
  if (q1 < d.startsOn || q1 >= d.s1EndsOn) return "Quarter 1 has to end inside Semester 1.";
  if (q3 < d.s2StartsOn || q3 >= d.endsOn) return "Quarter 3 has to end inside Semester 2.";
  return null;
}
/** Where the quarters end: the calendar's words, else halfway through each semester's school days (or days). */
export function guessQuarters(d: TermDates, events: TermEvent[], days: string[]): { q1EndsOn: string; q3EndsOn: string; found: boolean } {
  const half = (from: string, to: string) => {
    const inIt = days.filter((x) => x >= from && x <= to);
    if (inIt.length > 1) return inIt[Math.ceil(inIt.length / 2) - 1];
    return addDays(from, Math.floor((Date.parse(to) - Date.parse(from)) / 86_400_000 / 2));
  };
  const named = (re: RegExp) => events.find((e) => re.test(e.title) && ENDS.test(e.title) && !STARTS.test(e.title))?.to;
  const q1 = named(/\b(?:quarter|qtr|q)\.?\s*(?:1|one)\b|\b(?:1st|first)\s+(?:quarter|qtr)\b/i);
  const q3 = named(/\b(?:quarter|qtr|q)\.?\s*(?:3|three)\b|\b(?:3rd|third)\s+(?:quarter|qtr)\b/i);
  if (q1 && q3 && !quartersProblem(d, q1, q3)) return { q1EndsOn: q1, q3EndsOn: q3, found: true };
  return { q1EndsOn: half(d.startsOn, d.s1EndsOn), q3EndsOn: half(d.s2StartsOn, d.endsOn), found: false };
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
