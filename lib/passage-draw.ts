// Random draws pull whole passage groups (docs/review/passage-draw.md; Nic
// chose option A). Pure functions, unit-tested in lib/test/passage-draw.test.ts.
// The database draws the same way (private.random_draw and
// private.passage_draw_fits in 20270213120000_mastery_lab_passage_draw.sql);
// these let the builder say what's wrong before saving, and the teacher's
// preview draw like a real paper.

/**
 * A random block's pool: a number is that many questions on their own; a list
 * gives each group's size (a passage's questions in the pool, or 1 for a
 * question on its own).
 */
export type DrawPool = number | readonly number[];

const sizesOf = (pool: DrawPool): readonly number[] => (typeof pool === "number" ? Array(Math.max(0, pool)).fill(1) : pool);

/** Questions in the pool. */
export const poolSize = (pool: DrawPool) => (typeof pool === "number" ? Math.max(0, pool) : pool.reduce((n, s) => n + s, 0));

/** The pool's questions as groups, in the pool's order: one per passage (where its first question is), one per question without a passage. */
export function drawGroups<T>(pool: readonly T[], passageOf: (item: T) => string | null): T[][] {
  const groups: T[][] = [];
  const byPassage = new Map<string, T[]>();
  for (const item of pool) {
    const passage = passageOf(item);
    if (passage === null) {
      groups.push([item]);
      continue;
    }
    const group = byPassage.get(passage);
    if (group) {
      group.push(item);
    } else {
      const fresh = [item];
      byPassage.set(passage, fresh);
      groups.push(fresh);
    }
  }
  return groups;
}

/** reach[k]: k questions can be made from whole groups (k from 0 to max). */
function reachable(sizes: readonly number[], max: number): boolean[] {
  const reach = Array<boolean>(max + 1).fill(false);
  reach[0] = true;
  for (const size of sizes) {
    if (!Number.isInteger(size) || size < 1 || size > max) continue;
    for (let k = max; k >= size; k -= 1) if (reach[k - size]) reach[k] = true;
  }
  return reach;
}

/** Exactly `count` questions can be made from whole groups. */
export function canDraw(pool: DrawPool, count: number): boolean {
  if (!Number.isInteger(count) || count < 0) return false;
  return reachable(sizesOf(pool), count)[count];
}

/** The nearest counts below and above `count` (from 1 to `max`) that can be drawn exactly. */
export function nearestDrawable(pool: DrawPool, count: number, max: number): { below: number | null; above: number | null } {
  const reach = reachable(sizesOf(pool), max);
  let below: number | null = null;
  let above: number | null = null;
  for (let k = Math.min(count - 1, max); k >= 1; k -= 1) if (reach[k]) { below = k; break; }
  for (let k = Math.max(count + 1, 1); k <= max; k += 1) if (reach[k]) { above = k; break; }
  return { below, above };
}

/**
 * Draws exactly `count` questions from whole groups: the groups in random
 * order, each taken if it fits and `count` can still be made from the groups
 * after it. Each group keeps its own order; the groups come in drawn order.
 * null when `count` can't be made exactly.
 */
export function drawExactly<T>(groups: readonly (readonly T[])[], count: number, random: () => number = Math.random): T[] | null {
  if (!Number.isInteger(count) || count < 0) return null;
  const order = [...groups];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // after[i]: what the groups from i on can make.
  const after: boolean[][] = Array(order.length + 1);
  after[order.length] = reachable([], count);
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const next = after[i + 1];
    const size = order[i].length;
    after[i] = next.map((ok, k) => ok || (size >= 1 && k >= size && next[k - size]));
  }
  if (!after[0][count]) return null;
  const out: T[] = [];
  let left = count;
  for (let i = 0; i < order.length && left > 0; i += 1) {
    const size = order[i].length;
    if (size >= 1 && size <= left && after[i + 1][left - size]) {
      out.push(...order[i]);
      left -= size;
    }
  }
  return out;
}
