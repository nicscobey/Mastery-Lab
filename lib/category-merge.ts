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

/** A list this window sent without getting an answer, as it was sent. */
export type SentCategories = { weighted: boolean; rows: { key: number; id: string | null; name: string; weight: number }[] };

/**
 * It's another list now (`now`), but this window may have saved it itself,
 * with only the answer lost (`unanswered`). `known`: what this window knew,
 * with its own saves put in, so only what's left was changed elsewhere.
 * `ids`: what became of its new rows, by key.
 */
export function ownCategories(known: KnownCategories, unanswered: SentCategories[], now: KnownCategories): { known: KnownCategories; ids: Map<number, string> } {
  const was = new Set(known.list.map((c) => c.id));
  const ids = new Map<number, string>();
  const own = new Set<string>();
  for (const c of now.list) {
    for (const sent of unanswered) {
      const r = sent.rows.find((x) => x.name === c.name && x.weight === c.weight && (x.id === c.id || (x.id === null && !was.has(c.id) && !ids.has(x.key))));
      if (!r) continue;
      own.add(c.id);
      if (r.id === null) ids.set(r.key, c.id);
      break;
    }
  }
  const is = new Map(now.list.map((c) => [c.id, c]));
  // One that's gone was removed here if a list was sent without it.
  const stays = known.list.filter((c) => is.has(c.id) || !unanswered.some((s) => !s.rows.some((r) => r.id === c.id)));
  return {
    known: {
      weighted: unanswered.some((s) => s.weighted === now.weighted) ? now.weighted : known.weighted,
      list: [...stays.map((c) => (own.has(c.id) ? is.get(c.id)! : c)), ...now.list.filter((c) => own.has(c.id) && !was.has(c.id))],
    },
    ids,
  };
}

/** The same list, whatever its items count. */
export const sameCategories = (a: KnownCategories, b: KnownCategories) =>
  JSON.stringify([a.weighted, a.list.map((c) => [c.id, c.name, c.weight])]) === JSON.stringify([b.weighted, b.list.map((c) => [c.id, c.name, c.weight])]);
