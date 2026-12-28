import { cookies } from "next/headers";
import { isUuid } from "@/lib/classes";
import { labPageHref } from "@/lib/labs/registry";
import {
  classGradesPath,
  classPath,
  classSyllabusPath,
  classWorkPath,
  studentHandInPath,
  studentResourcePath,
  studentTestPath,
  studentVideoPath,
} from "@/lib/paths";
import { safePath, VIEW_COOKIE, viewFrom, writeView, type TestStudentWork, type ViewTarget } from "@/lib/student-view";
import { endStudentView } from "@/lib/student-view-server";
import { unitVisibility } from "@/lib/visibility";
import { createTeacherClient, createTestStudentClient } from "@/lib/supabase/server";

// Opening, resetting and leaving student view (docs/student-view-design.md).
// Called by app/api/student-view. These run as the teacher, whose own sign-in
// stays beside the Test student's; the database checks that each period is theirs.

type Failed = { error: string };
const NOT_OPEN = "Student view didn't open. Try again.";
const NOT_CLEARED = "Nothing was cleared. Try again.";
/** Storage removes this many files a request. */
const FILES_AT_ONCE = 100;

/** Where each kind of item is given to a period. */
const GIVEN = {
  practice: ["assignments", "review_id"],
  tests: ["assessment_assignments", "assessment_id"],
  labs: ["lab_assignments", "activity_id"],
  videos: ["video_assignments", "video_id"],
  "hand-ins": ["hand_in_assignments", "hand_in_id"],
} as const;

/** The periods an item is in, so an item only Period 3 has opens there. Empty: any period will do. */
async function periodsWith(teacher: Awaited<ReturnType<typeof createTeacherClient>>, target: ViewTarget): Promise<Set<string>> {
  if (!target.itemId || !(target.page in GIVEN)) return new Set();
  const [table, item] = GIVEN[target.page as keyof typeof GIVEN];
  const { data } = await teacher.from(table).select("class_id").eq(item, target.itemId).is("archived_at", null);
  return new Set((data ?? []).map((r) => r.class_id as string));
}

/** The item's column in activities. */
const ITEM = { practice: "review_id", tests: "assessment_id", labs: "id", videos: "video_id", "hand-ins": "hand_in_id", resources: "resource_id" } as const;

/** Why no student can open the item: its unit isn't shown to them. Null: that isn't in the way. */
async function unitNotShown(teacher: Awaited<ReturnType<typeof createTeacherClient>>, target: ViewTarget): Promise<string | null> {
  if (!target.itemId || !(target.page in ITEM)) return null;
  const { data } = await teacher.from("activities").select("units(title, hidden, shows_at)").eq("course_id", target.courseId).eq(ITEM[target.page as keyof typeof ITEM], target.itemId).limit(1).maybeSingle();
  const unit = data?.units as unknown as { title: string; hidden: boolean; shows_at: string | null } | null | undefined;
  if (!unit) return null;
  const state = unitVisibility({ hidden: unit.hidden, showsAt: unit.shows_at }, new Date());
  if (state === "shown") return null;
  return state === "hidden" ? `Students can’t see this: its unit, “${unit.title}”, is hidden. Show the unit first.` : `Students can’t see this yet: its unit, “${unit.title}”, shows on a later date.`;
}

type TestClient = Awaited<ReturnType<typeof createTestStudentClient>>;

/** The student's page for what the teacher was looking at; its Unit work when students can't open that (a draft, or not in this period). */
async function studentPage(supabase: TestClient, target: ViewTarget, periodId: string): Promise<string> {
  const { courseId, page, itemId } = target;
  if (page === "grades") return classGradesPath(courseId);
  if (page === "syllabus") return classSyllabusPath(courseId);
  if (page === "work") return classWorkPath(courseId);
  if (page === "class" || !itemId) return classPath(courseId);
  const inPeriod = async (table: string, id: string, item: string, extra = "") => {
    const { data } = await supabase.from(table).select(`id:${id}${extra}`).eq(item, itemId).eq("class_id", periodId).limit(1).maybeSingle();
    return data as unknown as { id: string; lab_id?: string } | null;
  };
  switch (page) {
    case "practice": {
      const row = await inPeriod("assignments", "id", "review_id");
      return row ? `/assignments/${row.id}` : classWorkPath(courseId);
    }
    case "tests": {
      const row = await inPeriod("my_tests", "assessment_assignment_id", "assessment_id");
      return row ? studentTestPath(row.id) : classWorkPath(courseId);
    }
    case "labs": {
      const row = await inPeriod("my_lab_assignments", "lab_assignment_id", "activity_id", ", lab_id");
      return row?.lab_id ? labPageHref(row.lab_id, row.id) : classWorkPath(courseId);
    }
    case "videos": {
      const row = await inPeriod("my_video_assignments", "video_assignment_id", "video_id");
      return row ? studentVideoPath(row.id) : classWorkPath(courseId);
    }
    case "hand-ins": {
      const row = await inPeriod("my_hand_ins", "hand_in_assignment_id", "hand_in_id");
      return row ? studentHandInPath(row.id) : classWorkPath(courseId);
    }
    case "resources": {
      const { data } = await supabase.from("resources").select("id").eq("id", itemId).maybeSingle();
      return data ? studentResourcePath(itemId) : classWorkPath(courseId);
    }
  }
}

/** Opens student view, or moves it to another period. The browser then loads `to`. */
export async function openStudentView(target: ViewTarget, back: string): Promise<{ to: string } | Failed> {
  if (!isUuid(target.courseId) || (target.periodId && !isUuid(target.periodId)) || (target.itemId && !isUuid(target.itemId))) return { error: NOT_OPEN };
  const teacher = await createTeacherClient();
  const { data: rows, error } = await teacher
    .from("classes")
    .select("id, name, section")
    .eq("course_id", target.courseId)
    .is("archived_at", null)
    .order("section")
    .order("id");
  if (error) return { error: NOT_OPEN };
  const periods = (rows ?? [])
    .map((p) => ({ id: p.id as string, label: ((p.section as string | null) ?? "").trim() || (p.name as string) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  if (periods.length === 0) return { error: "Add a period first." };
  const notShown = await unitNotShown(teacher, target);
  if (notShown) return { error: notShown };
  const given = target.periodId ? new Set<string>() : await periodsWith(teacher, target);
  const period = periods.find((p) => p.id === target.periodId) ?? periods.find((p) => given.has(p.id)) ?? periods[0];

  // Another tab opening it at the same moment sets a newer password: once more.
  const student = await createTestStudentClient();
  let signedIn = false;
  for (let tries = 0; tries < 2 && !signedIn; tries++) {
    const { data, error: refused } = await teacher.rpc("open_test_student", { p_class_id: period.id });
    const account = data as { email?: string; password?: string } | null;
    if (refused || !account?.email || !account.password) return { error: NOT_OPEN };
    const result = await student.auth.signInWithPassword({ email: account.email, password: account.password });
    signedIn = !result.error;
    if (result.error?.status === 429) return { error: "Student view was opened too many times. Wait a few minutes, then try again." };
  }
  if (!signedIn) return { error: NOT_OPEN };

  const store = await cookies();
  store.set(VIEW_COOKIE, writeView({ courseId: target.courseId, periodId: period.id, periods, back: safePath(back) }), {
    path: "/",
    sameSite: "lax",
  });
  return { to: await studentPage(student, target, period.id) };
}

/** Moves student view to another period of the same class. Leave still goes to where it was opened. */
export async function switchStudentViewPeriod(periodId: string): Promise<{ ok: true } | Failed> {
  const view = viewFrom((await cookies()).getAll());
  if (!view || !view.periods.some((p) => p.id === periodId)) return { error: "That period didn't open. Try again." };
  const opened = await openStudentView({ courseId: view.courseId, periodId, page: "class", itemId: null }, view.back);
  return "error" in opened ? { error: "That period didn't open. Try again." } : { ok: true };
}

/** Ends student view. Returns the teacher page it was opened from. */
export async function leaveStudentView(): Promise<{ to: string }> {
  return { to: (await endStudentView()) ?? "/" };
}

/** What the Test student has done in the period on screen, for Reset's question. */
export async function studentViewWork(): Promise<{ work: TestStudentWork | null } | Failed> {
  const view = viewFrom((await cookies()).getAll());
  if (!view) return { error: "Student view has ended. Reload the page." };
  const teacher = await createTeacherClient();
  const { data, error } = await teacher.rpc("test_students_of", { p_course_id: view.courseId });
  if (error) return { error: "What it has done couldn't be loaded. Try again." };
  return { work: (data as { class_id: string; work: TestStudentWork }[]).find((r) => r.class_id === view.periodId)?.work ?? null };
}

/** Clears the Test student's work in these periods: all of it, or none if anything fails. */
export async function resetTestStudents(periodIds: string[]): Promise<{ ok: true } | Failed> {
  if (periodIds.length === 0 || periodIds.length > 100 || !periodIds.every(isUuid)) return { error: NOT_CLEARED };
  const teacher = await createTeacherClient();
  const { data, error } = await teacher.rpc("reset_test_students", { p_class_ids: periodIds });
  if (error) return { error: NOT_CLEARED };
  // The photos themselves. Any that can't be removed now are listed again by the next reset.
  const files = (data as { files?: string[] } | null)?.files ?? [];
  for (let i = 0; i < files.length; i += FILES_AT_ONCE) {
    await teacher.storage.from("hand-ins").remove(files.slice(i, i + FILES_AT_ONCE)).catch(() => null);
  }
  return { ok: true };
}
