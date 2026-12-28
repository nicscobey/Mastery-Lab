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

/**
 * A list: what was added, taken off or changed on the page goes in, and so does
 * what was added, taken off or changed elsewhere. In the page's order if the
 * page moved anything, or else in the order it's saved in now.
 */
function keepNewerList<T>(was: T[], mine: T[], now: T[], key: (item: T) => string, alike: (a: T, b: T) => boolean): T[] {
  const known = new Map(was.map((i) => [key(i), i]));
  const saved = new Map(now.map((i) => [key(i), i]));
  const here = new Map(mine.map((i) => [key(i), i]));
  const gone = (id: string) => known.has(id) && !saved.has(id);
  const pick = (i: T) => {
    const before = known.get(key(i));
    const after = saved.get(key(i));
    return before && after && alike(before, i) ? after : i;
  };
  const left = mine.filter((i) => !gone(key(i)));
  const added = now.filter((i) => !known.has(key(i)) && !here.has(key(i)));
  const order = (list: T[], other: Map<string, T>) => list.map(key).filter((id) => known.has(id) && other.has(id)).join();
  if (order(was, here) !== order(mine, known)) return [...left.map(pick), ...added];
  const list = now.filter((i) => !known.has(key(i)) || here.has(key(i))).map((i) => pick(here.get(key(i)) ?? i));
  left.forEach((i, at) => {
    if (saved.has(key(i))) return;
    // Before the one it was put in front of, or at the end.
    const after = left.slice(at + 1).find((x) => saved.has(key(x)));
    const spot = after ? list.findIndex((x) => key(x) === key(after)) : list.length;
    list.splice(spot, 0, i);
  });
  return list;
}

/** An assessment's questions. */
export const keepNewerItems = (was: BuilderItem[], mine: BuilderItem[], now: BuilderItem[]): BuilderItem[] =>
  keepNewerList(was, mine, now, key, (a, b) => same(itemsPayload([a]), itemsPayload([b])));

/** A practice's skills, or what a resource is shown with. */
export const keepNewerIds = (was: string[], mine: string[], now: string[]): string[] => keepNewerList(was, mine, now, (id) => id, () => true);
