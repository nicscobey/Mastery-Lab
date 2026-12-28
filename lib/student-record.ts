import { firstNameOf } from "@/lib/class-overview";

// A student's attendance and conduct, as the school records them
// (docs/attendance-conduct-design.md). The database sends only what the person
// looking may see; a tutor's has no conduct, reasons or places in it at all.
// Pure functions, so they're tested without a page. Days are plain days at
// school ("2027-11-16"), the same wherever someone looks from.

export type AbsenceKind = "absent" | "tardy" | "left";
export type Place = "bathroom" | "locker" | "nurse" | "other";
export type RecordClass = { classId: string; courseId: string; course: string; period: string; teacher: string | null };
export type AttendanceEntry = { id: string; classId: string; on: string; kind: AbsenceKind; excused: boolean | null; /** Not for a tutor. */ reason?: string; place?: Place | null };
export type ConductReport = { id: string; /** Null: outside class. */ classId: string | null; on: string; title: string; description: string; consequence: string };
export type StudentRecord = {
  reader: "student" | "guardian" | "tutor";
  source: "blackbaud" | "made_up";
  today: string;
  weekFrom: string;
  /** "year": the classes have no semester dates. */
  span: "semester" | "year";
  /** The last day that's in. Never today. */
  through: string;
  updatedAt: string;
  /** The last try to read the school's records didn't work. */
  failed: boolean;
  classes: RecordClass[];
  attendance: AttendanceEntry[];
  /** Null: not for this person. */
  conduct: ConductReport[] | null;
};

export type RawStudentRecord = {
  reader: StudentRecord["reader"];
  source: StudentRecord["source"];
  today: string;
  week_from: string;
  span: StudentRecord["span"];
  through: string;
  updated_at: string;
  failed: boolean;
  classes: { class_id: string; course_id: string; course: string; period: string; teacher: string | null }[];
  attendance: { id: string; class_id: string; on: string; kind: AbsenceKind; excused: boolean | null; reason?: string; place?: Place | null }[];
  conduct?: { id: string; class_id: string | null; on: string; title: string; description: string; consequence: string }[];
};

export const toStudentRecord = (r: RawStudentRecord): StudentRecord => ({
  reader: r.reader,
  source: r.source,
  today: r.today,
  weekFrom: r.week_from,
  span: r.span,
  through: r.through,
  updatedAt: r.updated_at,
  failed: r.failed,
  classes: r.classes.map((c) => ({ classId: c.class_id, courseId: c.course_id, course: c.course, period: c.period, teacher: c.teacher })),
  attendance: r.attendance.map((a) => ({ id: a.id, classId: a.class_id, on: a.on, kind: a.kind, excused: a.excused, ...(a.reason !== undefined && { reason: a.reason }), ...(a.place !== undefined && { place: a.place }) })),
  conduct: r.conduct?.map((c) => ({ id: c.id, classId: c.class_id, on: c.on, title: c.title, description: c.description, consequence: c.consequence })) ?? null,
});

// Days ----------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const plus = (day: string, days: number) => new Date(at(day).getTime() + days * DAY).toISOString().slice(0, 10);
/** "Nov 16". */
export const shortDay = (day: string) => at(day).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Fri, Nov 13", or "yesterday". */
export const dayText = (day: string, today: string) => (plus(day, 1) === today ? "yesterday" : at(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }));
/** "Monday, Nov 16": the last school day that's in, so on a Monday it's Friday. */
export function throughText(through: string): string {
  const weekday = at(through).getUTCDay();
  const day = plus(through, weekday === 0 ? -2 : weekday === 6 ? -1 : 0);
  return `${at(day).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}, ${shortDay(day)}`;
}

export type Span = "week" | "all";
export const spanName = (r: Pick<StudentRecord, "span">) => (r.span === "year" ? "This school year" : "This semester");
export const inSpan = <T extends { on: string }>(items: T[], r: Pick<StudentRecord, "weekFrom">, span: Span): T[] => (span === "week" ? items.filter((x) => x.on >= r.weekFrom) : items);

// Totals --------------------------------------------------------------------

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const latest = (list: { on: string }[]) => list.reduce<string | null>((a, x) => (a === null || x.on > a ? x.on : a), null);
const lastOn = (list: { on: string }[]) => {
  const day = latest(list);
  return day ? `Last on ${shortDay(day)}` : "";
};

const PLACES: [Place, string][] = [["bathroom", "bathroom"], ["locker", "locker"], ["nurse", "nurse"], ["other", "other"]];

export type Total = { n: number; unit: string; say: string; bad?: string };

/** The three numbers at the top: absent, tardy, left class. */
export function attendanceTotals(entries: AttendanceEntry[]): Record<AbsenceKind, Total> {
  const of = (kind: AbsenceKind) => entries.filter((e) => e.kind === kind);
  const [absent, tardy, left] = [of("absent"), of("tardy"), of("left")];
  const unexcused = absent.filter((e) => e.excused === false).length;
  // A tutor's have no place, so then it's the last day.
  const places = left.every((e) => e.place) ? PLACES.flatMap(([p, word]) => {
    const n = left.filter((e) => e.place === p).length;
    return n > 0 ? [`${n} ${word}`] : [];
  }).join(", ") : lastOn(left);
  const times = (n: number) => (n === 1 ? "time" : "times");
  return {
    absent: { n: absent.length, unit: absent.length === 1 ? "class" : "classes", say: absent.length > 0 ? `on ${count(new Set(absent.map((e) => e.on)).size, "day", "days")}` : "", ...(unexcused > 0 && { bad: `${unexcused} unexcused` }) },
    tardy: { n: tardy.length, unit: times(tardy.length), say: lastOn(tardy) },
    left: { n: left.length, unit: times(left.length), say: places },
  };
}

/** Every class, also those with none. */
export const classCounts = (classes: RecordClass[], entries: AttendanceEntry[]) =>
  classes.map((c) => {
    const n = (kind: AbsenceKind) => entries.filter((e) => e.classId === c.classId && e.kind === kind).length;
    return { ...c, name: className(classes, c), absent: n("absent"), tardy: n("tardy"), left: n("left") };
  });

/** A class's name; with its period when the student is in two of the same course. */
export const className = (classes: RecordClass[], c: RecordClass) => (classes.some((x) => x !== c && x.course === c.course) && c.period ? `${c.course}, ${c.period}` : c.course);

/** In place of a class's id, for what happened outside class. */
export const OUTSIDE = "outside";

/** Only the classes with a report, then what happened outside class. */
export function conductCounts(classes: RecordClass[], reports: ConductReport[]): { id: string; name: string; n: number }[] {
  const n = (id: string | null) => reports.filter((r) => r.classId === id).length;
  return [...classes.map((c) => ({ id: c.classId, name: className(classes, c), n: n(c.classId) })), { id: OUTSIDE, name: "Outside class", n: n(null) }].filter((c) => c.n > 0);
}

export const conductTotal = (reports: ConductReport[]): Total => ({ n: reports.length, unit: reports.length === 1 ? "report" : "reports", say: lastOn(reports) });

// Every date ----------------------------------------------------------------

export type KindFilter = "all" | AbsenceKind;
export type DateEntry = { key: string; on: string; kind: AbsenceKind; title: string; where: string; /** "Excused: ill". */ say: string; bad: boolean; classIds: string[] };

const lower = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);
const excusedText = (e: AttendanceEntry) => (e.excused === null ? "" : `${e.excused ? "Excused" : "Unexcused"}${e.reason ? `: ${lower(e.reason)}` : ""}`);
const whereText = (c: RecordClass) => [c.course, c.teacher, c.period].filter(Boolean).join(" · ");

/** "Absent all day", "Absent from 3 classes", "Absent from World History". */
function absentTitle(ids: string[], classes: RecordClass[]): string {
  if (ids.length === 1) return `Absent from ${classes.find((c) => c.classId === ids[0])?.course ?? "class"}`;
  return ids.length === classes.length ? "Absent all day" : `Absent from ${ids.length} classes`;
}

/**
 * Newest first. Several classes missed on one day for the same reason are one
 * entry. `classId` keeps that class's entries only, named by the class.
 */
export function dateEntries(r: Pick<StudentRecord, "classes" | "attendance">, kind: KindFilter = "all", classId: string | null = null): DateEntry[] {
  const order = new Map(r.classes.map((c, i) => [c.classId, i]));
  const wanted = r.attendance.filter((e) => order.has(e.classId) && (kind === "all" || e.kind === kind) && (classId === null || e.classId === classId));
  const out = new Map<string, { first: AttendanceEntry; classIds: string[] }>();
  for (const e of wanted) {
    const key = e.kind === "absent" ? `${e.on}|${e.excused}|${e.reason ?? ""}` : e.id;
    const have = out.get(key);
    if (have) have.classIds.push(e.classId);
    else out.set(key, { first: e, classIds: [e.classId] });
  }
  return [...out.entries()]
    .map(([key, { first, classIds }]): DateEntry => {
      const ids = classIds.sort((a, b) => order.get(a)! - order.get(b)!);
      const one = ids.length === 1;
      const named = ids.map((id) => className(r.classes, r.classes[order.get(id)!]));
      const all = ids.length === r.classes.length;
      return {
        key,
        on: first.on,
        kind: first.kind,
        title: first.kind === "tardy" ? "Tardy" : first.kind === "left" ? `Left class${first.place && first.place !== "other" ? `: ${first.place}` : ""}` : one ? "Absent" : absentTitle(ids, r.classes),
        where: one ? whereText(r.classes[order.get(ids[0])!]) : all ? `All ${ids.length} classes` : named.join(", "),
        say: excusedText(first),
        bad: first.kind === "absent" && first.excused === false,
        classIds: ids,
      };
    })
    .sort((a, b) => b.on.localeCompare(a.on) || order.get(a.classIds[0])! - order.get(b.classIds[0])! || a.key.localeCompare(b.key));
}

/** `classId`: one class, OUTSIDE, or null for all. */
export const conductReports = (r: Pick<StudentRecord, "conduct">, classId: string | null = null) => (r.conduct ?? []).filter((c) => classId === null || (classId === OUTSIDE ? c.classId === null : c.classId === classId));
export const conductWhere = (r: Pick<StudentRecord, "classes">, c: ConductReport) => {
  const cls = r.classes.find((x) => x.classId === c.classId);
  return cls ? whereText(cls) : "Outside class";
};

// Needs a look --------------------------------------------------------------

export type AbsentLook = { type: "absent"; key: string; title: string; when: string; guardian: boolean; classId: string | null };
export type ConductLook = { type: "conduct"; key: string; title: string; where: string; when: string; consequence: string; classId: string };

/** Unexcused absences and conduct reports of the last seven days. Tardies and leaving class never. */
export function recordLooks(r: StudentRecord | null): (AbsentLook | ConductLook)[] {
  if (!r) return [];
  const from = plus(r.today, -7);
  const days = new Map<string, string[]>();
  for (const e of r.attendance) if (e.kind === "absent" && e.excused === false && e.on >= from) days.set(e.on, [...(days.get(e.on) ?? []), e.classId]);
  const absent = [...days].map(([on, ids]): AbsentLook => {
    const one = ids.length === 1 ? r.classes.find((c) => c.classId === ids[0]) : undefined;
    // The count is in the key: another class marked later brings it back.
    return { type: "absent", key: `absent:${on}:${ids.length}`, title: absentTitle(ids, r.classes), when: [dayText(on, r.today), one?.period].filter(Boolean).join(", "), guardian: r.reader !== "tutor", classId: one?.classId ?? null };
  });
  const conduct = (r.conduct ?? [])
    .filter((c) => c.on >= from)
    .map((c): ConductLook => ({ type: "conduct", key: `conduct:${c.id}`, title: `Conduct report: ${lower(c.title)}`, where: r.classes.find((x) => x.classId === c.classId)?.course ?? "Outside class", when: dayText(c.on, r.today), consequence: c.consequence, classId: c.classId ?? OUTSIDE }));
  return [...absent, ...conduct];
}

// What they missed ----------------------------------------------------------

export type MissedDay = { on: string; classId: string; week: string | null; dates: string[]; work: { id: string; title: string; dueAt: string | null }[]; unit: string | null };

/** What the class did, before what was assigned: "Notes: the Roman Republic. Review day." */
export function didText(d: MissedDay): string {
  const did = [d.week, ...d.dates].filter((x): x is string => Boolean(x));
  if (did.length > 0) return did.map((t) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(" ");
  if (d.work.length > 0) return "";
  return d.unit ? `No date or work was added for that day. The class is on ${d.unit} now.` : "No date or work was added for that day.";
}

/** "What Kim missed", or "What you missed". */
export const missedTitle = (name: string | null) => `What ${name ? firstNameOf(name) : "you"} missed`;
