import type { SupabaseClient } from "@supabase/supabase-js";

// "Try again" after a dropped connection (app/ui/use-action-state.ts): the
// first try may have gone through, with only its answer lost. A form that
// makes something looks for what the first try made before it makes a second.
//
// It has to be that very thing. One made before the first try, or with
// anything different in it, is another thing with the same name: taking it
// for this one would lose what was typed. When in doubt, it's made.

/** On a form that sends exactly what it already sent once without an answer: how long ago it first did, in ms. */
export const SENT_BEFORE = "_sentBefore";

/** Room for a page and a server that don't count time quite alike. */
const SLACK = 10_000;

/** The time a first try `ago` ms back can have made something from, or null: there was none. */
export function madeSince(ago: unknown): string | null {
  const ms = typeof ago === "string" && ago !== "" ? Number(ago) : ago;
  return typeof ms === "number" && Number.isFinite(ms) && ms >= 0 ? new Date(Date.now() - Math.min(ms, 86_400_000) - SLACK).toISOString() : null;
}

export const sentBefore = (formData: FormData) => madeSince(formData.get(SENT_BEFORE));

type Db = Pick<SupabaseClient, "from">;

/** What was made since then with exactly these values, newest first. `at`: the column with the time it was made. */
export async function madeWith(db: Db, table: string, values: Record<string, string | null>, since: string, at = "created_at"): Promise<string[]> {
  let query = db.from(table).select("id").gte(at, since);
  for (const [column, value] of Object.entries(values)) query = value === null ? query.is(column, null) : query.eq(column, value);
  const { data } = await query.order(at, { ascending: false }).limit(20);
  return (data ?? []).map((r) => r.id as string);
}
