import { createBrowserClient } from "@supabase/ssr";
import { supabaseFetch } from "@/lib/supabase/busy";
import { getSupabaseEnv } from "@/lib/supabase/env";

/**
 * Supabase client for Client Components ("use client").
 * createBrowserClient returns a shared singleton in the browser and stores
 * the session in cookies so the server can read it too.
 */
export function createClient() {
  const { url, publishableKey } = getSupabaseEnv();
  // Realtime (the teacher's live view of a test) keeps its heartbeat in a
  // Web Worker (an inline script, nothing fetched), so a background tab's
  // throttled timers don't drop the connection.
  return createBrowserClient(url, publishableKey, { realtime: { worker: true }, global: { fetch: supabaseFetch } });
}
