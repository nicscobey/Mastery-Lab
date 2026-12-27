import type { SupabaseClient } from "@supabase/supabase-js";

// "Try again" after a dropped connection (app/ui/use-action-state.ts): the
// first try may have gone through, with only its answer lost. A form that
// makes something looks for what the first try made before it makes a second.

/** On a form that sends exactly what it already sent once without an answer. */
export const SENT_BEFORE = "_sentBefore";

export const sentBefore = (formData: FormData) => formData.get(SENT_BEFORE) === "1";

/** What a first try could have made: anything older is another thing that happens to look the same. */
export const justNow = () => new Date(Date.now() - 15 * 60_000).toISOString();

type Db = Pick<SupabaseClient, "from">;

/** The newest row made just now with these values, or null. `at`: the column with the time it was made. */
export async function madeBefore(db: Db, table: string, values: Record<string, string>, at = "created_at"): Promise<string | null> {
  const { data } = await db.from(table).select("id").match(values).gte(at, justNow()).order(at, { ascending: false }).limit(1).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}
