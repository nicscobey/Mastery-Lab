import { unstable_rethrow } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { readSkillQuestions } from "@/lib/skill-questions";
import { createClient } from "@/lib/supabase/server";

// A skill's questions, for "Pick from a skill" and "Random from a skill" on an
// assessment: ?class=&skill=. A Route Handler, not a Server Action: those run
// one at a time per page, so a slow list would hold up saving. Reads only, as
// the signed-in teacher.

const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "signed-out" }, { status: 401, ...noStore });
    const courseId = request.nextUrl.searchParams.get("class");
    const skillId = request.nextUrl.searchParams.get("skill");
    if (!user.isTeacher || !courseId || !skillId || !isUuid(courseId) || !isUuid(skillId) || !(await getClassAccess(courseId))?.canEdit) {
      return NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
    }
    const questions = await readSkillQuestions(await createClient(), courseId, skillId);
    return questions ? NextResponse.json({ questions }, noStore) : NextResponse.json({ error: "failed" }, { status: 503, ...noStore });
  } catch (e) {
    unstable_rethrow(e);
    return NextResponse.json({ error: "failed" }, { status: 503, ...noStore });
  }
}
