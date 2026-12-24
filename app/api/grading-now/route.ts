import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// A teacher closed the page they were grading on (app/ui/grading-now.tsx), so
// nobody has that student's work open now. A Route Handler, so the page can
// send it while it's closing. The database checks who is asking.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { activityId?: unknown } | null;
  if (typeof body?.activityId !== "string" || !isUuid(body.activityId)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { error } = await (await createClient()).rpc("grading_open", { p_activity_id: body.activityId, p_student_id: null });
  return error ? NextResponse.json({ error: "rejected" }, { status: 403 }) : NextResponse.json({ ok: true });
}
