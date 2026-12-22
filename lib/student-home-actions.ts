"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// The student's Home (docs/due-days-design.md §5): hiding past-due items and
// the private calendar link. The RPCs check the role, that each item is the
// student's own and past due, and keep only the link's hash.

type Kind = "practice" | "lab" | "video" | "handin";
export type HomeActionResult = { error?: string; ok?: boolean };

const isKind = (k: unknown): k is Kind => k === "practice" || k === "lab" || k === "video" || k === "handin";

/** Hide, or Hide all: items that aren't past due any more are skipped. */
export async function hidePastDue(items: { kind: Kind; id: string }[]): Promise<HomeActionResult> {
  if (!Array.isArray(items) || items.length === 0 || items.length > 200) return { error: RELOAD };
  if (!items.every((i) => isKind(i?.kind) && isUuid(i?.id))) return { error: RELOAD };
  const supabase = await createClient();
  for (const kind of ["practice", "lab", "video", "handin"] as const) {
    const ids = items.filter((i) => i.kind === kind).map((i) => i.id);
    if (ids.length === 0) continue;
    const { error } = await supabase.rpc("hide_past_due_items", { p_kind: kind, p_item_ids: ids });
    if (error) return { error: explain(error) };
  }
  revalidatePath("/");
  return { ok: true };
}

/** "Show on Home". */
export async function showOnHome(kind: Kind, id: string): Promise<HomeActionResult> {
  if (!isKind(kind) || !isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("show_hidden_item", { p_kind: kind, p_item_id: id });
  if (error) return { error: explain(error) };
  revalidatePath("/");
  return { ok: true };
}

/** A new calendar link (the old one stops working). The token is only ever returned here. */
export async function makeCalendarLink(): Promise<{ error?: string; token?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("make_calendar_feed");
  if (error || typeof data !== "string") return { error: error ? explain(error) : "Could not make a link." };
  revalidatePath("/");
  return { token: data };
}

/** "Turn off calendar link". */
export async function turnOffCalendarLink(): Promise<HomeActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("turn_off_calendar_feed");
  if (error) return { error: explain(error) };
  revalidatePath("/");
  return { ok: true };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The calendar's no-school weekdays between two local days ("2026-12-14"),
 * from the school calendars of the student's teachers. A read, not a change:
 * if it fails the calendar just shows no shading.
 */
export async function noSchoolDays(from: string, to: string): Promise<{ days?: string[]; error?: string }> {
  if (!DAY.test(from) || !DAY.test(to)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_no_school_days", { p_from: from, p_to: to });
  if (error) return { error: explain(error) };
  return { days: ((data ?? []) as { day: string }[]).map((r) => String(r.day)) };
}
