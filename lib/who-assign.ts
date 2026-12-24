import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { WorkKind } from "@/lib/unassign-actions";
import { cleanOtherDates, cleanWho, EVERYONE, type OtherDates, type Who } from "@/lib/who";

// Who gets it and different dates for some, as part of assigning a period
// (docs/some-students-design.md §3): the choice is told to the database just
// before the assignment is made, so the work is never everyone's in between.

type Client = Awaited<ReturnType<typeof createClient>>;
/** What the planner sends with each period; both left out: everyone, on the period's dates. */
export type PeriodWho = { who?: Who; others?: OtherDates[] };

/** Cleaned, or null when it can't be right. */
export function checkPeriodWho(row: PeriodWho): { who: Who; others: OtherDates[] } | null {
  const who = row.who === undefined ? EVERYONE : cleanWho(row.who, isUuid);
  if (!who || (row.others !== undefined && (!Array.isArray(row.others) || row.others.length > 40))) return null;
  const others = (row.others ?? []).map((d) => cleanOtherDates(d, isUuid));
  return others.every((d) => d !== null) ? { who, others: others as OtherDates[] } : null;
}

/** Assigns one period with `assign`, to these students and dates. Its id, and a sentence for anything that didn't work. */
export async function assignTo(
  supabase: Client,
  kind: WorkKind,
  itemId: string,
  periodId: string,
  { who, others }: { who: Who; others: OtherDates[] },
  assign: () => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>,
): Promise<{ id: string | null; error: { code?: string; message: string } | null; datesError: string | null }> {
  const choose = (w: Who) => supabase.rpc("choose_who_next", { p_item_id: itemId, p_class_id: periodId, p_mode: w.mode, p_students: w.ids, p_group_id: w.groupId });
  if (who.mode !== "all") {
    const { error } = await choose(who);
    if (error) return { id: null, error, datesError: null };
  }
  const { data, error } = await assign();
  if (error || typeof data !== "string") {
    // Not left waiting for the next time.
    if (who.mode !== "all") await choose(EVERYONE);
    return { id: null, error, datesError: null };
  }
  for (const d of others) {
    const { error: problem } = await supabase.rpc("set_dates_for_students", {
      p_kind: kind,
      p_assignment_id: data,
      p_students: d.ids,
      p_opens_at: d.opensAt,
      p_due_at: d.dueAt,
      p_locks_at: d.locksAt,
    });
    if (problem) return { id: data, error: null, datesError: `It's assigned, but the different dates weren't saved: ${explain(problem)}` };
  }
  return { id: data, error: null, datesError: null };
}
