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
type Query<T> = { range(from: number, to: number): PromiseLike<Answer<T>> };
/** Everything, or the first error and no rows: never part of a list. */
export type Rows<T> = { data: T[]; error: null } | { data: null; error: NonNullable<unknown> };

/** Every row of a query. `query` makes a fresh, ordered query each time it's called. */
export async function allRows<T>(query: () => Query<T>): Promise<Rows<T>> {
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
export async function rowsFor<T>(ids: Iterable<string>, query: (ids: string[]) => Query<T>): Promise<Rows<T>> {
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
