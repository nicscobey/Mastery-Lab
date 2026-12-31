import { createClient } from "@supabase/supabase-js";
import { type NextRequest } from "next/server";
import { getLab, labPageHref } from "@/lib/labs/registry";
import { studentHandInPath, studentTestPath, studentVideoPath } from "@/lib/paths";
import { icalFeed, type FeedEvent } from "@/lib/student-home";
import { submitByOf } from "@/lib/submit-by";
import { getSupabaseEnv } from "@/lib/supabase/env";

// A student's private calendar feed (docs/due-days-design.md §5.5):
// /cal/<token>.ics. Calendar apps fetch it without signing in, so it calls
// public.calendar_feed as anon; the RPC hashes the token, finds a live link
// and returns only that student's events. An unknown or turned-off link is
// a 404. Never scores, proficiency or other students.

type Row = {
  kind: "quiz" | "test" | "practice" | "lab" | "video" | "handin";
  id: string;
  title: string | null;
  lab_id?: string | null;
  class: string;
  period: string | null;
  starts_at: string;
  ends_at: string | null;
  submit_by?: string | null;
};

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(request: NextRequest, ctx: RouteContext<"/cal/[token]">) {
  const { token: raw } = await ctx.params;
  const token = raw.replace(/\.ics$/, "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return notFound();

  const { url, publishableKey } = getSupabaseEnv();
  const supabase = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("calendar_feed", { p_token: token });
  if (error) return new Response("Try again later", { status: 503, headers: { "cache-control": "no-store" } });
  if (!data) return notFound();

  const origin = request.nextUrl.origin;
  const feed = data as { generated_at: string; events: Row[] };
  const events: FeedEvent[] = feed.events.map((e) => ({
    kind: e.kind,
    id: e.id,
    title: e.kind === "lab" ? (getLab(e.lab_id ?? "")?.name ?? "Lab") : (e.title ?? ""),
    className: e.class,
    period: e.period,
    startsAt: e.starts_at,
    endsAt: e.ends_at,
    submitBy: submitByOf(e.kind, e.submit_by),
    url:
      origin +
      (e.kind === "quiz" || e.kind === "test"
        ? studentTestPath(e.id)
        : e.kind === "practice"
          ? `/assignments/${e.id}`
          : e.kind === "video"
            ? studentVideoPath(e.id)
            : e.kind === "handin"
              ? studentHandInPath(e.id)
              : labPageHref(e.lab_id ?? "", e.id)),
  }));

  return new Response(icalFeed(events, feed.generated_at), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=900",
      "content-disposition": 'inline; filename="stemwise.ics"',
      "x-robots-tag": "noindex",
    },
  });
}
