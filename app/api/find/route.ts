import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { findInside, getFindIndex, getFindQuestions } from "@/lib/find-data";

// The Find box and Materials ask here (docs/materials-design.md §3). A Route
// Handler, not Server Actions: those run one at a time per page, so typing
// would hold up the page's own buttons. Reads only, as the signed-in teacher.
//   ?class=          what the box knows as it opens (no class: every class)
//   ?class=&q=       words inside things
//   ?class=&questions=1  every question in the class

const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "signed-out" }, { status: 401, ...noStore });
  if (!user.isTeacher) return NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
  const params = request.nextUrl.searchParams;
  const courseId = params.get("class");
  const q = params.get("q");
  if ((courseId !== null && !isUuid(courseId)) || (q !== null && q.length > 200)) return NextResponse.json({ error: "invalid" }, { status: 400, ...noStore });
  try {
    if (courseId !== null) {
      const access = await getClassAccess(courseId);
      if (!access) return NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
      if (params.has("questions")) return NextResponse.json({ questions: (await getFindQuestions(access, courseId)) ?? [] }, noStore);
    }
    if (q !== null) return NextResponse.json(await findInside(q, courseId, user.id), noStore);
    const index = await getFindIndex(user.id, courseId);
    return index ? NextResponse.json(index, noStore) : NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
  } catch (e) { console.error("TMP2", e);
    return NextResponse.json({ error: "failed" }, { status: 503, ...noStore });
  }
}
