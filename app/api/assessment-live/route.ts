import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// The teacher's live view of an assessment (app/ui/test-live.tsx) refreshes
// from here. A Route Handler, not a Server Action: those run one at a time
// per page, so a refresh would wait behind (and hold up) the teacher's
// buttons. It used to read straight from the browser; on the live site those
// browser calls were refused (401), so it reads on the server with the
// session cookie (docs/review/prod-fixes-dec21.md). The database checks the
// teacher.

export async function POST(request: NextRequest) {
  let body: { assessmentId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  if (typeof body.assessmentId !== "string" || !isUuid(body.assessmentId)) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_live", { p_assessment_id: body.assessmentId });
  if (error || !data) {
    return NextResponse.json({ error: "rejected" }, { status: error?.code === "42501" ? 403 : 400, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
