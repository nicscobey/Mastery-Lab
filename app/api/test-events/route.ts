import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Browser-reported events during a test (left, returned, reference_opened,
// reference_closed, copy_blocked, page_modified, fullscreen_unavailable, file_opened,
// file_closed, panel_esc: Esc on our own panel closed full screen, and not_back:
// the 5-second return ran out). A Route Handler
// rather than a Server Action so the page can send one with
// `fetch(..., { keepalive: true })` while it's closing. The database checks
// ownership, the kind, the 2 KB detail limit and the 500-event cap.

const KINDS = new Set(["left", "returned", "reference_opened", "reference_closed", "copy_blocked", "page_modified", "fullscreen_unavailable", "not_back", "file_opened", "file_closed", "panel_esc"]);

export async function POST(request: NextRequest) {
  let body: { attemptId?: unknown; kind?: unknown; clientAt?: unknown; detail?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const { attemptId, kind, clientAt, detail } = body;
  if (
    typeof attemptId !== "string" ||
    !isUuid(attemptId) ||
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    (clientAt !== undefined && (typeof clientAt !== "string" || Number.isNaN(Date.parse(clientAt)))) ||
    (detail !== undefined && (typeof detail !== "object" || detail === null || Array.isArray(detail)))
  ) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_assessment_event", {
    p_attempt_id: attemptId,
    p_kind: kind,
    p_client_at: clientAt ?? null,
    p_detail: detail ?? {},
  });
  if (error) {
    return NextResponse.json({ error: "rejected" }, { status: error.code === "42501" ? 403 : 400 });
  }
  return NextResponse.json({ ok: true });
}
