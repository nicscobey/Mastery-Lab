import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// What the signed-in person dismissed from Home (public.home_dismissals).

export type HomeDismissal = {
  id: string;
  kind: "help" | "check" | "grading" | "score" | "practice" | "observed" | "newclass";
  key: string;
  shown: Record<string, unknown>;
  at: string;
};

export const getHomeDismissals = cache(async (): Promise<HomeDismissal[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("home_dismissals").select("id, kind, item_key, shown, dismissed_at").order("dismissed_at", { ascending: false }).limit(1000);
  if (error) throw new Error("Could not load your Home.");
  return (data ?? []).map((d) => ({ id: d.id as string, kind: d.kind as HomeDismissal["kind"], key: d.item_key as string, shown: (d.shown ?? {}) as Record<string, unknown>, at: d.dismissed_at as string }));
});

/** Dismissed, with nothing newer than that since. */
export function stillDismissed(dismissals: HomeDismissal[], kind: HomeDismissal["kind"], key: string, latest: string | null): boolean {
  const d = dismissals.find((x) => x.kind === kind && x.key === key);
  return Boolean(d) && (latest === null || Date.parse(latest) <= Date.parse(d!.at));
}
