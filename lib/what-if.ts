import type { MissedLeft } from "@/lib/after-score";
import { itemGrade, itemWords, type ClassGradeItem } from "@/lib/class-grade";
import { gradeFrom } from "@/lib/grade-inputs";
import { aLetter, oneDecimal, readAs, type Letters } from "@/lib/letters";
import type { StudentClassGrade } from "@/lib/student-class-grade";

// The Grades page's own math (docs/grades-page-design.md): what changed since
// last week, what would help most, and "What if?". Each one is the real grade
// worked out again with something swapped, so they always agree with it.
// Pure functions, safe in client components; nothing here is stored.

export type ScoreGroup = "missing" | "waiting" | "scored" | "later";

/** Never handed in here, but the teacher typed its score. */
export const typedIn = (i: ClassGradeItem) => i.status === "missing" && i.change?.set != null && i.change.mark?.is !== "missing";

/** Which part of the list an item is in. */
export function groupOf(i: ClassGradeItem): ScoreGroup {
  // A score the teacher typed stands on its own: a test on paper, say.
  if (typedIn(i)) return "scored";
  if (itemWords(i).tone === "missing") return "missing";
  if (i.status === "excused" || itemGrade(i) !== null) return "scored";
  return i.status === "not_started" || i.status === "in_progress" ? "later" : "waiting";
}

/** Everything on the page: what's been assigned, and what hasn't opened yet. */
export const allItems = (g: StudentClassGrade) => [...g.items, ...g.toCome];

/** It can change the class grade: worth points, and in a category when the class has them. */
export const canCount = (g: StudentClassGrade, i: ClassGradeItem) =>
  i.points > 0 && i.status !== "excused" && (g.setup.categories.length === 0 || g.setup.categories.some((c) => c.id === i.categoryId));

/** The grade with these percents in place of the real ones; null leaves an item out. */
export const gradeWith = (g: StudentClassGrade, instead: ReadonlyMap<string, number | null>) => gradeFrom(g.inputs, g.inputs.term, instead);

// ---------------------------------------------------------------------------
// Since last week

const WEEK = 7 * 24 * 60 * 60 * 1000;

export type WeekChange = { by: number; from: string[] };

/**
 * How far the grade moved in the last 7 days, and the scores that came in or
 * changed then, the one behind it most first. Null when there's nothing to compare: a closed semester, no
 * grade, or none a week ago.
 */
export function weekChange(g: StudentClassGrade, now: number): WeekChange | null {
  if (g.closed || g.grade.overall === null) return null;
  const recent = (t: string | null | undefined) => !!t && Date.parse(t) > now - WEEK;
  const before = new Map<string, number | null>();
  const changed: ClassGradeItem[] = [];
  for (const i of g.items) {
    const t = g.times.get(i.itemId);
    if (!t || !canCount(g, i) || itemGrade(i) === null) continue;
    if (recent(t.countedAt)) before.set(i.activityId, null);
    else if (recent(t.changedAt)) before.set(i.activityId, itemGrade({ ...i, change: null }));
    else continue;
    changed.push(i);
  }
  if (changed.length === 0) return { by: 0, from: [] };
  const was = gradeWith(g, before).overall;
  if (was === null) return null;
  const by = oneDecimal(g.grade.overall) - oneDecimal(was);
  // The one that moved it most this way first, so a drop never names a good score.
  const moved = (i: ClassGradeItem) => {
    const without = gradeWith(g, new Map([[i.activityId, before.get(i.activityId)!]])).overall;
    return without === null ? 0 : (g.grade.overall! - without) * Math.sign(by);
  };
  const from = changed.map((i) => ({ title: i.title, moved: moved(i) })).sort((a, b) => b.moved - a.moved);
  return { by, from: from.map((x) => x.title) };
}

/** "Up 1.4% since last week, from Unit 3 test." */
export function weekChangeText(c: WeekChange, long = true): string {
  const by = oneDecimal(Math.abs(c.by));
  if (by === 0) return long ? "No change since last week." : "No change";
  const from = !long ? "" : c.from.length === 1 ? `, from ${c.from[0]}` : `, from ${c.from[0]} and ${c.from.length - 1} more`;
  return `${c.by > 0 ? "Up" : "Down"} ${by}% since last week${from}${long ? "." : ""}`;
}

// ---------------------------------------------------------------------------
// What to do next

export type NextStep = {
  item: ClassGradeItem;
  why: "missing" | "practice" | "missed";
  /** Percent added to the class grade; null when the teacher decides what it can earn, or it adds nothing. */
  gain: number | null;
  /** The class grade it would make. */
  to: { overall: number; letter: string | null } | null;
  /** Missing work: the most it can earn now. */
  most: number | null;
  skills: { done: number; total: number } | null;
  /** "Practice what you missed" on a score: what's left of it. */
  missed?: MissedLeft;
};

/**
 * Missing work that can still be handed in, then practice under way that would
 * help, each biggest gain first. Practice's gain is every skill proficient,
 * against leaving it as it is on its due date. With them, the skills a score
 * cost points on (`missed`): the gain is the points finishing them earns back.
 */
export function nextSteps(g: StudentClassGrade, missed: MissedLeft[] = []): NextStep[] {
  if (g.closed || !g.currentYear) return [];
  const missing: NextStep[] = [];
  const practice: NextStep[] = [];
  const gainOf = (i: ClassGradeItem, percent: number, stay: number | null) => {
    const to = gradeWith(g, new Map([[i.activityId, percent]]));
    const from = gradeWith(g, new Map([[i.activityId, stay]])).overall;
    return to.overall === null ? null : { gain: from === null ? null : to.overall - from, to: { overall: to.overall, letter: to.letter } };
  };
  for (const i of g.items) {
    const t = g.times.get(i.itemId);
    // Work from a period they've left can't be opened.
    if (!t || !canCount(g, i) || !g.periodIds.includes(i.periodId)) continue;
    const group = groupOf(i);
    // A score the teacher typed stays, whatever is handed in.
    if (group === "missing" && t.canHandIn && i.change?.set == null) {
      const by = t.most === null ? null : gainOf(i, t.most, itemGrade(i));
      if (by?.gain != null && oneDecimal(by.gain) <= 0) continue;
      missing.push({ item: i, why: "missing", gain: by?.gain ?? null, to: by?.to ?? null, most: t.most, skills: t.skills });
    } else if (group === "later" && i.kind === "practice" && t.skills && t.skills.done < t.skills.total) {
      const by = gainOf(i, 100, i.dueAt ? (i.scorePct ?? 0) : null);
      if (by?.gain == null || oneDecimal(by.gain) <= 0) continue;
      practice.push({ item: i, why: "practice", gain: by.gain, to: by.to, most: null, skills: t.skills });
    }
  }
  for (const m of missed) {
    const i = g.items.find((x) => x.kind === "test" && x.itemId === m.periodTestId);
    if (!i || !g.periodIds.includes(i.periodId) || groupOf(i) !== "scored" || i.status === "excused") continue;
    const now = itemGrade(i);
    // As the database adds them: on top of the score, never past 100%. A curve goes on after, so that gain isn't known here.
    const back = m.points > 0 && m.possible > 0 && now !== null && !i.change?.curve && canCount(g, i) ? Math.min(Math.max(100, now), now + (100 * m.points) / m.possible) : null;
    const by = back === null ? null : gainOf(i, back, now);
    const adds = by?.gain != null && oneDecimal(by.gain) > 0;
    practice.push({ item: i, why: "missed", gain: adds ? by!.gain : null, to: adds ? by!.to : null, most: null, skills: null, missed: m });
  }
  const most = (a: NextStep, b: NextStep) => (b.gain ?? -1) - (a.gain ?? -1);
  return [...missing.sort(most), ...practice.sort(most)];
}

// ---------------------------------------------------------------------------
// What if?

/** A grade to finish with. `from`: what the scale says it starts at. */
export type Goal = { from: number; label: string; name: string };

export function goalsFor(letters: Letters | null | undefined): Goal[] {
  if (!letters) return [95, 90, 85, 80, 75, 70, 65, 60].map((n) => ({ from: n, label: `${n}%`, name: `${n}%` }));
  return letters.scale
    .filter((r) => r.from > 0)
    .map((r) => ({ from: r.from, label: `${r.letter} (${r.from}%)`, name: aLetter(r.letter) }));
}

const reaches = (overall: number | null, goal: Goal, letters: Letters | null | undefined) => overall !== null && readAs(overall, letters ?? null) >= goal.from;

/** The one just above the grade now; the highest when it's already there. */
export function firstGoal(g: StudentClassGrade, goals: Goal[]): Goal {
  const above = goals.filter((x) => !reaches(g.grade.overall, x, g.setup.letters));
  return g.grade.overall === null ? goals[Math.min(1, goals.length - 1)] : (above.at(-1) ?? goals[0]);
}

/** What still has no score and could: assigned and not done yet, or not open yet. */
export const stillToCome = (g: StudentClassGrade) => allItems(g).filter((i) => groupOf(i) === "later" && canCount(g, i));

/** Missing work that can still be handed in, at the most it can earn. */
export function missingAtMost(g: StudentClassGrade): { items: ClassGradeItem[]; instead: Map<string, number> } {
  const steps = nextSteps(g).filter((s) => s.why === "missing" && s.most !== null);
  return { items: steps.map((s) => s.item), instead: new Map(steps.map((s) => [s.item.activityId, s.most!])) };
}

/** `percent`: the same one on everything still to come. `best`: 100% on all of it falls short, and gets this. */
export type Need = { percent: number; best?: undefined } | { percent?: undefined; best: number };

export function need(g: StudentClassGrade, goal: Goal, instead: ReadonlyMap<string, number> = new Map()): Need | null {
  const later = stillToCome(g);
  if (later.length === 0) return null;
  const at = (p: number) => gradeWith(g, new Map([...instead, ...later.map((i) => [i.activityId, p] as const)])).overall;
  const ok = (p: number) => reaches(at(p), goal, g.setup.letters);
  if (ok(0)) return { percent: 0 };
  if (!ok(100)) return { best: at(100) ?? 0 };
  // A whole percent: the lowest that gets there.
  let low = 0;
  let high = 100;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (ok(mid)) high = mid;
    else low = mid;
  }
  return { percent: high };
}

/** A percent of an item, in whole points, rounded up so it's enough. */
export const pointsAt = (i: Pick<ClassGradeItem, "points">, percent: number) => Math.min(i.points, Math.max(0, Math.ceil((i.points * percent) / 100 - 1e-9)));

/** What's typed beside an item, kept from 0 to what it's worth; null when it isn't a number. */
export function typedPoints(text: string, max: number): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() === "" || !Number.isFinite(n) ? null : Math.max(0, Math.min(n, max));
}

/** Pretend points by item, as the percents gradeWith takes. */
export function pretendPercents(items: ClassGradeItem[], typed: Record<string, string>): Map<string, number> {
  return new Map(
    items.flatMap((i) => {
      const n = typedPoints(typed[i.activityId] ?? "", i.points);
      return n === null ? [] : [[i.activityId, (n / i.points) * 100] as const];
    }),
  );
}

// ---------------------------------------------------------------------------
// The list

export type ScoreSort = "new" | "old" | "category" | "low";
export const SORTS: { id: ScoreSort; label: string }[] = [
  { id: "new", label: "Newest first" },
  { id: "old", label: "Oldest first" },
  { id: "category", label: "By category" },
  { id: "low", label: "Lowest score first" },
];
const TITLES: Record<ScoreGroup, string> = { missing: "Missing", waiting: "Waiting for a score", scored: "Scored", later: "Still to come" };

/** The list in its groups. Still to come is soonest first, and at the top while trying scores. */
export function scoreGroups(g: StudentClassGrade, category: string | null, sort: ScoreSort, trying: boolean) {
  const when = (i: ClassGradeItem) => Date.parse(i.dueAt ?? i.opensAt);
  const at = new Map(g.setup.categories.map((c, n) => [c.id, n]));
  const place = (i: ClassGradeItem) => at.get(i.categoryId ?? "") ?? at.size;
  const by: Record<ScoreSort, (a: ClassGradeItem, b: ClassGradeItem) => number> = {
    new: (a, b) => when(b) - when(a),
    old: (a, b) => when(a) - when(b),
    category: (a, b) => place(a) - place(b) || when(b) - when(a),
    low: (a, b) => (itemGrade(a) ?? 1000) - (itemGrade(b) ?? 1000) || when(b) - when(a),
  };
  const items = allItems(g).filter((i) => category === null || i.categoryId === category);
  const order: ScoreGroup[] = trying ? ["later", "missing", "waiting", "scored"] : ["missing", "waiting", "scored", "later"];
  return order
    .map((id) => ({ id, title: TITLES[id], items: items.filter((i) => groupOf(i) === id).sort(id === "later" && sort !== "category" ? by.old : by[sort]) }))
    .filter((x) => x.items.length > 0);
}

/** Its score came in, or the teacher changed it, since the student last looked. */
export function isNew(g: StudentClassGrade, i: ClassGradeItem): boolean {
  const t = g.times.get(i.itemId);
  if (!g.seenAt || !t || groupOf(i) !== "scored") return false;
  const seen = Date.parse(g.seenAt);
  return [t.countedAt, t.changedAt].some((x) => x !== null && Date.parse(x) > seen);
}

/** Words written to the student, for someone looking at their page. */
export const aboutStudent = (text: string, name: string | null) =>
  name === null ? text : text.replace("You can", `${name} can`).replace("You got", `${name} got`).replace("Your teacher", "The teacher").replace("your teacher", "the teacher").replace("helps your", `helps ${name}’s`);
