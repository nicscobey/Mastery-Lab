import { parseWeight } from "@/lib/gradebook";

// Class settings › Gradebook categories, open in two windows: the whole list
// saves together, so before it does, what changed elsewhere is put in. Pure
// functions, tested in lib/test/category-merge.test.ts.

/** A category as it's saved. `weight`: the one shown (a waiting one, else the one in use). `used`: the one grades use. */
export type KnownCategory = { id: string; name: string; weight: number; used: number; items: number };
export type KnownCategories = { weighted: boolean; list: KnownCategory[] };
export type CategoryRow = { key: number; id: string | null; name: string; weight: string; used: number; items: number };

/** `rows` as typed here, with what changed since `known`. A name or weight typed here stays. `keys`: the key each new row gets. */
export function mergeCategories(known: KnownCategory[], rows: CategoryRow[], now: KnownCategory[], keys: Record<string, number>): CategoryRow[] {
  const was = new Map(known.map((c) => [c.id, c]));
  const is = new Map(now.map((c) => [c.id, c]));
  const here = new Set(rows.map((r) => r.id));
  return [
    ...rows.flatMap((r) => {
      if (r.id === null) return [r];
      const n = is.get(r.id);
      if (!n) return [];
      const w = was.get(r.id);
      return [{ ...r, used: n.used, items: n.items, name: r.name === w?.name ? n.name : r.name, weight: parseWeight(r.weight) === w?.weight ? String(n.weight) : r.weight }];
    }),
    // One missing here that this window knew about was removed here.
    ...now.filter((c) => !was.has(c.id) && !here.has(c.id)).map((c) => ({ key: keys[c.id], id: c.id, name: c.name, weight: String(c.weight), used: c.used, items: c.items })),
  ];
}

/** The same list, whatever its items count. */
export const sameCategories = (a: KnownCategories, b: KnownCategories) =>
  JSON.stringify([a.weighted, a.list.map((c) => [c.id, c.name, c.weight])]) === JSON.stringify([b.weighted, b.list.map((c) => [c.id, c.name, c.weight])]);
