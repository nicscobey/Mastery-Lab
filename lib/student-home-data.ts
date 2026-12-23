import { io } from "next/cache";
import type { LinkedResource } from "@/lib/resources-data";
import { assignmentAction, handInLine, videoLine, workLine } from "@/app/ui/student-work";
import { myLabAction } from "@/lib/lab-grades";
import { studentTestPath } from "@/lib/paths";
import type { HomeHomework, HomeTest } from "@/lib/student-home";
import type { StudentAssignment, StudentCourse } from "@/lib/student-pages-data";
import { rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Reads for the student's Home (docs/due-days-design.md §5), on top of
// getStudentCourses (which Continue and My classes share). RLS and the RPCs'
// own checks keep everything to the signed-in student.

/** A homework row, ready to show (the browser sorts it into lists by its local day). */
export type HomeItem = HomeHomework & {
  period: string | null;
  /** "1 of 3 skills proficient", "Trial 2 of 3", "Not started". */
  progress: string;
  action: { label: string; href: string };
  page: string;
  graded: boolean;
  /** Done this week: "Done · 85%", "Handed in late". */
  result: string;
  /** Resources shown beside it (R3). */
  resources?: LinkedResource[];
  /** A lab handed in after its deadline (the calendar's "Late"). */
  late: boolean;
  /** Their teacher excused them from it. */
  excused: boolean;
  /** Practice whose teacher requires full screen. */
  fullScreen?: boolean;
};

export type HomeTestItem = HomeTest & { period: string | null; href: string; studyHref: string; resources?: LinkedResource[] };

/** "New results": a quiz or test whose result reached the student in the last 3 days. */
export type NewResult = { id: string; title: string; kind: "quiz" | "test"; className: string; color: string; href: string };

export type StudentHomeData = {
  /** The student's classes in Home's order and colors (the calendar's class switches). */
  classes: { id: string; name: string; color: string }[];
  tests: HomeTestItem[];
  newResults: NewResult[];
  homework: HomeItem[];
  feed: { on: boolean; createdAt: string | null; lastFetchedAt: string | null };
};

/** Practice is finished when every skill is Proficient (or it closed at 100%); a lab once handed in. */
export function homeworkFinished(a: StudentAssignment): boolean {
  if (a.excused) return true;
  if (a.kind === "lab" || a.kind === "video" || a.kind === "handin") return a.state === "done";
  if (a.skillsTotal > 0 && a.skillsProficient >= a.skillsTotal) return true;
  return a.finalized && a.gradePct !== null && a.gradePct >= 100;
}

function resultText(a: StudentAssignment): string {
  if (a.excused) return "Excused";
  if (a.kind === "lab" && a.lab) return myLabAction(a.lab).text;
  if (a.kind === "video") return a.video && (a.video.questionsTotal > 0 || a.video.excused) ? videoLine(a) : "Watched";
  if (a.kind === "handin") return handInLine(a);
  return a.mode === "graded" && a.gradePct !== null ? `Done · ${Math.round(a.gradePct)}%` : "Done";
}

export const studySkillsPath = (courseId: string, periodTestId: string) =>
  `/classes/${courseId}/skills?test=${encodeURIComponent(periodTestId)}`;

export async function getStudentHome(studentId: string, courses: StudentCourse[]): Promise<StudentHomeData> {
  await io();
  const supabase = await createClient();
  const byCourse = new Map(courses.map((c) => [c.id, c]));

  const homework: HomeItem[] = courses.flatMap((c) =>
    c.assignments
      .filter((a) => a.kind === "practice" || a.kind === "lab" || a.kind === "video" || a.kind === "handin")
      .map((a) => {
        const action = assignmentAction(a);
        const progress = a.kind === "practice" && !a.answered && !a.excused ? "Not started" : workLine(a);
        return {
          kind: a.kind as "practice" | "lab" | "video" | "handin",
          id: a.id,
          title: a.title,
          courseId: c.id,
          className: c.name,
          color: c.color,
          period: c.periodLabel,
          dueAt: a.dueAt,
          finished: homeworkFinished(a),
          hidden: false,
          progress,
          action: { label: action.label, href: action.href },
          page: action.page,
          fullScreen: a.fullScreen,
          graded: a.mode === "graded",
          result: resultText(a),
          resources: a.resources ?? [],
          excused: a.excused === true || (a.video?.excused === true && !a.video.finished),
          late:
            !a.excused &&
            ((a.kind === "lab" && (a.lab?.status === "late" || a.lab?.status === "late_score_pending")) ||
            (a.kind === "handin" && a.handIn?.status === "handed_in" && a.handIn.late)),
        };
      }),
  );

  const [hidden, feed, myTests, released] = await Promise.all([
    supabase.from("student_hidden_items").select("item_kind, item_id"),
    supabase.rpc("my_calendar_feed"),
    courses.length
      ? supabase
          .from("my_tests")
          .select("assessment_assignment_id, class_id, course_id, title, kind, time_limit_minutes, my_time_limit_minutes, opens_at, my_close_at, status, excused")
          .in("course_id", courses.map((c) => c.id))
      : Promise.resolve({ data: [], error: null }),
    courses.length ? supabase.rpc("my_new_results") : Promise.resolve({ data: [], error: null }),
  ]);
  if (hidden.error || feed.error || myTests.error || released.error) throw new Error("Could not load your Home.");

  // Newest first, as my_new_results gives them.
  const releasedIds = ((released.data ?? []) as { assessment_assignment_id: string }[]).map((r) => r.assessment_assignment_id);
  const resultRows = releasedIds.length
    ? await supabase.from("my_tests").select("assessment_assignment_id, course_id, title, kind").in("assessment_assignment_id", releasedIds)
    : { data: [], error: null };
  if (resultRows.error) throw new Error("Could not load your Home.");
  const resultOf = new Map((resultRows.data ?? []).map((r) => [r.assessment_assignment_id as string, r]));
  const newResults: NewResult[] = releasedIds.flatMap((id) => {
    const r = resultOf.get(id);
    const course = r ? byCourse.get(r.course_id as string) : undefined;
    if (!r || !course) return [];
    return [{ id, title: r.title as string, kind: r.kind as "quiz" | "test", className: course.name, color: course.color, href: studentTestPath(id) }];
  });

  const hiddenKeys = new Set((hidden.data ?? []).map((h) => `${h.item_kind}:${h.item_id}`));
  for (const h of homework) h.hidden = hiddenKeys.has(`${h.kind}:${h.id}`);

  // Every quiz and test (the calendar shows past ones too); "Study N skills"
  // is only for the ones still to take (the List's card).
  const rows = (myTests.data ?? []).filter((r) => byCourse.has(r.course_id as string));
  const toTake = new Set(["upcoming", "open", "in_progress"]);
  const testIds = rows
    .filter((r) => toTake.has(r.status as string) && r.excused !== true)
    .sort((a, b) => String(a.opens_at).localeCompare(String(b.opens_at)))
    .slice(0, 100)
    .map((r) => r.assessment_assignment_id as string);
  const skills = testIds.length
    ? await supabase.rpc("my_test_skills", { p_assignment_ids: testIds })
    : { data: [], error: null };
  if (skills.error) throw new Error("Could not load your Home.");
  const skillsOf = new Map<string, string[]>();
  for (const s of (skills.data ?? []) as { assessment_assignment_id: string; objective_id: string }[]) {
    const list = skillsOf.get(s.assessment_assignment_id) ?? [];
    list.push(s.objective_id);
    skillsOf.set(s.assessment_assignment_id, list);
  }
  const allSkills = [...new Set([...skillsOf.values()].flat())];
  const statuses = await rowsFor(allSkills, (ids) =>
    supabase
      .from("student_skill_status")
      .select("course_id, objective_id, status")
      .eq("student_id", studentId)
      .in("objective_id", ids)
      .order("course_id")
      .order("objective_id"),
  );
  if (statuses.error) throw new Error("Could not load your Home.");
  const proficient = new Set(
    (statuses.data ?? []).filter((s) => s.status === "proficient").map((s) => `${s.course_id}:${s.objective_id}`),
  );

  const tests: HomeTestItem[] = rows
    .map((r) => {
      const id = r.assessment_assignment_id as string;
      const course = byCourse.get(r.course_id as string)!;
      const ids = skillsOf.get(id) ?? [];
      const minutes = Number(r.my_time_limit_minutes);
      return {
        id,
        title: r.title as string,
        kind: r.kind as "quiz" | "test",
        courseId: course.id,
        className: course.name,
        color: course.color,
        period: course.periodLabel,
        status: r.status as HomeTest["status"],
        excused: r.excused === true,
        opensAt: r.opens_at as string,
        closesAt: (r.my_close_at as string | null) ?? null,
        minutes,
        extraMinutes: Math.max(0, minutes - Number(r.time_limit_minutes)),
        skillsTotal: ids.length,
        skillsProficient: ids.filter((o) => proficient.has(`${course.id}:${o}`)).length,
        href: studentTestPath(id),
        studyHref: studySkillsPath(course.id, id),
        resources: course.assignments.find((a) => a.kind === "test" && a.id === id)?.resources ?? [],
      };
    });

  const f = (feed.data ?? {}) as { on?: boolean; created_at?: string | null; last_fetched_at?: string | null };
  return {
    classes: courses.map((c) => ({ id: c.id, name: c.name, color: c.color })),
    tests,
    newResults,
    homework,
    feed: { on: Boolean(f.on), createdAt: f.created_at ?? null, lastFetchedAt: f.last_fetched_at ?? null },
  };
}

/** The test's skills, for "Study N skills" (My skills, ?test=). Null when it isn't the student's. */
export async function getTestStudy(
  courseId: string,
  periodTestId: string,
): Promise<{ title: string; kind: "quiz" | "test"; skills: { id: string; title: string }[] } | null> {
  await io();
  const supabase = await createClient();
  const [test, skills] = await Promise.all([
    supabase.from("my_tests").select("title, kind, course_id").eq("assessment_assignment_id", periodTestId).maybeSingle(),
    supabase.rpc("my_test_skills", { p_assignment_ids: [periodTestId] }),
  ]);
  if (test.error || skills.error) throw new Error("Could not load the test's skills.");
  if (!test.data || test.data.course_id !== courseId) return null;
  return {
    title: test.data.title as string,
    kind: test.data.kind as "quiz" | "test",
    skills: ((skills.data ?? []) as { objective_id: string; title: string }[]).map((s) => ({ id: s.objective_id, title: s.title })),
  };
}
