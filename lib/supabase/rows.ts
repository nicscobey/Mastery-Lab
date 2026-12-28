// Reading long lists in full.
//
// Two limits cut a long list short, one of them without a word:
// - the database hands out at most 1,000 rows per request and says nothing
//   about the rest, so a count or a grid is quietly wrong;
// - a request that names more than about 200 ids is refused ("URI too long"),
//   so the whole page fails.
//
// Use allRows for a list that can pass 1,000 rows, and rowsFor for a list
// asked for by ids. Both answer like a normal query ({ data, error }), and a
// short list still costs one request. Always order by something unique: pages
// of an unordered list can repeat rows and miss others.

/** The most rows the database returns in one request. */
export const PAGE_ROWS = 1000;
/** Ids named in one request: 100 ids are about 3,700 characters. */
export const IDS_PER_REQUEST = 100;
/** Requests in flight at once, for one list. */
const AT_ONCE = 4;

type Answer<T> = { data: T[] | null; error: unknown };
/** A query allRows can page through. */
export type RowQuery<T> = { range(from: number, to: number): PromiseLike<Answer<T>> };
/** Everything, or the first error and no rows: never part of a list. */
export type Rows<T> = { data: T[]; error: null } | { data: null; error: NonNullable<unknown> };

/** Every row of a query. `query` makes a fresh, ordered query each time it's called. */
export async function allRows<T>(query: () => RowQuery<T>): Promise<Rows<T>> {
  const page = (n: number) => query().range(n * PAGE_ROWS, (n + 1) * PAGE_ROWS - 1);
  const rows: T[] = [];
  // Most lists fit in the first page; only a full one is worth asking ahead for.
  for (let next = 0, ahead = 1; ; ) {
    const pages = await Promise.all(Array.from({ length: ahead }, (_, i) => page(next + i)));
    for (const { data, error } of pages) {
      if (error) return { data: null, error };
      rows.push(...(data ?? []));
      if ((data ?? []).length < PAGE_ROWS) return { data: rows, error: null };
    }
    next += ahead;
    ahead = AT_ONCE;
  }
}

/** Every row for a list of ids, however long. The rows come back grouped by request, so sort them if order matters. */
export async function rowsFor<T>(ids: Iterable<string>, query: (ids: string[]) => RowQuery<T>): Promise<Rows<T>> {
  const all = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let i = 0; i < all.length; i += IDS_PER_REQUEST) chunks.push(all.slice(i, i + IDS_PER_REQUEST));
  const rows: T[] = [];
  for (let i = 0; i < chunks.length; i += AT_ONCE) {
    const answers = await Promise.all(chunks.slice(i, i + AT_ONCE).map((c) => allRows(() => query(c))));
    for (const a of answers) {
      if (a.error !== null) return { data: null, error: a.error };
      rows.push(...a.data);
    }
  }
  return { data: rows, error: null };
}

/** Past this many items, a class's grades are asked for one period at a time. */
const ITEMS_IN_ONE_LIST = 20;

/**
 * Every row of a list with one row per student and assigned item (Grades).
 * The database works out the whole list again for each 1,000 rows it hands
 * out, so a big class is asked for by period: each row is then worked out
 * about once. `items` is how many are assigned, counting each period. The rows
 * come back in the order of `itemId` either way (an item is in one period).
 */
export async function rowsByPeriod<T>(periodIds: string[], items: number, itemId: keyof T, query: (periodIds: string[]) => RowQuery<T>): Promise<Rows<T>> {
  if (items <= ITEMS_IN_ONE_LIST) return allRows(() => query(periodIds));
  const rows: T[] = [];
  for (let i = 0; i < periodIds.length; i += 2) {
    const answers = await Promise.all(periodIds.slice(i, i + 2).map((id) => allRows(() => query([id]))));
    for (const a of answers) {
      if (a.error !== null) return { data: null, error: a.error };
      rows.push(...a.data);
    }
  }
  const id = (row: T) => String(row[itemId]);
  rows.sort((a, b) => (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0));
  return { data: rows, error: null };
}

/**
 * Runs jobs at most `n` at a time. For a page's heaviest reads: each one that
 * runs at the same moment needs its own share of the database's memory, and
 * a small database that runs out of it stalls for everyone.
 */
export function atMost(n: number) {
  let free = n;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => PromiseLike<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}
