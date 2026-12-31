import { getLab } from "@/lib/labs/registry";
import type { WorkLike } from "@/lib/student-unit-page";
import { submitByOf, takesPaper, type SubmitBy } from "@/lib/submit-by";
import { lessonMark } from "@/lib/lessons/kind";

// The class's Overview page (docs/class-overview-design.md): the shapes its
// three readers share (a student, their parent, the teacher's own tab), and
// the small rules about them. Pure, so it's tested without a page.

export type Contact = {
  name: string;
  /** Null: the teacher took it off the page. */
  email: string | null;
  room: string;
  officeHours: string;
  bookingUrl: string | null;
  /** Short level rich text; "" if none. */
  noteHtml: string;
};

/** Another teacher of the class, as students and observers see them. */
export type OtherTeacher = Contact & { helper: boolean; /** The student's periods they have; null: all of them. */ periods: string[] | null };

export type OverviewUnit = { id: string; title: string; overviewHtml: string; startsOn: string | null; endsOn: string | null };

/** A key date: a quiz or test (when it opens), a lab (when it's due), or a day the teacher added. */
export type KeyDate = {
  kind: "quiz" | "test" | "lab" | "added";
  lesson?: true;
  id: string;
  title: string;
  /** A moment (work), or a plain day (added). One of the two. */
  at: string | null;
  on: string | null;
  endsAt: string | null;
  minutes: number | null;
  note: string;
  excused: boolean;
  /** How it's submitted; null for a day the teacher added. */
  submitBy: SubmitBy | null;
};

export type Objective = { id: string; title: string; status: "proficient" | "developing" | "not_started" };
export type StudyItem = { kind: "practice" | "resource" | "link" | "file" | "notes"; id: string; title: string; url: string | null };
export type PinnedItem = { id: string; title: string };

export type ClassOverview = {
  name: string;
  period: string;
  /** The main teacher. */
  contact: Contact;
  others: OtherTeacher[];
  hasSyllabus: boolean;
  pinned: PinnedItem[];
  /** The current unit; null when none is marked, or it's hidden. */
  unit: OverviewUnit | null;
  dates: KeyDate[];
  objectives: Objective[];
  study: StudyItem[];
};

/** One piece of a student's work, for their parent: how it stands, never a score. */
export type FamilyWork = WorkLike & { test: "quiz" | "test" | null; excused: boolean; upcoming: boolean; submitBy: SubmitBy; awaiting?: boolean };
export type FamilyClassOverview = ClassOverview & { student: string; work: FamilyWork[] };

/** The teacher's tab: a key date with its day in each period. */
export type SetupDate = {
  kind: KeyDate["kind"];
  id: string;
  title: string;
  minutes: number | null;
  note: string;
  days: { classId: string; at: string | null; on: string | null }[];
  submitBy: SubmitBy | null;
};
export type OverviewSetup = {
  /** The signed-in teacher's own. */
  contact: Contact;
  /** The main teacher's; null when that's them. */
  main: Contact | null;
  others: OtherTeacher[];
  accountEmail: string;
  /** True: the same details in every class. False: this class has its own. Null: nothing typed yet. */
  everywhere: boolean | null;
  /** Other classes with details of their own. */
  ownDetails: string[];
  hasSyllabus: boolean;
  pinned: PinnedItem[];
  unit: (OverviewUnit & { shown: boolean }) | null;
  dates: SetupDate[];
  objectives: { id: string; title: string }[];
  study: StudyItem[];
  /** "Day A", for a period that only meets on that kind of school day. */
  dayOf: Record<string, string>;
};

type Raw = Record<string, unknown>;
const list = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const maybe = (v: unknown) => (typeof v === "string" ? v : null);
const titleOf = (r: Raw) => (r.kind === "lab" ? (getLab(text(r.lab_id))?.name ?? "Lab") : text(r.title));

const toContact = (r: Raw): Contact => ({
  name: text(r.name),
  email: maybe(r.email),
  room: text(r.room),
  officeHours: text(r.office_hours),
  bookingUrl: maybe(r.booking_url),
  noteHtml: text(r.note_html),
});
const toUnit = (r: Raw): OverviewUnit => ({
  id: text(r.id),
  title: text(r.title),
  overviewHtml: text(r.overview_html),
  startsOn: maybe(r.starts_on),
  endsOn: maybe(r.ends_on),
});
const toStudy = (v: unknown): StudyItem[] => list(v).map((r) => ({ kind: r.kind as StudyItem["kind"], id: text(r.id), title: text(r.title), url: maybe(r.url) }));
const toPinned = (v: unknown): PinnedItem[] => list(v).map((r) => ({ id: text(r.id), title: text(r.title) }));

/** my_class_overview's answer, as the page uses it. */
const toOthers = (v: unknown): OtherTeacher[] =>
  list(v).map((t) => ({ ...toContact(t), helper: t.role === "helper", periods: Array.isArray(t.periods) ? t.periods.map(String) : null }));

/** `ways`: what isn't simply online (getSubmitWays). */
export function toOverview(raw: unknown, ways: ReadonlyMap<string, SubmitBy> = new Map()): ClassOverview | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Raw;
  return {
    name: text(r.name),
    period: text(r.period),
    contact: toContact((r.contact ?? {}) as Raw),
    others: toOthers(r.teachers),
    hasSyllabus: r.syllabus === true,
    pinned: toPinned(r.pinned),
    unit: r.unit ? toUnit(r.unit as Raw) : null,
    dates: list(r.dates).map((d) => ({
      kind: d.kind as KeyDate["kind"],
      ...lessonMark(text(d.lab_id)),
      id: text(d.id),
      title: titleOf(d),
      at: maybe(d.at),
      on: maybe(d.on),
      endsAt: maybe(d.ends_at),
      minutes: typeof d.minutes === "number" ? d.minutes : null,
      note: text(d.note),
      excused: d.excused === true,
      submitBy: submitByOf(text(d.kind), ways.get(text(d.id))),
    })),
    objectives: list(r.objectives).map((o) => ({ id: text(o.id), title: text(o.title), status: (o.status ?? "not_started") as Objective["status"] })),
    study: toStudy(r.study),
  };
}

/** family_class_overview's answer: the same, with the student's name and work. */
export function toFamilyOverview(raw: unknown, ways: ReadonlyMap<string, SubmitBy> = new Map(), now = Date.now()): FamilyClassOverview | null {
  const base = toOverview(raw, ways);
  if (!base) return null;
  const r = raw as Raw;
  return {
    ...base,
    student: text(r.student),
    work: list(r.work).map((w) => ({
      id: text(w.id),
      kind: w.kind === "quiz" || w.kind === "test" ? "test" : (w.kind as FamilyWork["kind"]),
      test: w.kind === "quiz" || w.kind === "test" ? w.kind : null,
      ...lessonMark(text(w.lab_id)),
      title: titleOf(w),
      dueAt: maybe(w.due_at),
      state: w.state as FamilyWork["state"],
      answered: w.started === true,
      unitId: maybe(w.unit_id),
      position: 0,
      excused: w.excused === true,
      upcoming: w.upcoming === true,
      submitBy: submitByOf(text(w.kind), ways.get(text(w.id))) ?? "online",
      // Past due on paper, and the teacher hasn't said whether it came in.
      awaiting: w.state === "open" && takesPaper(ways.get(text(w.id))) && typeof w.due_at === "string" && Date.parse(w.due_at) < now,
    })),
  };
}

/** class_overview_setup's answer, its dates soonest first. */
export function toSetup(raw: unknown, ways: ReadonlyMap<string, SubmitBy> = new Map()): OverviewSetup {
  const r = (raw ?? {}) as Raw;
  const first = (d: SetupDate) => d.days.map((x) => x.at ?? `${x.on}T08:00:00Z`).sort()[0] ?? "9";
  return {
    contact: toContact((r.contact ?? {}) as Raw),
    main: r.main === false ? toContact((r.main_contact ?? {}) as Raw) : null,
    others: toOthers(r.others),
    accountEmail: text(r.account_email),
    everywhere: typeof r.everywhere === "boolean" ? r.everywhere : null,
    ownDetails: Array.isArray(r.own_details) ? r.own_details.map(String) : [],
    hasSyllabus: r.syllabus === true,
    pinned: toPinned(r.pinned),
    unit: r.unit ? { ...toUnit(r.unit as Raw), shown: (r.unit as Raw).shown === true } : null,
    dates: list(r.dates)
      .map((d) => ({
        kind: d.kind as KeyDate["kind"],
        ...lessonMark(text(d.lab_id)),
        id: text(d.id),
        title: titleOf(d),
        minutes: typeof d.minutes === "number" ? d.minutes : null,
        note: text(d.note),
        days: list(d.days).map((x) => ({ classId: text(x.class_id), at: maybe(x.at), on: maybe(x.on) })),
        submitBy: submitByOf(text(d.kind), ways.get(text(d.activity_id) || text(d.id))),
      }))
      .sort((a, b) => first(a).localeCompare(first(b)) || a.title.localeCompare(b.title)),
    objectives: list(r.objectives).map((o) => ({ id: text(o.id), title: text(o.title) })),
    study: toStudy(r.study),
    dayOf: (r.day_of ?? {}) as Record<string, string>,
  };
}

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const day = (d: string) => MONTH_DAY.format(new Date(`${d}T00:00:00Z`));

/** "Nov 9 to Dec 4", from the unit's week headings; "" when they have no dates. */
export function unitDays(u: Pick<OverviewUnit, "startsOn" | "endsOn">): string {
  if (!u.startsOn || !u.endsOn) return "";
  return u.startsOn === u.endsOn ? day(u.startsOn) : `${day(u.startsOn)} to ${day(u.endsOn)}`;
}

/** "Period 3", "Periods 2 and 5", in period order; other names are listed as they are. */
export function periodNames(labels: string[]): string {
  const sorted = [...labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const short = sorted.map((l) => /^\s*period\s+(\S+)\s*$/i.exec(l)?.[1]);
  const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
  return sorted.length > 1 && short.every((x) => x) ? `Periods ${list(short as string[])}` : list(sorted.map((l) => l.trim()));
}

/** "Open Unit 4" when the unit is called "Unit 4: Moles"; otherwise "Open this unit". */
export function openUnitLabel(title: string): string {
  const short = /^\s*(unit|module|chapter|topic)\s+[\w.]{1,5}(?=\s*(:|-|–|—|$))/i.exec(title)?.[0].trim();
  return short ? `Open ${short}` : "Open this unit";
}

/** How a parent's page names the student in "Kim's teacher". */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "Kim's". */
export const whose = (name: string) => `${firstNameOf(name)}’s`;

/**
 * What's behind first (the most recent first), then what's due next, then
 * work with no due date. `behind` and `next` limit each part.
 */
export function behindThenNext<T extends WorkLike>(work: T[], { behind = Infinity, next = 3 }: { behind?: number; next?: number } = {}): T[] {
  const due = (a: T) => (a.dueAt ? Date.parse(a.dueAt) : Infinity);
  const past = work.filter((a) => a.state === "past_due").sort((a, b) => due(b) - due(a) || a.title.localeCompare(b.title));
  const open = work
    .filter((a) => a.state === "open")
    .sort((a, b) => (due(a) === due(b) ? a.position - b.position || a.title.localeCompare(b.title) : due(a) - due(b)));
  return [...past.slice(0, behind), ...open.slice(0, next)];
}

// What the teacher types ---------------------------------------------------------

export const ROOM_MAX = 80;
export const OFFICE_HOURS_MAX = 200;
export const CONTACT_NOTE_MAX = 5000;
export const DATE_TITLE_MAX = 120;
export const DATE_NOTE_MAX = 200;

export type ContactFields = { email: string; room: string; officeHours: string; bookingUrl: string; noteHtml: string; everywhere: boolean };
export type DateFields = { title: string; note: string; days: { classId: string; on: string }[] };

/** An email address, or something that can't be one. */
export const looksLikeEmail = (v: string) => v.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v);
