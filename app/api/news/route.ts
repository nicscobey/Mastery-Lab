import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { zoneOr } from "@/lib/news";
import { getNews } from "@/lib/news-data";
import { asOnePage, createClient } from "@/lib/supabase/server";

// The News list (app/ui/news). A Route Handler, not Server Actions: those run
// one at a time per page, so a refresh would wait behind, and hold up, the
// page's own buttons. The database checks whose lines these are.

const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "signed-out" }, { status: 401, ...noStore });
  try {
    return NextResponse.json(await asOnePage(() => getNews(user, zoneOr(request.nextUrl.searchParams.get("tz")))), noStore);
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 503, ...noStore });
  }
}

/** One line opened ({ open: key }), or "Mark all as read" ({ all: true }). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { open?: unknown; all?: unknown } | null;
  const key = typeof body?.open === "string" && body.open.length > 0 && body.open.length <= 200 ? body.open : null;
  if (!key && body?.all !== true) return NextResponse.json({ error: "invalid" }, { status: 400, ...noStore });
  const supabase = await createClient();
  const { error } = key ? await supabase.rpc("open_news", { p_key: key }) : await supabase.rpc("read_all_news");
  if (error) return NextResponse.json({ error: "rejected" }, { status: error.code === "42501" ? 403 : 400, ...noStore });
  return NextResponse.json({ ok: true }, noStore);
}
