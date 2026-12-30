import { createClient } from "@/lib/supabase/server";

/** What a save or a start says when the check below refuses. */
export const SOMEONE_ELSE = "Someone else is signed in now.";

/**
 * A page checks who is signed in before it saves or starts: it sends whose
 * page it is (`me`), and this compares that with who is signed in. `me` is
 * only ever compared, never used to save. Signed out: false, and the save
 * itself refuses.
 */
export async function isSomeoneElses(me: unknown): Promise<boolean> {
  const { data } = await (await createClient()).auth.getClaims();
  const sub = data?.claims?.sub;
  return Boolean(sub) && sub !== me;
}
