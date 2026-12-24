import type { Runs } from "@/lib/course-form";
import type { AdminClosing } from "@/lib/semester-close";
import { formatSchoolYear } from "@/lib/school-year";
import { CLOSABLE, dayText, termName, toTerm, toTerms, type Term, type Terms } from "@/lib/semesters";

// School years, and making classes (docs/school-years-design.md): what the
// Admin pages say, and a pasted list read into rows. Pure, safe in client
// components; tested in lib/test/school-years.test.ts.

/** How often the school gives grades. */
export type GradeTerms = "year" | "semesters" | "quarters";
export const GRADE_TERMS: [GradeTerms, string, string][] = [
  ["semesters", "Semesters", "Students get a grade for each semester."],
  ["quarters", "Quarters", "Students get a grade for each quarter, and one for each semester."],
  ["year", "Whole year", "Students get one grade for the whole year."],
];
export const toGradeTerms = (v: unknown): GradeTerms => (v === "year" || v === "quarters" ? v : "semesters");

/** The years around this one: "2027-28" is 1 after "2026-27". */
export function yearAfter(year: string, n = 1): string {
  const start = Number(year.slice(0, 4)) + n;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

// The School years page ------------------------------------------------------------

/** A semester nobody has closed yet, for one class. */
export type TermLeft = { courseId: string; name: string; teacher: string; term: Term; ended: boolean; ready: boolean };
export type YearDates = Terms & { q1EndsOn: string | null; q3EndsOn: string | null; today: string };
export type SchoolYear = {
  year: string;
  classes: number;
  teachers: number;
  students: number;
  closedAt: string | null;
  closedBy: string | null;
  /** Closed, with a class or more opened again. */
  reopened: boolean;
  terms: GradeTerms;
  dates: YearDates | null;
  left: TermLeft[];
};

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : null);

export function toYearDates(raw: unknown): YearDates | null {
  const dates = toTerms(raw);
  if (!dates) return null;
  const r = raw as Raw;
  return { ...dates, q1EndsOn: text(r.q1_ends_on), q3EndsOn: text(r.q3_ends_on), today: text(r.today) ?? new Date().toISOString().slice(0, 10) };
}

export function toSchoolYears(raw: unknown): { current: string; years: SchoolYear[] } {
  const r = raw as { current: string; years: Raw[] };
  return {
    current: r.current,
    years: r.years.map((y) => ({
      year: String(y.school_year),
      classes: Number(y.classes),
      teachers: Number(y.teachers),
      students: Number(y.students),
      closedAt: text(y.closed_at),
      closedBy: text(y.closed_by),
      reopened: y.reopened === true,
      terms: toGradeTerms(y.terms),
      dates: toYearDates(y.dates),
      left: ((y.left as Raw[] | null) ?? []).map((l) => ({
        courseId: String(l.course_id), name: String(l.name), teacher: String(l.teacher ?? "Teacher"), term: toTerm(l.term) ?? 1, ended: l.ended === true, ready: l.ready === true,
      })),
    })),
  };
}

/** The first and last day of a semester or quarter. */
export function termDays(d: YearDates, t: Term): { from: string; to: string } | null {
  const next = (day: string) => {
    const x = new Date(`${day}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() + 1);
    return x.toISOString().slice(0, 10);
  };
  switch (t) {
    case 1: return { from: d.startsOn, to: d.s1EndsOn };
    case 2: return { from: d.s2StartsOn, to: d.endsOn };
    case 11: return d.q1EndsOn ? { from: d.startsOn, to: d.q1EndsOn } : null;
    case 12: return d.q1EndsOn ? { from: next(d.q1EndsOn), to: d.s1EndsOn } : null;
    case 13: return d.q3EndsOn ? { from: d.s2StartsOn, to: d.q3EndsOn } : null;
    case 14: return d.q3EndsOn ? { from: next(d.q3EndsOn), to: d.endsOn } : null;
    default: return null;
  }
}

/** "Aug 19 to Dec 18", with the year only when it isn't clear. */
const short = (day: string) => dayText(day).replace(/, \d{4}$/, "");
export const daysText = ({ from, to }: { from: string; to: string }) => `${short(from)} to ${short(to)}`;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const classCount = (n: number) => plural(n, "class", "classes");
export const studentCount = (n: number) => plural(n, "student");

export type TermRow = {
  term: Term;
  name: string;
  days: string | null;
  /** In bold: something is waiting. */
  warn: string | null;
  says: string;
  /** Ended and not closed everywhere. */
  canClose: boolean;
  /** Closed for every class that has it. */
  closed: boolean;
};

/** One line for each semester (or quarter) of a year with dates. */
export function termRows(y: SchoolYear, closing: AdminClosing): TermRow[] {
  const has = new Set<Term>([...closing.classes.map((c) => c.term), ...y.left.map((l) => l.term), ...(!y.dates ? [] : y.terms === "quarters" ? ([11, 12, 1, 13, 14, 2] as Term[]) : y.terms === "semesters" ? ([1, 2] as Term[]) : [])]);
  const { dates } = y;
  return CLOSABLE.filter((t) => has.has(t)).map((t) => {
    // Without the school's dates, only classes with their own have semesters.
    const days = dates && termDays(dates, t);
    const ended = closing.classes.filter((c) => c.term === t);
    const open = ended.filter((c) => !c.closedAt);
    const ready = open.filter((c) => c.readyAt).length;
    const row = { term: t, name: termName(t), days: days ? daysText(days) : null, warn: null as string | null, canClose: open.length > 0, closed: ended.length > 0 && open.length === 0 && !y.left.some((l) => l.term === t) };
    if (row.closed) return { ...row, says: "Closed. Its grades are saved." };
    if (open.length > 0) {
      const done = ended.length - open.length;
      return { ...row, warn: "Ended, not closed.", says: `${ready} of ${classCount(open.length)} ${open.length === 1 ? "is" : "are"} ready.${done > 0 ? ` ${done} already closed.` : ""}` };
    }
    if (!dates || !days) return { ...row, says: "Only classes with their own dates have it." };
    return { ...row, says: dates.today < days.from ? `Starts ${dayText(days.from)}` : dates.today > days.to ? "Ended. No class has it." : "Going on now" };
  });
}

/** What the "Whole year" line says, and whether it can close now. */
export function wholeYear(y: SchoolYear, current: string): { says: string; canClose: boolean } {
  if (y.classes === 0) return { says: "It has no classes.", canClose: false };
  if (y.year > current) return { says: "It hasn’t started.", canClose: false };
  if (y.left.length === 0) {
    if (y.dates && y.dates.today <= y.dates.endsOn) return { says: `Its last day is ${dayText(y.dates.endsOn)}. You can close it after that.`, canClose: false };
    if (y.dates) return { says: "Every semester is closed, so you can close the year.", canClose: true };
    return { says: y.year < current ? "It’s over, so you can close it." : "You can close it when the school year is over.", canClose: true };
  }
  return { says: y.left.some((l) => l.term > 2) ? "You can close it once every quarter and semester is closed." : "You can close it once both semesters are closed.", canClose: false };
}

/** Where the bars and today's line go, in percent of the year. */
export function timeline(d: YearDates): { bars: { term: 1 | 2; left: number; width: number; over: boolean }[]; today: number | null } {
  const t = (day: string) => Date.parse(`${day}T12:00:00Z`);
  const [a, z] = [t(d.startsOn), t(d.endsOn)];
  const at = (day: string) => ((t(day) - a) / Math.max(1, z - a)) * 100;
  const bar = (term: 1 | 2, from: string, to: string) => ({ term, left: at(from), width: Math.max(2, at(to) - at(from)), over: d.today > to });
  return { bars: [bar(1, d.startsOn, d.s1EndsOn), bar(2, d.s2StartsOn, d.endsOn)], today: d.today >= d.startsOn && d.today <= d.endsOn ? at(d.today) : null };
}

// When a class meets ---------------------------------------------------------------

export type Quarter = 11 | 12 | 13 | 14;
export const QUARTERS: Quarter[] = [11, 12, 13, 14];
export type Meets = { runs: Runs; quarters: Quarter[] | null };

export const toQuarters = (v: unknown): Quarter[] | null => {
  const q = Array.isArray(v) ? QUARTERS.filter((x) => v.map(Number).includes(x)) : [];
  return q.length ? q : null;
};

/** "All year", "Semester 1", "Quarters 2 and 3". */
export function meetsText({ runs, quarters }: Meets): string {
  if (quarters) return quarters.length === 1 ? termName(quarters[0]) : `Quarters ${quarters.map((q) => q - 10).join(" and ").replace(/ and (?=.* and )/g, ", ")}`;
  return runs === "s1" ? "Semester 1" : runs === "s2" ? "Semester 2" : "All year";
}

/** A choice in a menu, as its value: "year", "s1", "s2", or "q:11,12". */
export const meetsValue = (m: Meets) => (m.quarters ? `q:${m.quarters.join(",")}` : m.runs);
export function fromMeetsValue(v: string): Meets {
  if (v.startsWith("q:")) return { runs: "year", quarters: toQuarters(v.slice(2).split(",")) };
  return { runs: v === "s1" || v === "s2" ? v : "year", quarters: null };
}
/** The menu: `quarters` when the school has them; a class's own choice is always in it. */
export function meetsChoices(quarters: boolean, own?: Meets): [string, string][] {
  const list: [string, string][] = [["year", "All year"], ["s1", "Semester 1 only"], ["s2", "Semester 2 only"]];
  if (quarters) for (const q of QUARTERS) list.push([`q:${q}`, `${termName(q)} only`]);
  const mine = own ? meetsValue(own) : "year";
  if (!list.some(([v]) => v === mine)) list.push([mine, `${meetsText(own!)} only`]);
  return list;
}
/** "sem 2", "Semester 2 only", "fall", "Q3": null for something else. */
export function readMeets(typed: string): Meets | null {
  const s = typed.trim().toLowerCase().replace(/\bonly\b/, "").trim();
  if (!s || /^(all|full|whole)?\s*-?\s*year( long)?$|^(yr|fy|y|both|1 ?& ?2|s1 ?[,&+/] ?s2|all)$/.test(s)) return { runs: "year", quarters: null };
  if (/^(semester|sem|s)\.?\s*(1|one|i)$|^(1st|first|fall)( semester| sem)?$/.test(s)) return { runs: "s1", quarters: null };
  if (/^(semester|sem|s)\.?\s*(2|two|ii)$|^(2nd|second|spring)( semester| sem)?$/.test(s)) return { runs: "s2", quarters: null };
  const q = /^(?:quarters?|qtr|q)\.?\s*([1-4](?:\s*(?:,|and|&)\s*[1-4])*)$/.exec(s);
  return q ? { runs: "year", quarters: toQuarters(q[1].match(/[1-4]/g)!.map((n) => 10 + Number(n))) } : null;
}

/** How many of a class's things are due outside the time it would meet. */
export type DueIn = { item: string; term: number; part: number | null };
export function outside(due: DueIn[], m: Meets): number {
  const met = (d: DueIn) => (m.quarters && d.part ? m.quarters.includes(d.part as Quarter) : m.runs === "year" || m.runs === `s${d.term}`);
  return new Set(due.filter((d) => !met(d)).map((d) => d.item)).size;
}

// Periods ----------------------------------------------------------------------------

/** "2, 3" is Period 2 and Period 3; a name such as "Block A" stays. */
export function readPeriods(typed: string): string[] {
  const list = typed.split(/[,;&\n]|\band\b/i).map((p) => p.trim()).filter(Boolean).map((p) => (/^\d{1,2}[a-z]?$|^[a-z]$/i.test(p) ? `Period ${p.toUpperCase()}` : p));
  return list.filter((p, i) => list.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i);
}
/** The short way to write them: "2, 3". */
export const periodsText = (labels: string[]) => labels.map((l) => l.replace(/^period\s+(?=\d{1,2}[a-z]?$|[a-z]$)/i, "")).join(", ");
/** "Period 2", "Periods 2 and 3", "Block A and Period 2". */
export function periodsSaid(labels: string[]): string {
  const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
  const short = labels.map((l) => /^period\s+(\d{1,2}[a-z]?|[a-z])$/i.exec(l)?.[1] ?? null);
  return short.length > 1 && short.every((x) => x !== null) ? `Periods ${and(short as string[])}` : and(labels);
}

// New classes ------------------------------------------------------------------------

export type Teacher = { id: string; name: string; email?: string | null };
/** A line of the New classes table, as typed. */
export type ClassRow = { name: string; teacherId: string; periods: string; meets: string; subject?: string };
export const EMPTY_ROW: ClassRow = { name: "", teacherId: "", periods: "", meets: "year" };
export const isBlank = (r: ClassRow) => !r.name.trim() && !r.periods.trim() && !r.teacherId;

/** What's wrong with each line, by its place; blank lines are skipped. */
export function rowProblems(rows: ClassRow[]): Map<number, string> {
  const out = new Map<number, string>();
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (isBlank(r)) return;
    const periods = readPeriods(r.periods);
    if (!r.name.trim()) return out.set(i, "Give the class a name.");
    if (r.name.trim().length > 120) return out.set(i, "Keep the name to 120 characters or fewer.");
    if (periods.length === 0) return out.set(i, "Type its period, such as 3. For more than one: 2, 3.");
    if (periods.length > 20) return out.set(i, "A class can have up to 20 periods.");
    if (periods.some((p) => p.length > 60)) return out.set(i, "Keep each period name to 60 characters or fewer.");
    if (r.teacherId) {
      const twice = periods.find((p) => seen.has(`${r.teacherId}|${r.name.trim().toLowerCase()}|${p.toLowerCase()}`));
      if (twice) return out.set(i, `This class already has ${twice} on another line.`);
      for (const p of periods) seen.add(`${r.teacherId}|${r.name.trim().toLowerCase()}|${p.toLowerCase()}`);
    }
  });
  return out;
}

/** One line's cells: tabs from a spreadsheet, or commas with quotes from a .csv. */
function cells(line: string, tabs: boolean): string[] {
  if (tabs) return line.split("\t").map((c) => c.trim().replace(/^"(.*)"$/, "$1").replaceAll('""', '"'));
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      out.push(cell.trim());
      cell = "";
    } else cell += ch;
  }
  return [...out, cell.trim()];
}

const key = (s: string) => s.toLowerCase().replace(/[.,]/g, " ").replace(/\b(mr|mrs|ms|miss|mx|dr|prof)\b/g, " ").replace(/\s+/g, " ").trim();
/** The one teacher this could be: by email, whole name, "Last, First", or a last name only one has. */
export function findTeacher(typed: string, teachers: Teacher[]): Teacher | null {
  const t = typed.trim().toLowerCase();
  if (!t) return null;
  const only = (list: Teacher[]) => (list.length === 1 ? list[0] : null);
  const name = key(typed);
  const flipped = typed.includes(",") ? key(typed.split(",").reverse().join(" ")) : name;
  return (
    only(teachers.filter((x) => x.email?.toLowerCase() === t)) ??
    only(teachers.filter((x) => [name, flipped].includes(key(x.name)))) ??
    only(teachers.filter((x) => key(x.name).split(" ").at(-1) === flipped.split(" ").at(-1)))
  );
}

export type Pasted = { rows: ClassRow[]; /** Teachers it couldn't match, once each. */ unknown: string[]; /** "Meets" it couldn't read. */ unread: string[] };
/** Class name, teacher, periods, meets: a header line puts them in any order. */
export function readPasted(typed: string, teachers: Teacher[]): Pasted {
  const lines = typed.split(/\r?\n/).filter((l) => l.trim());
  const tabs = lines.some((l) => l.includes("\t"));
  const table = lines.map((l) => cells(l, tabs));
  const at = { name: 0, teacher: 1, periods: 2, meets: 3 };
  const head = (table[0] ?? []).map((c) => c.toLowerCase());
  const find = (re: RegExp) => head.findIndex((c) => re.test(c));
  const [name, teacher, periods, meets] = [find(/^(class|course)( ?name| title)?$|^name$/), find(/^(teacher|instructor|staff)/), find(/^(period|block|section)/), find(/^(meets?|term|runs|semester|when)/)];
  if (name >= 0 && (teacher >= 0 || periods >= 0)) {
    table.shift();
    Object.assign(at, { name, teacher, periods, meets });
  }
  const unknown = new Set<string>();
  const unread = new Set<string>();
  const rows = table.map((c) => {
    const cell = (i: number) => (i >= 0 ? (c[i] ?? "") : "");
    const who = cell(at.teacher);
    const found = findTeacher(who, teachers);
    if (who && !found && !/^(no teacher( yet)?|tbd|tba|none|-+)$/i.test(who)) unknown.add(who);
    const when = readMeets(cell(at.meets));
    if (!when) unread.add(cell(at.meets));
    return { name: cell(at.name), teacherId: found?.id ?? "", periods: periodsText(readPeriods(cell(at.periods))), meets: meetsValue(when ?? { runs: "year", quarters: null }) };
  });
  return { rows: rows.filter((r) => !isBlank(r)), unknown: [...unknown], unread: [...unread] };
}

/** "2026–27 (this year)", "2025–26 (closed)". */
export const yearLabel = (y: Pick<SchoolYear, "year" | "closedAt">, current: string) =>
  `${formatSchoolYear(y.year)}${y.closedAt ? " (closed)" : y.year === current ? " (this year)" : y.year === yearAfter(current) ? " (next year)" : ""}`;

/** The same weeks a year later (52 weeks on, so weekdays stay). */
export function laterDates(d: Pick<Terms, "startsOn" | "s1EndsOn" | "s2StartsOn" | "endsOn">) {
  const later = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 364 * 86_400_000).toISOString().slice(0, 10);
  return { startsOn: later(d.startsOn), s1EndsOn: later(d.s1EndsOn), s2StartsOn: later(d.s2StartsOn), endsOn: later(d.endsOn) };
}
