import { gradeText, itemGrade, type ClassGradeItem } from "@/lib/class-grade";
import type { FamilyClass, FamilyDueItem } from "@/lib/family-view";
import { oneDecimal } from "@/lib/letters";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import type { AbsentLook, ConductLook } from "@/lib/student-record";
import { groupOf, weekChange } from "@/lib/what-if";
import { takesPaper } from "@/lib/submit-by";
import { lessonMark } from "@/lib/lessons/kind";

// An observer's Home (docs/observers-design.md): one student at a time, what
// needs a look first. Pure functions, so they're tested without a page.

const DAY = 24 * 60 * 60 * 1000;
/** A grade that fell this much in a week needs a look. */
export const DROP = 3;
export const HOME_MOST = { scores: 3, coming: 5 } as const;

export type ObservedWork = {
  courseId: string;
  kind: FamilyDueItem["kind"];
  lesson?: true;
  id: string;
  title: string;
  dueAt: string | null;
  state: "open" | "past_due" | "done";
  started: boolean;
  excused: boolean;
};

export type MissingWork = { type: "missing"; key: string; courseId: string; course: string; kind: FamilyDueItem["kind"]; lesson?: true; title: string; dueAt: string | null; canHandIn: boolean | null; graded: boolean };
export type GradeDrop = { type: "drop"; key: string; courseId: string; course: string; by: number; now: string; from: string | null; latest: string | null };
export type Look = MissingWork | GradeDrop | AbsentLook | ConductLook;

/**
 * An observer's copy of the work, settled as the student's own pages have it:
 * graded practice that already counts 100% is done, not late or missing.
 */
export function settledWork<T extends { id: string; kind: string; state: ObservedWork["state"] }>(work: T[], g: StudentClassGrade | undefined): T[] {
  const items = new Map((g?.items ?? []).map((i) => [i.itemId, i]));
  return work.map((w) => {
    const i = w.kind === "practice" && w.state === "past_due" ? items.get(w.id) : undefined;
    return i && groupOf(i) === "scored" && (itemGrade(i) ?? 0) >= 100 ? { ...w, state: "done" } : w;
  });
}

const kindOf = (i: ClassGradeItem): FamilyDueItem["kind"] => (i.kind === "test" ? (i.testKind ?? "test") : i.kind);

/**
 * Past due and not done: what the student's own pages call missing, and what
 * their Grades page does. A score the teacher typed in stands on its own.
 */
export function missingWork(classes: FamilyClass[], work: ObservedWork[], grades: ReadonlyMap<string, StudentClassGrade>): MissingWork[] {
  const out: MissingWork[] = [];
  for (const { courseId, course } of classes) {
    const g = grades.get(courseId);
    const items = new Map((g?.currentYear ? g.items : []).map((i) => [i.itemId, i]));
    const seen = new Set<string>();
    const add = (id: string, w: Omit<MissingWork, "type" | "key" | "courseId" | "course">) => {
      if (seen.has(id)) return;
      seen.add(id);
      out.push({ type: "missing", key: `missing:${id}`, courseId, course, ...w });
    };
    for (const w of work) {
      if (w.courseId !== courseId || w.state !== "past_due") continue;
      const i = items.get(w.id);
      if (i && groupOf(i) === "scored") continue;
      add(w.id, { kind: w.kind, ...(w.lesson && { lesson: true }), title: w.title, dueAt: w.dueAt, canHandIn: g?.times.get(w.id)?.canHandIn ?? null, graded: Boolean(i) });
    }
    for (const i of items.values()) {
      if (groupOf(i) === "missing") add(i.itemId, { kind: kindOf(i), ...lessonMark(i.labId), title: i.title, dueAt: i.dueAt, canHandIn: g!.times.get(i.itemId)?.canHandIn ?? null, graded: true });
    }
  }
  const due = (m: MissingWork) => (m.dueAt ? Date.parse(m.dueAt) : 0);
  return out.sort((a, b) => due(b) - due(a) || a.title.localeCompare(b.title));
}

/** Class grades that fell by 3 points or more in the last week, the biggest fall first. */
export function gradeDrops(classes: FamilyClass[], grades: ReadonlyMap<string, StudentClassGrade>, now: number): GradeDrop[] {
  const out: GradeDrop[] = [];
  for (const { courseId, course } of classes) {
    const g = grades.get(courseId);
    if (!g?.currentYear || g.grade.overall === null) continue;
    const change = weekChange(g, now);
    if (!change || oneDecimal(-change.by) < DROP) continue;
    const times = g.items.flatMap((i) => {
      const t = g.times.get(i.itemId);
      return [t?.countedAt, t?.changedAt].filter((x): x is string => Boolean(x));
    });
    out.push({
      type: "drop",
      key: `drop:${courseId}`,
      courseId,
      course,
      by: oneDecimal(-change.by),
      now: `${gradeText(g.grade.overall)}${g.grade.letter ? ` ${g.grade.letter}` : ""}`,
      from: change.from[0] ?? null,
      latest: times.sort().at(-1) ?? null,
    });
  }
  return out.sort((a, b) => b.by - a.by);
}

/** Under a student's name at the top: "1 missing, 1 grade down, 1 absence". Conduct is never said there. */
export function studentLine(missing: number, drops: number, absences = 0): { text: string; bad: boolean } {
  const parts = [missing > 0 && `${missing} missing`, drops > 0 && `${drops} ${drops === 1 ? "grade" : "grades"} down`, absences > 0 && `${absences} ${absences === 1 ? "absence" : "absences"}`].filter(Boolean);
  return parts.length > 0 ? { text: parts.join(", "), bad: true } : { text: "Nothing missing", bad: false };
}

export type NewScore = { id: string; courseId: string; course: string; title: string; percent: string; points: string | null; note: string | null; at: string };

/** Scores of the last seven days that the student can see, newest first. `notes`: who left one, by item. */
export function newScores(classes: FamilyClass[], grades: ReadonlyMap<string, StudentClassGrade>, notes: ReadonlyMap<string, string>, now: number): NewScore[] {
  return classes
    .flatMap(({ courseId, course }) => {
      const g = grades.get(courseId);
      if (!g?.currentYear) return [];
      return g.items.flatMap((i): NewScore[] => {
        const at = g.times.get(i.itemId)?.countedAt;
        const grade = itemGrade(i);
        if (!at || grade === null || !i.released || Date.parse(at) <= now - 7 * DAY || groupOf(i) !== "scored") return [];
        // The points only when they say the same as the percent (no late policy, curve or typed score between).
        const same = i.earned !== null && i.possible !== null && i.possible > 0 && Math.abs((100 * i.earned) / i.possible - grade) < 0.05;
        const who = notes.get(i.itemId);
        return [{ id: i.itemId, courseId, course, title: i.title, percent: gradeText(grade), points: same ? `${oneDecimal(i.earned!)} of ${oneDecimal(i.possible!)}` : null, note: who ? `${who} left a note` : null, at }];
      });
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** How the student is doing on something that's coming, in a word or two; null when it isn't known. */
export function progressWord(d: Pick<FamilyDueItem, "kind" | "lesson" | "id" | "excused" | "submitBy">, work: ReadonlyMap<string, ObservedWork>, now = Date.now()): string | null {
  if (d.excused) return "Excused";
  const w = work.get(d.id);
  if (w?.excused) return "Excused";
  // In class there's nothing to hand in; on paper, the teacher says whether it came in.
  if (d.submitBy === "class") return w?.state === "done" && !w.started ? "Done" : null;
  if (w?.state === "open" && takesPaper(d.submitBy) && w.dueAt !== null && Date.parse(w.dueAt) < now) return "Not checked in yet";
  if (w?.state === "done") return d.kind === "handin" || (d.kind === "lab" && !d.lesson) ? "Handed in" : "Finished";
  if (w?.started) return "Started";
  if (d.kind === "quiz") return "Quiz";
  if (d.kind === "test") return "Test";
  return w ? "Not started" : null;
}

/** Due (or opening) within `days` from now. */
export const within = (items: FamilyDueItem[], days: number, now: number) => items.filter((d) => Date.parse(d.at) <= now + days * DAY);

/** "KP". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : name.slice(0, 2)).toUpperCase();
}
