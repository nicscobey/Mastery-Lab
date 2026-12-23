import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/classes";
import { viewTarget } from "@/lib/student-view";
import { leaveStudentView, openStudentView, resetTestStudents, studentViewWork, switchStudentViewPeriod } from "@/lib/student-view-open";

// Student view's buttons (docs/student-view-design.md): open, switch, work
// (what Reset would clear), reset and leave. A Route Handler rather than
// Server Actions: an action that changes who is signed in draws the page
// again as the other person, and the teacher's page must stay as it is.

export async function POST(request: NextRequest) {
  // JSON only: another site's form can't send it without the browser asking first (a preflight this route never answers).
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) {
    return NextResponse.json({ error: "Reload the page, then try again." }, { status: 415 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string) : "");
  switch (body?.do) {
    case "open": {
      const target = viewTarget(text("path"), text("search"));
      return reply(target ? await openStudentView(target, text("path") + text("search")) : { error: "Student view didn't open. Try again." });
    }
    case "switch":
      return reply(await switchStudentViewPeriod(text("periodId")));
    case "work":
      return reply(await studentViewWork());
    case "reset": {
      const ids = Array.isArray(body.periodIds) ? body.periodIds.filter((x): x is string => typeof x === "string" && isUuid(x)) : [];
      return reply(await resetTestStudents(ids));
    }
    case "leave":
      return reply(await leaveStudentView());
    default:
      return NextResponse.json({ error: "Reload the page, then try again." }, { status: 400 });
  }
}

const reply = (result: object) => NextResponse.json(result, { headers: { "cache-control": "private, no-store" } });
