// Rules and labels for the test builder (docs/redesign-phase-8-plan.md, 8a).
// Pure functions: safe to import from client components, and unit-tested in
// lib/test/test-rules.test.ts. The database checks the same rules; these let
// the page say what's wrong before saving.

export const MIN_TIME_LIMIT = 1;
export const MAX_TIME_LIMIT = 300;
export const MAX_DRAW = 50;
export const MAX_POINTS = 100;
export const MAX_ITEMS = 200;

export type TestKind = "quiz" | "test";

/** One line of a test: a picked question, or "N random from a skill". */
export type BuilderItem =
  | { kind: "question"; questionId: string; points: number }
  | { kind: "random"; objectiveId: string; count: number; points: number };

/** "Quiz" or "Test". */
export const kindLabel = (kind: TestKind) => (kind === "test" ? "Test" : "Quiz");

/** Questions each student gets: a random block counts as its N. */
export const questionCount = (items: BuilderItem[]) =>
  items.reduce((n, i) => n + (i.kind === "random" ? i.count : 1), 0);

/** Total points: a random block gives N × its points. */
export const totalPoints = (items: BuilderItem[]) =>
  roundPoints(items.reduce((n, i) => n + (i.kind === "random" ? i.count * i.points : i.points), 0));

const roundPoints = (n: number) => Math.round(n * 100) / 100;

/** "1 point", "2.5 points". */
export const pointsLabel = (n: number) => `${roundPoints(n)} ${n === 1 ? "point" : "points"}`;

/** "1 question", "12 questions". */
export const questionsLabel = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;

/** Points must be more than 0 and at most 100, in hundredths. */
export function pointsProblem(points: number): string | null {
  if (!Number.isFinite(points) || points <= 0) return "Points must be more than 0.";
  if (points > MAX_POINTS) return `Points can be at most ${MAX_POINTS}.`;
  if (Math.round(points * 100) !== points * 100) return "Use at most two decimal places for points.";
  return null;
}

/** What's wrong with "N random from a skill" whose pool has `pool` questions (null = fine). */
export function randomBlockProblem(count: number, pool: number): string | null {
  if (!Number.isInteger(count) || count < 1) return "Draw at least 1 question.";
  if (count > MAX_DRAW) return `Draw at most ${MAX_DRAW} questions from one skill.`;
  if (count > pool) {
    return pool === 0
      ? "This skill has no questions left to draw from."
      : `This skill has only ${questionsLabel(pool)} to draw from.`;
  }
  return null;
}

/** "1–300 minutes" as a whole number, or what's wrong. */
export function timeLimitProblem(minutes: number): string | null {
  if (!Number.isInteger(minutes) || minutes < MIN_TIME_LIMIT || minutes > MAX_TIME_LIMIT) {
    return `The time limit must be a whole number of minutes from ${MIN_TIME_LIMIT} to ${MAX_TIME_LIMIT}.`;
  }
  return null;
}

/**
 * Why the test can't be published yet (null = it can). `pools` gives each
 * random block's skill its pool size; `drafts` the picked questions that are
 * drafts.
 */
export function publishProblem(items: BuilderItem[], pools: Map<string, number>, drafts: Set<string>): string | null {
  if (items.length === 0) return "Add at least one question before publishing.";
  if (items.some((i) => i.kind === "question" && drafts.has(i.questionId))) {
    return "A draft question is on this test. Activate it on its skill page, or take it off the test.";
  }
  for (const i of items) {
    if (i.kind === "random" && randomBlockProblem(i.count, pools.get(i.objectiveId) ?? 0)) {
      return "A random block asks for more questions than its skill has.";
    }
  }
  return null;
}

/**
 * The items grouped by skill, in the order each skill first appears. `skillOf`
 * gives a picked question's skill. Groups keep the items' indexes in the
 * whole list (moving and removing work on those).
 */
export function groupBySkill<T extends BuilderItem>(
  items: T[],
  skillOf: (questionId: string) => string,
): { skillId: string; entries: { item: T; index: number }[] }[] {
  const groups = new Map<string, { item: T; index: number }[]>();
  items.forEach((item, index) => {
    const skill = item.kind === "random" ? item.objectiveId : skillOf(item.questionId);
    if (!groups.has(skill)) groups.set(skill, []);
    groups.get(skill)!.push({ item, index });
  });
  return [...groups].map(([skillId, entries]) => ({ skillId, entries }));
}

/** Swaps an item with its neighbor (up or down); the same list when at the edge. */
export function moveItem<T>(items: T[], index: number, direction: "up" | "down"): T[] {
  const other = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= items.length || other < 0 || other >= items.length) return items;
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** The items as set_test_items takes them. */
export const itemsPayload = (items: BuilderItem[]) =>
  items.map((i) =>
    i.kind === "question"
      ? { kind: "question", question_id: i.questionId, points: i.points }
      : { kind: "random", objective_id: i.objectiveId, count: i.count, points: i.points },
  );

/** Reads and checks the items a browser sent (null = malformed). */
export function readItems(value: unknown, isId: (v: string) => boolean): BuilderItem[] | null {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) return null;
  const items: BuilderItem[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    const points = Number(r.points);
    if (pointsProblem(points)) return null;
    if (r.kind === "question" && typeof r.questionId === "string" && isId(r.questionId)) {
      items.push({ kind: "question", questionId: r.questionId, points });
    } else if (
      r.kind === "random" &&
      typeof r.objectiveId === "string" &&
      isId(r.objectiveId) &&
      Number.isInteger(r.count) &&
      (r.count as number) >= 1 &&
      (r.count as number) <= MAX_DRAW
    ) {
      items.push({ kind: "random", objectiveId: r.objectiveId, count: r.count as number, points });
    } else {
      return null;
    }
  }
  const picked = items.filter((i) => i.kind === "question").map((i) => i.questionId);
  const blocks = items.filter((i) => i.kind === "random").map((i) => i.objectiveId);
  if (new Set(picked).size !== picked.length || new Set(blocks).size !== blocks.length) return null;
  return items;
}

/** When students see their results in a period. */
export type ReleaseRule = "after_close" | "on_submit" | "manual";

export const RELEASE_CHOICES: [ReleaseRule, string][] = [
  ["after_close", "After the window closes"],
  ["on_submit", "Right after they submit"],
  ["manual", "When you release them"],
];

/** "After the window closes", … (the period row's summary). */
export const releaseLabel = (rule: ReleaseRule) => RELEASE_CHOICES.find(([r]) => r === rule)?.[1] ?? "After the window closes";

/** "12 not started · 3 in progress · 9 submitted", with "2 missing" once the window has closed. */
export function periodCountsText(c: { notStarted: number; inProgress: number; submitted: number; missing: number }): string {
  return [
    `${c.notStarted} not started`,
    `${c.inProgress} in progress`,
    `${c.submitted} submitted`,
    c.missing > 0 && `${c.missing} missing`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The skill page's note on a held question. */
export const heldNote = (testTitle: string, assigned: boolean) =>
  assigned ? `Held for ${testTitle} until it closes` : `Held for ${testTitle} (not assigned yet)`;
