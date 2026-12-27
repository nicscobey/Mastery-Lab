import { itemsPayload, type BuilderItem } from "@/lib/test-rules";

// Saves that send a whole row or list, from a page that may be older than
// what's saved (two tabs, or two teachers): what was changed on the page goes
// in, and the rest stays as it is now. Pure functions, tested in
// lib/test/keep-newer.test.ts.

export const DATES_CHANGED = "These dates were just changed in another window, or by another teacher. The newer ones are here now. Make your change again if you still want it.";

/** The same time, however it's written; anything else by its value. */
const same = (a: unknown, b: unknown): boolean => {
  if (typeof a === "string" && typeof b === "string" && /T/.test(a) && /T/.test(b)) return a === b || Date.parse(a) === Date.parse(b);
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
};

/**
 * `mine`: the row to save. `was`: as the page had it. `now`: as it's saved.
 * `together`: fields that only make sense as a set (a due time and its rule).
 * Null: the page and someone else changed the same thing, to different values.
 */
export function keepNewer<T extends object>(was: T, mine: T, now: T, together: (keyof T)[][] = []): T | null {
  const fields = Object.keys(mine) as (keyof T)[];
  const grouped = new Set(together.flat());
  const merged = { ...mine };
  for (const set of [...together, ...fields.filter((f) => !grouped.has(f)).map((f) => [f])]) {
    const alike = (a: T, b: T) => set.every((f) => same(a[f], b[f]));
    if (alike(mine, was)) for (const f of set) merged[f] = now[f];
    else if (!alike(now, was) && !alike(now, mine)) return null;
  }
  return merged;
}

const key = (i: BuilderItem) => (i.kind === "question" ? i.questionId : `random:${i.objectiveId}`);

/** An assessment's questions: `mine` in its order, with what was added elsewhere at the end and what was removed elsewhere gone. */
export function keepNewerItems(was: BuilderItem[], mine: BuilderItem[], now: BuilderItem[]): BuilderItem[] {
  const known = new Map(was.map((i) => [key(i), i]));
  const saved = new Map(now.map((i) => [key(i), i]));
  const here = new Set(mine.map(key));
  return [
    ...mine.flatMap((i) => {
      const before = known.get(key(i));
      const after = saved.get(key(i));
      if (before && !after) return [];
      return [before && after && same(itemsPayload([before]), itemsPayload([i])) ? after : i];
    }),
    ...now.filter((i) => !known.has(key(i)) && !here.has(key(i))),
  ];
}
