import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Browser-reported practice events (left, returned, copy_blocked,
// page_modified, fullscreen_unavailable). A Route Handler rather than a
// Server Action so the page can send one with `fetch(..., { keepalive: true })`
// while it's closing. The database checks ownership, the kind, the cap, and
// voids the card when a 'left' names the card on screen.

const KINDS = new Set(["left", "returned", "copy_blocked", "page_modified", "fullscreen_unavailable"]);

export async function POST(request: NextRequest) {
  let body: { attemptId?: unknown; kind?: unknown; itemId?: unknown; detail?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const { attemptId, kind, itemId, detail } = body;
  if (
    typeof attemptId !== "string" ||
    !isUuid(attemptId) ||
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    (itemId !== null && itemId !== undefined && (typeof itemId !== "string" || !isUuid(itemId))) ||
    (detail !== undefined && (typeof detail !== "object" || detail === null || Array.isArray(detail)))
  ) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_practice_event", {
    p_attempt_id: attemptId,
    p_kind: kind,
    p_attempt_item_id: itemId ?? null,
    p_detail: detail ?? {},
  });
  if (error) {
    return NextResponse.json({ error: "rejected" }, { status: error.code === "42501" ? 403 : 400 });
  }
  return NextResponse.json(data);
}
