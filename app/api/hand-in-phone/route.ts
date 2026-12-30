import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { isSomeoneElses } from "@/lib/whose-page";
import { createClient } from "@/lib/supabase/server";

// "Use your phone" on the student's computer (app/ui/hand-in/phone-panel.tsx)
// polls here: claim the photos the phone sent, drop one, or read whether the
// code is still live. A Route Handler, not a Server Action, so polling never
// holds up the page's own saves. It used to call the database from the
// browser; on the live site those browser calls were refused (401), so it
// runs on the server with the session cookie (docs/review/prod-fixes-dec21.md).
// The database checks that the hand-in is the student's.

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: NextRequest) {
  let body: { me?: unknown; action?: unknown; assignmentId?: unknown; id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  // The page checks who is signed in before it asks for photos.
  // Pages opened before the check was added don't send `me`.
  if (body.me !== undefined && (await isSomeoneElses(body.me))) return NextResponse.json({ error: "someone-else" }, { status: 409, headers: NO_STORE });
  const supabase = await createClient();
  if (body.action === "drop") {
    if (typeof body.id !== "string" || !isUuid(body.id)) return NextResponse.json({ error: "invalid" }, { status: 400 });
    const { error } = await supabase.rpc("drop_hand_in_phone_page", { p_id: body.id });
    return NextResponse.json({ ok: !error }, { status: error ? 400 : 200, headers: NO_STORE });
  }
  if (typeof body.assignmentId !== "string" || !isUuid(body.assignmentId)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (body.action === "claim") {
    const { data, error } = await supabase.rpc("claim_hand_in_phone_pages", { p_assignment_id: body.assignmentId });
    if (error) return NextResponse.json({ error: "rejected" }, { status: 400, headers: NO_STORE });
    return NextResponse.json(Array.isArray(data) ? data : [], { headers: NO_STORE });
  }
  if (body.action === "state") {
    const { data, error } = await supabase.rpc("hand_in_phone_state", { p_assignment_id: body.assignmentId });
    if (error) return NextResponse.json({ error: "rejected" }, { status: 400, headers: NO_STORE });
    return NextResponse.json(data ?? null, { headers: NO_STORE });
  }
  return NextResponse.json({ error: "invalid" }, { status: 400 });
}
