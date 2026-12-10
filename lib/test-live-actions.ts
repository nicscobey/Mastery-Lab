"use server";

import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// The live view (docs/redesign-phase-8-plan.md §8b): its full state (first
// load, the 20-second refresh, after a reconnect) and "lost connection".
// The database checks that the caller teaches the period.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** get_assessment_live's JSON (lib/test-live.ts toLiveState types it). */
export async function loadLiveState(testId: string): Promise<Result<Record<string, unknown>>> {
  if (!isUuid(testId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_live", { p_assessment_id: testId });
  if (error || !data) return { ok: false, error: error ? explain(error) : "Something went wrong." };
  return { ok: true, value: data as Record<string, unknown> };
}

/** After 45 seconds without a sign of life. Written once per silence (the database decides). */
export async function recordConnectionLost(attemptId: string): Promise<Result<boolean>> {
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_connection_lost", { p_attempt_id: attemptId });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: Boolean(data) };
}
