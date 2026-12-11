import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { readSchoolCalendar } from "@/lib/school-calendar-feed";
import { getSupabaseEnv } from "@/lib/supabase/env";

// The daily school calendar sync (docs/due-days-design.md §2.7), called by
// Vercel Cron once a day (vercel.json). There's no signed-in user, so it
// calls the anon RPCs with CALENDAR_SYNC_KEY; the database keeps only the
// key's hash and refuses without it. For each Google calendar of this school
// year it reads the public feed and stores it; a failure is recorded and the
// last good days stay in use.
//
// CRON_SECRET (sent by Vercel Cron) is required here, unlike keep-alive:
// without it anyone could make STEMwise fetch every school's calendar.

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const key = process.env.CALENDAR_SYNC_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503, headers: { "cache-control": "no-store" } });

  const { url, publishableKey } = getSupabaseEnv();
  const supabase = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("calendars_to_sync", { p_key: key });
  if (error) return NextResponse.json({ ok: false }, { status: 502, headers: { "cache-control": "no-store" } });

  let synced = 0;
  let failed = 0;
  for (const cal of (data ?? []) as { id: string; google_calendar_id: string; school_year: string; day_titles: string[] | null }[]) {
    const feed = await readSchoolCalendar(cal.google_calendar_id, cal.school_year, cal.day_titles ?? []);
    if (!feed.ok) {
      failed += 1;
      await supabase.rpc("record_school_calendar_sync_error_by_key", { p_key: key, p_calendar_id: cal.id, p_error: feed.error });
      continue;
    }
    const r = await supabase.rpc("sync_school_calendar_by_key", {
      p_key: key,
      p_calendar_id: cal.id,
      p_events: feed.feed.events,
      p_time_zone: feed.feed.timeZone,
    });
    if (r.error) failed += 1;
    else synced += 1;
  }
  // Counts only: no calendar IDs or school names in the response or logs.
  return NextResponse.json({ ok: true, synced, failed }, { headers: { "cache-control": "no-store" } });
}
