import type { ClassGrade } from "@/lib/class-grade";
import { gradeText } from "@/lib/class-grade";
import { toTerm, type Term } from "@/lib/semesters";

// Closing a semester (docs/letter-grades-semesters-design.md, step 5): a saved
// grade, as the database keeps it, and what to say about it. Pure, safe in
// client components. The grade itself is worked out in lib/class-grade.ts.

/** What's kept beside the percent and letter: the categories, and what was dropped (activity ids). */
type Detail = Pick<ClassGrade, "counted" | "dropped" | "categories" | "parts">;
/** One student's grade, as mark_semester_ready and request_semester_update take it. */
export type SavedGrade = { student_id: string; percent: number | null; letter: string | null; detail: Detail; hidden: string[] };

/** `hidden`: the items in it the student can't see a score for yet. */
export const toSaved = (studentId: string, g: ClassGrade, hidden: string[]): SavedGrade => ({
  student_id: studentId,
  percent: g.overall,
  letter: g.letter,
  detail: { counted: g.counted, dropped: g.dropped, categories: g.categories, ...(g.parts ? { parts: g.parts } : {}) },
  hidden,
});

/** The other way, for the pages. */
export function fromSaved(raw: { percent: unknown; letter: unknown; detail: unknown }): ClassGrade {
  const d = (raw.detail ?? {}) as Partial<Detail>;
  return {
    overall: raw.percent === null || raw.percent === undefined ? null : Number(raw.percent),
    letter: typeof raw.letter === "string" ? raw.letter : null,
    counted: d.counted ?? 0,
    dropped: d.dropped ?? [],
    categories: d.categories ?? [],
    ...(d.parts ? { parts: d.parts } : {}),
  };
}

type Shown = Pick<ClassGrade, "overall" | "letter">;
/** "85.5% B", "No grade". */
export const savedText = ({ overall, letter }: Shown) => (overall === null ? "No grade" : `${gradeText(overall)}${letter ? ` ${letter}` : ""}`);
/** They read the same on screen. */
export const sameGrade = (a: Shown, b: Shown) => savedText(a) === savedText(b);

export type TermState = {
  term: Term;
  /** Its last day has come. */
  ended: boolean;
  readyAt: string | null;
  closedAt: string | null;
  /** Handed in and not graded; graded and not shared. Null once closed, or before it ends. */
  toGrade: number | null;
  unshared: number | null;
};
export type StudentSaved = ClassGrade & { term: Term; studentId: string; name: string; here: boolean };
/** The latest "Ask to update" for a student; `approved` null while it waits. */
export type UpdateRequest = Shown & { term: Term; studentId: string; approved: boolean | null };
export type SemesterState = { terms: TermState[]; grades: StudentSaved[]; requests: UpdateRequest[] };

type RawState = { terms: Record<string, unknown>[] | null; grades: Record<string, unknown>[]; requests: Record<string, unknown>[] };
const text = (v: unknown) => (typeof v === "string" ? v : null);
const count = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function toState(raw: unknown): SemesterState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RawState;
  return {
    terms: (r.terms ?? []).map((t) => ({
      term: toTerm(t.term) ?? 1, ended: t.ended === true, readyAt: text(t.ready_at), closedAt: text(t.closed_at), toGrade: count(t.to_grade), unshared: count(t.unshared),
    })),
    grades: r.grades.map((g) => ({
      ...fromSaved({ percent: g.percent, letter: g.letter, detail: g.detail }),
      term: toTerm(g.term) ?? 1, studentId: String(g.student_id), name: String(g.name ?? "Unknown student"), here: g.here === true,
    })),
    requests: r.requests.map((q) => ({
      term: toTerm(q.term) ?? 1, studentId: String(q.student_id), overall: count(q.percent), letter: text(q.letter), approved: typeof q.approved === "boolean" ? q.approved : null,
    })),
  };
}

const things = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "14 things aren’t graded yet and 22 scores aren’t shared"; null with nothing left. */
export function leftText(toGrade: number | null, unshared: number | null): string | null {
  const parts = [
    toGrade ? things(toGrade, "thing isn’t graded yet", "things aren’t graded yet") : null,
    unshared ? things(unshared, "score isn’t shared", "scores aren’t shared") : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" and ") : null;
}

/** A semester that has ended, for its Grades page. */
export type Closing = {
  term: Term;
  readyAt: string | null;
  closedAt: string | null;
  toGrade: number | null;
  unshared: number | null;
  /** Grades that would be different if they were saved now; with what was asked, once it was. */
  changed: { studentId: string; name: string; saved: Shown; now: Shown; asked: "waiting" | "declined" | null }[];
  /** Saved grades of students who have left the class. */
  left: { studentId: string; name: string; saved: Shown }[];
  /** Every saved grade, by name, and what was asked for that an admin hasn't answered. */
  saved: { studentId: string; name: string; saved: Shown; asked: Shown | null }[];
};

export function closingOf(state: SemesterState | null, term: Term | null, now: { name: string; grade: SavedGrade }[]): Closing | null {
  const t = state?.terms.find((x) => x.term === term);
  if (!state || !t || !(t.ended || t.closedAt)) return null;
  const saved = new Map(state.grades.filter((g) => g.term === term).map((g) => [g.studentId, g]));
  const requests = new Map(state.requests.filter((r) => r.term === term).map((r) => [r.studentId, r]));
  const changed = !t.readyAt
    ? []
    : now.flatMap(({ name, grade }) => {
        const before: Shown = saved.get(grade.student_id) ?? { overall: null, letter: null };
        const after: Shown = { overall: grade.percent, letter: grade.letter };
        if (sameGrade(before, after)) return [];
        const r = requests.get(grade.student_id);
        // A request for some other number says nothing about this one.
        const asked = r && sameGrade(r, after) && r.approved !== true ? (r.approved === null ? ("waiting" as const) : ("declined" as const)) : null;
        return [{ studentId: grade.student_id, name, saved: before, now: after, asked }];
      });
  return {
    term: t.term, readyAt: t.readyAt, closedAt: t.closedAt, toGrade: t.toGrade, unshared: t.unshared, changed,
    left: t.readyAt ? [...saved.values()].filter((g) => !g.here && g.overall !== null).map((g) => ({ studentId: g.studentId, name: g.name, saved: g })) : [],
    saved: [...saved.values()].sort((a, b) => a.name.localeCompare(b.name)).map((g) => {
      const r = requests.get(g.studentId);
      return { studentId: g.studentId, name: g.name, saved: { overall: g.overall, letter: g.letter }, asked: r?.approved === null ? { overall: r.overall, letter: r.letter } : null };
    }),
  };
}

// The Admin page ----------------------------------------------------------------

export type ClosingClass = { courseId: string; name: string; teacher: string; term: Term; readyAt: string | null; closedAt: string | null; toGrade: number | null; unshared: number | null };
export type ClosingRequest = { id: string; className: string; teacher: string; student: string; term: Term; now: Shown; before: Shown; /** Why, when the class is closed and the teacher typed the grade. */ reason: string | null };
export type AdminClosing = { classes: ClosingClass[]; requests: ClosingRequest[] };

export function toClosing(raw: unknown): AdminClosing {
  const r = raw as { classes: Record<string, unknown>[]; requests: Record<string, unknown>[] };
  return {
    classes: r.classes.map((c) => ({
      courseId: String(c.course_id), name: String(c.name), teacher: String(c.teacher ?? "Teacher"), term: toTerm(c.term) ?? 1,
      readyAt: text(c.ready_at), closedAt: text(c.closed_at), toGrade: count(c.to_grade), unshared: count(c.unshared),
    })),
    requests: r.requests.map((q) => ({
      id: String(q.id), className: String(q.class), teacher: String(q.teacher ?? "Teacher"), student: String(q.student ?? "Student"), term: toTerm(q.term) ?? 1,
      now: { overall: count(q.percent), letter: text(q.letter) }, before: { overall: count(q.old_percent), letter: text(q.old_letter) }, reason: text(q.reason),
    })),
  };
}
