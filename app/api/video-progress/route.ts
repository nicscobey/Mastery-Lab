import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { isSomeoneElses } from "@/lib/whose-page";
import { createClient } from "@/lib/supabase/server";

// A student's place in a video and what they watched since the last save
// (docs/unit-videos-design.md: "Progress saves as they go"). A Route Handler
// rather than a Server Action so the page can send one with
// `fetch(..., { keepalive: true })` while it's closing. The database checks
// the student is in the period, the video is open, and how far they can
// really have got (save_video_progress).

export async function POST(request: NextRequest) {
  // JSON only: another site's form can't send it without the browser asking
  // first (a preflight this route never answers), so it can't post for a student.
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) {
    return NextResponse.json({ error: "invalid" }, { status: 415 });
  }
  let body: { me?: unknown; assignmentId?: unknown; position?: unknown; segments?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const { assignmentId, position, segments } = body;
  if (
    typeof assignmentId !== "string" ||
    !isUuid(assignmentId) ||
    typeof position !== "number" ||
    !Number.isFinite(position) ||
    !Array.isArray(segments) ||
    segments.length > 200 ||
    !segments.every((s) => Array.isArray(s) && s.length === 2 && s.every((n) => typeof n === "number" && Number.isFinite(n)))
  ) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  // The page checks who is signed in before it saves.
  // Pages opened before the check was added don't send `me`.
  if (body.me !== undefined && (await isSomeoneElses(body.me))) return NextResponse.json({ error: "someone-else" }, { status: 409 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_video_progress", {
    p_assignment_id: assignmentId,
    p_position: position,
    p_segments: segments,
  });
  if (error) {
    // 403: not theirs any more (removed, archived, closed): don't retry.
    return NextResponse.json({ error: "rejected" }, { status: error.code === "42501" ? 403 : 400 });
  }
  return NextResponse.json(data);
}
