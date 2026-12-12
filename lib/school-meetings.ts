import { createClient } from "@/lib/supabase/server";

// A period's class meetings from its school calendar and bell times, for
// quick fill on the assessment and practice pages
// (docs/one-page-builder-design.md §5.1; docs/due-days-design.md §2.4).
// Read as the signed-in teacher; used by the server actions only.

export type Meeting = { meetsOn: string; startsAt: string; endsAt: string; provisional: boolean; dayTitle: string | null };

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
export const nextDate = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** The period's class on `date`, or its next one after it (null: none this school year). */
export async function meetingOn(supabase: Supabase, classId: string, date: string): Promise<Meeting | null> {
  const { data, error } = await supabase.rpc("period_meeting", { p_class_id: classId, p_date: date });
  if (error) throw new Error("Could not read the school calendar.");
  const m = (data as { meets_on: string; starts_at: string; ends_at: string; provisional: boolean; day_title: string | null }[] | null)?.[0];
  return m
    ? { meetsOn: m.meets_on, startsAt: new Date(m.starts_at).toISOString(), endsAt: new Date(m.ends_at).toISOString(), provisional: m.provisional, dayTitle: m.day_title }
    : null;
}

/** Each period's school zone, or null when it isn't linked to a school period. */
export async function zonesOf(supabase: Supabase, periodIds: string[]): Promise<Map<string, string | null>> {
  const { data, error } = await supabase
    .from("classes")
    .select("id, school_period_id, school_periods(school_calendars(time_zone))")
    .in("id", periodIds);
  if (error) throw new Error("Could not read the periods.");
  const out = new Map<string, string | null>();
  for (const row of data ?? []) {
    const sp = row.school_periods as unknown as { school_calendars: { time_zone: string } | null } | null;
    out.set(row.id as string, row.school_period_id ? (sp?.school_calendars?.time_zone ?? null) : null);
  }
  return out;
}
