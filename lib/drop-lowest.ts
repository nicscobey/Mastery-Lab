// Drop the lowest (docs/letter-grades-semesters-design.md, step 3): which
// scores a category leaves out. Pure, safe in client components.

export const MAX_DROPS = 20;

/** A score that counts: its percent, and what it's worth (more than 0). */
export type Droppable = { id: string; grade: number; points: number };

const CLOSE = 1e-9;

/**
 * The ids to leave out: the `n` scores whose absence gives the category its
 * best percent (points earned out of points possible). At least one stays.
 *
 * With points that differ, the lowest percent isn't always the one, and
 * dropping one at a time can miss the best set. This finds the best set
 * exactly: measured against a percent `at`, a score adds points * (grade - at),
 * so the best set to keep is the one that adds most. The percent it gives is
 * the next `at`, until it stops rising.
 */
export function toDrop(items: Droppable[], n: number): Set<string> {
  const drop = Math.min(Math.max(0, Math.floor(n)), items.length - 1);
  if (drop <= 0) return new Set();
  const percent = (kept: Droppable[]) =>
    kept.reduce((sum, i) => sum + i.grade * i.points, 0) / kept.reduce((sum, i) => sum + i.points, 0);
  // Equal either way: the lower percent, then the smaller item, then always the same one.
  const worstFirst = (at: number) => {
    const adds = (i: Droppable) => i.points * (i.grade - at);
    return [...items].sort((a, b) => {
      const by = adds(a) - adds(b);
      if (Math.abs(by) > CLOSE) return by;
      return a.grade - b.grade || a.points - b.points || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
  };
  let at = percent(items);
  let order = worstFirst(at);
  for (;;) {
    const next = percent(order.slice(drop));
    if (next <= at + CLOSE) break;
    at = next;
    order = worstFirst(at);
  }
  return new Set(order.slice(0, drop).map((i) => i.id));
}

/** A typed number of scores to drop; null when it isn't a whole number from 0 to 20. */
export function parseDrops(text: string): number | null {
  const t = text.trim();
  return /^\d{1,2}$/.test(t) && Number(t) <= MAX_DROPS ? Number(t) : null;
}

/** "The lowest score in Quizzes is dropped." for each category that drops any. */
export function dropLines(categories: { name: string; drop?: number }[]): string[] {
  return categories.flatMap((c) =>
    !c.drop ? [] : [c.drop === 1 ? `The lowest score in ${c.name} is dropped.` : `The lowest ${c.drop} scores in ${c.name} are dropped.`],
  );
}
