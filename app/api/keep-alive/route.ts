import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/env";

// Daily keep-alive for the free Supabase plan, which pauses projects after a
// week of low activity. Vercel Cron calls this once a day (vercel.json); it
// makes one real database request: public.keep_alive(), the only function
// signed-out (`anon`) requests may call. It reads and writes nothing.
//
// If CRON_SECRET is set in Vercel, Vercel Cron sends it as a bearer token and
// any other caller is refused. Unset, anyone can trigger the (harmless) ping.

export async function GET(request: NextRequest) {
  // Reading the request first also keeps this handler from being prerendered.
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { url, publishableKey } = getSupabaseEnv();
  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("keep_alive");
  if (error || data !== true) {
    // No error details in the response; Vercel's logs show the status.
    return NextResponse.json({ ok: false }, { status: 502, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
