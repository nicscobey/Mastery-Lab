import { itemGrade, type ClassGradeItem } from "@/lib/class-grade";
import { gradeFrom, isIn, type GradeInputs } from "@/lib/grade-inputs";
import { oneDecimal } from "@/lib/letters";
import { noScore, typedScore, type GradeMark, type ScoreChange } from "@/lib/score-changes";
import { hasStarted, semesterOf, termName, termsOf, type Term, type Terms } from "@/lib/semesters";
import type { GradePast, ItemHistory, ItemTimes, StudentClassGrade } from "@/lib/student-class-grade";

// A class grade at every moment it changed (docs/grades-page-design.md §4a),
// worked out from when things happened: nothing about it is stored. The same
// calculation as the real grade, so a line always ends on the real grade.
// Today's points, categories and weights are used all the way along, because
// earlier ones aren't kept. Pure functions; the graph is lib/grade-graph.ts.

/** The grade from this moment until the next step. `grade` null: nothing counted. */
export type GradeStep = { at: number; grade: number | null; letter: string | null; /** Scores in it. */ n: number; why: Why[] };
/** One thing that changed, in words. `id`: the item, so a day can say only the last of several. */
export type Why = { id: string; points: number; text: string };
/** One semester's (or quarter's) line. `endsOn`: its last day, once it's over. */
export type GradeStretch = { name: string | null; endsOn: string | null; steps: GradeStep[] };
export type GradeTrack = {
  id: string;
  name: string;
  stretches: GradeStretch[];
  /** The semester it is now: what the graph starts on. Null without semesters. */
  semester: { name: string; startsOn: string; second: boolean } | null;
};

const points = (n: number) => String(Math.round(n * 100) / 100);
const score = (grade: number, i: ClassGradeItem) => `${points((grade * i.points) / 100)} of ${points(i.points)}`;

type Change = { at: number; grade: number | null; text: string };
type Base = Pick<ClassGradeItem, "status" | "gradePct" | "scorePct" | "lateDeduction">;
const NOTHING: Base = { status: "not_started", gradePct: null, scorePct: null, lateDeduction: 0 };
const WAITING: Base = { ...NOTHING, status: "score_pending" };

/** What one item counted as, each time that changed, up to `now`. */
export function itemChanges(i: ClassGradeItem, h: ItemHistory | undefined, t: ItemTimes | undefined, past: Pick<GradePast, "missingPercent" | "joinedAt">, now: number): Change[] {
  // Excused work is left out all the way along, as it is from the grade.
  if (!i.graded || i.status === "excused") return [];
  const time = (v: string | null | undefined) => (v ? Date.parse(v) : null);
  const [due, first, counted, joined] = [time(i.dueAt), time(h?.firstAt), time(t?.countedAt), time(past.joinedAt)];
  const real = i.status !== "score_hidden" && !noScore(i.status);
  const scoredAt = real ? Math.min(counted ?? due ?? now, now) : null;
  const events: { at: number; base?: Base; log?: ItemHistory["log"][number] }[] = [];

  if (due !== null && due <= now && (joined === null || due >= joined)) {
    if (i.kind === "practice" && h?.atDue) {
      if (scoredAt !== null && scoredAt > due) events.push({ at: due, base: { ...NOTHING, status: "graded", gradePct: h.atDue, scorePct: h.atDue } });
    } else if (first !== null ? first > due : i.status === "missing" || (scoredAt !== null && scoredAt > due)) {
      events.push({ at: due, base: { ...NOTHING, status: "missing", gradePct: past.missingPercent } });
    }
  }
  if (first !== null && first <= now && (scoredAt === null ? i.status !== "missing" : scoredAt > first)) events.push({ at: first, base: WAITING });
  if (scoredAt !== null) events.push({ at: scoredAt, base: i });
  // One change can be two lines with one time, taken away and put in: the later one says what it became.
  const lines = (h?.log ?? []).filter((l, k, all) => !(all[k + 1]?.kind === l.kind && all[k + 1].at === l.at));
  for (const log of lines) events.push({ at: Date.parse(log.at), log });
  // Sorting keeps the order of things at one time: the score, then what the teacher did to it.
  events.sort((a, b) => a.at - b.at);

  const out: Change[] = [];
  let base = NOTHING;
  let change: ScoreChange = { filled: null, curve: null, set: null, mark: null };
  let excused = false;
  let was: number | null = null;
  let wasMissing = false;
  for (const e of events) {
    if (e.base) base = e.base;
    // A score typed where there was none is a new score, not a change to one.
    const typed = (e.log?.kind === "set" || e.log?.kind === "fill") && noScore(base.status) && typedScore(base.status, change) === null;
    if (e.log) {
      const v = e.log.value;
      if (e.log.kind === "excused") excused = v !== null;
      else change = withLog(change, e.log.kind, v, i.change ?? null);
    }
    const last = e === events.at(-1);
    // Where the past can't be read back exactly, the end is still the real grade.
    const grade = last ? itemGrade(i) : excused ? null : itemGrade({ graded: true, policyOn: i.policyOn, ...base, change });
    if (grade !== was) out.push({ at: e.at, grade, text: typed && grade !== null ? `${i.title}, ${score(grade, i)}, entered by the teacher` : words(i, grade, e.log?.kind ?? null, base.status, wasMissing) });
    was = grade;
    wasMissing = base.status === "missing" || (wasMissing && base.status === "score_pending");
  }
  if (events.length === 0) {
    const grade = itemGrade(i);
    if (grade !== null) out.push({ at: Math.min(time(t?.changedAt) ?? counted ?? due ?? Date.parse(i.opensAt), now), grade, text: words(i, grade, null, i.status, false) });
  }
  return out;
}

function withLog(c: ScoreChange, kind: "fill" | "curve" | "set" | "mark", v: unknown, today: ScoreChange | null): ScoreChange {
  if (kind === "fill") return { ...c, filled: v === null ? null : Number(v) };
  if (kind === "set") return { ...c, set: v === null ? null : Number(v) };
  // Whether a curve may pass 100%, or a status covers a score, isn't in the history: as it is today.
  if (kind === "curve") return { ...c, curve: v === null ? null : { add: Number(v), over: today?.curve?.over ?? false } };
  const m = v as { mark: GradeMark["is"]; percent: number | null } | null;
  return { ...c, mark: m === null ? null : { is: m.mark, percent: Number(m.percent ?? 0), over: today?.mark?.over ?? false } };
}

function words(i: ClassGradeItem, grade: number | null, log: ItemHistory["log"][number]["kind"] | null, status: Base["status"], wasMissing: boolean): string {
  if (log === "excused") return grade === null ? `${i.title} was excused` : `${i.title} counts again: ${score(grade, i)}`;
  if (log !== null) {
    if (grade === null) return `The teacher changed ${i.title}, so it doesn’t count for now`;
    return `The teacher ${log === "curve" ? "curved" : "changed"} ${i.title}: now ${score(grade, i)}`;
  }
  if (grade === null) return `${i.title} was handed in and is waiting for a score`;
  if (status === "missing") return `${i.title} was due and not handed in, so it counts as ${grade === 0 ? "0" : `${oneDecimal(grade)}%`}`;
  return wasMissing ? `${i.title} was ${i.kind === "practice" || i.kind === "video" ? "done" : "handed in"} late: ${score(grade, i)}` : `${i.title}, ${score(grade, i)}`;
}

/** The grades drawn, each its own line: the quarters, or else the semesters. */
function drawnTerms(terms: Terms | null): (Term | null)[] {
  const has = termsOf(terms).filter((t) => t !== 20 && (terms!.quarters ? t > 10 : true));
  if (!terms || termsOf(terms).length < 2) return [null];
  const begun = has.filter((t) => hasStarted(terms, t));
  // Grades that carry on are one line all year.
  return terms.rules.carryOn ? begun.slice(-1) : begun;
}

const lastDay = (terms: Terms, t: Term): string =>
  t === 1 || t === 12 ? terms.s1EndsOn : t === 11 ? terms.quarters!.q1EndsOn : t === 13 ? terms.quarters!.q3EndsOn : terms.endsOn;

/** One class's line. No stretches: no grade yet, one that isn't shared, or a class from another year. */
export function gradeTrack(id: string, name: string, g: StudentClassGrade, now: number): GradeTrack {
  const { past, terms } = g;
  const second = !!terms && semesterOf(terms.current) === 2;
  const semester = terms ? { name: termName(semesterOf(terms.current)), startsOn: second ? terms.s2StartsOn : terms.startsOn, second: second && !terms.only } : null;
  if (!past || !g.currentYear) return { id, name, stretches: [], semester };
  const inputs: GradeInputs = { ...g.inputs, saved: [] };
  const stretches = drawnTerms(terms).flatMap((term): GradeStretch[] => {
    const shut = past.closed.find((c) => c.term === (term ?? terms?.only));
    if (shut && (shut.waiting || shut.grade?.overall == null)) return [];
    const events = [
      ...past.items.filter((i) => isIn(terms, term, i)).flatMap((i) =>
        itemChanges(i, past.history.get(i.itemId), g.times.get(i.itemId), past, now).map((c) => ({ ...c, id: i.activityId, points: i.points, extra: false })),
      ),
      // With no date, it counts along with whatever is graded first.
      ...inputs.extra.filter((x) => isIn(terms, term, x)).map((x) => {
        const at = past.extraAt.get(x.id);
        return { at: at ? Math.min(Date.parse(at), now) : 0, grade: null, text: `Extra credit: ${x.title}`, id: x.id, points: x.points, extra: true };
      }),
    ].sort((a, b) => a.at - b.at);
    const counts = new Map<string, number | null>(inputs.work.map((w) => [w.id, null]));
    const extra = new Set<string>();
    const steps: GradeStep[] = [];
    for (let k = 0; k < events.length; ) {
      const at = events[k].at;
      const why: Why[] = [];
      for (; k < events.length && events[k].at === at; k += 1) {
        const e = events[k];
        if (e.extra) extra.add(e.id);
        else counts.set(e.id, e.grade);
        why.push({ id: e.id, points: e.points, text: e.text });
      }
      const got = gradeFrom({ ...inputs, extra: inputs.extra.filter((x) => extra.has(x.id)) }, term, counts);
      if (got.overall === null && steps.length === 0) continue;
      steps.push({ at, grade: got.overall, letter: got.letter, n: got.counted + got.dropped.length, why });
    }
    // Only work in no category, or worth nothing: no grade.
    if (steps.every((s) => s.grade === null)) return [];
    const end = steps.at(-1)!;
    if (shut?.grade) Object.assign(end, { grade: shut.grade.overall, letter: shut.grade.letter });
    const over = terms && term !== null && term !== terms.current && !(term < 10 && semesterOf(terms.current) === term) && !terms.rules.carryOn;
    return [{ name: term === null ? null : termName(term), endsOn: over ? lastDay(terms, term) : null, steps }];
  });
  return { id, name, stretches, semester };
}

/** Every class's line, and the place that gives it its color. Classes from another year aren't there. */
export const gradeTracks = (courses: { id: string; name: string }[], grades: ReadonlyMap<string, StudentClassGrade>, now: number) =>
  courses.flatMap((c, place) => {
    const g = grades.get(c.id);
    return g?.currentYear ? [{ line: gradeTrack(c.id, c.name, g, now), place }] : [];
  });
