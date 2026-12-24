"use server";

import { requireUser } from "@/lib/auth";
import { RELOAD, explain } from "@/lib/db-errors";
import { isNewsKind, type NewsKind } from "@/lib/news";
import { getNewsState } from "@/lib/news-data";
import { createClient } from "@/lib/supabase/server";

/** News settings: one kind on or off. The others stay as they are. */
export async function setNewsKind(kind: NewsKind, on: boolean): Promise<{ error?: string }> {
  await requireUser();
  if (!isNewsKind(kind) || typeof on !== "boolean") return { error: RELOAD };
  const { off } = await getNewsState();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_news_choices", { p_off: on ? off.filter((k) => k !== kind) : [...new Set([...off, kind])] });
  return error ? { error: explain(error) } : {};
}
