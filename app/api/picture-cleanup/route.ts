import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { runFileCleanup } from "@/lib/file-cleanup";
import { getSupabaseEnv } from "@/lib/supabase/env";

// The daily cleanup of unused pictures and files (docs/review/picture-cleanup.md),
// called by Vercel Cron once a day (vercel.json). There's no signed-in user:
// it calls the anon RPCs with the server's job key (CALENDAR_SYNC_KEY, the
// school calendar sync's; the database keeps only its hash and refuses
// without it), and removes files through Supabase Storage, which lets anon
// remove only the files the database just claimed and still finds unused.
//
// CRON_SECRET (sent by Vercel Cron) is required, as for the calendar sync.
// ?teacher=<id> limits a run to one teacher (the browser tests use it).

export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const key = process.env.CALENDAR_SYNC_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503, headers: { "cache-control": "no-store" } });
  const teacher = request.nextUrl.searchParams.get("teacher");
  if (teacher !== null && !UUID.test(teacher)) return NextResponse.json({ ok: false }, { status: 400, headers: { "cache-control": "no-store" } });

  const { url, publishableKey } = getSupabaseEnv();
  const supabase = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await runFileCleanup(supabase, key, teacher);
  // Counts only: no file names or teacher ids in the response or logs.
  if (!result.ok) return NextResponse.json({ ok: false, step: result.step }, { status: 502, headers: { "cache-control": "no-store" } });
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
