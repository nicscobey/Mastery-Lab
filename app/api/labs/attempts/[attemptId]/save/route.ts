import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { explain, SIGNED_OUT } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Saves a lab attempt's progress (docs/lab-attempts-design.md §4): new
// events, the results table, the answers so far and the bench to resume
// from. A Route Handler rather than a Server Action so the lab can save with
// `fetch(..., { keepalive: true })` while the page is closing. The database
// checks ownership, the revision, and that the events continue with no gaps.

const MAX_BODY = 96 * 1024;

export async function POST(request: NextRequest, ctx: RouteContext<"/api/labs/attempts/[attemptId]/save">) {
  const { attemptId } = await ctx.params;
  const text = await request.text();
  if (!isUuid(attemptId) || text.length > MAX_BODY) return NextResponse.json({ error: "invalid" }, { status: 400 });
  let body: { revision?: unknown; tabId?: unknown; events?: unknown; trials?: unknown; answers?: unknown; resume?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const { revision, tabId, events, trials, answers, resume } = body;
  const isObject = (x: unknown) => typeof x === "object" && x !== null && !Array.isArray(x);
  if (
    !Number.isInteger(revision) ||
    typeof tabId !== "string" ||
    !isUuid(tabId) ||
    !Array.isArray(events) ||
    !Array.isArray(trials) ||
    !isObject(answers) ||
    !isObject(resume)
  ) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_lab_progress", {
    p_attempt_id: attemptId,
    p_revision: revision,
    p_tab_id: tabId,
    p_events: events,
    p_trials: trials,
    p_answers: answers,
    p_resume_state: resume,
  });
  if (error) {
    // Their sign-in was ended (an admin can): the lab asks them to sign in again.
    if (explain(error) === SIGNED_OUT) return NextResponse.json({ error: "signed-out" }, { status: 401 });
    // 409: open in another tab, or already handed in. The lab stops saving and says so.
    const status = error.code === "42501" ? 403 : error.code === "55000" ? 409 : 400;
    const reason = error.message?.includes("open somewhere else") ? "elsewhere" : error.code === "55000" ? "ended" : "rejected";
    return NextResponse.json({ error: reason }, { status });
  }
  return NextResponse.json(data);
}
