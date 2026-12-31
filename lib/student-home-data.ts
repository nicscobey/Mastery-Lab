import { cache } from "react";
import { io } from "next/cache";
import type { LinkedResource } from "@/lib/resources-data";
import { assignmentAction, handInLine, videoLine, workLine } from "@/app/ui/student-work";
import { myLabAction } from "@/lib/lab-grades";
import { studentHandInPath, studentTestPath } from "@/lib/paths";
import type { ScorePart } from "@/lib/score-so-far";
import { takeAgain, type HomeHomework, type HomeTest } from "@/lib/student-home";
import { getMyTests, type StudentAssignment, type StudentCourse } from "@/lib/student-pages-data";
import { rowsFor } from "@/lib/supabase/rows";
import { submitByOf, type SubmitBy } from "@/lib/submit-by";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { createClient } from "@/lib/supabase/server";
import { lessonMark } from "@/lib/lessons/kind";

// Reads for the student's Home (docs/due-days-design.md §5), on top of
// getStudentCourses (which Continue and My classes share). RLS and the RPCs'
// own checks keep everything to the signed-in student.

/** A homework row, ready to show (the browser sorts it into lists by its local day). */
export type HomeItem = HomeHomework & {
  submitBy: SubmitBy;
  /** On paper, and the teacher hasn't said whether it came in: past due, it isn't Missing. */
  unchecked: boolean;
  lesson?: true;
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

export type HomeTestItem = HomeTest & { submitBy: SubmitBy; period: string | null; href: string; studyHref: string; resources?: LinkedResource[] };

export type StudentHomeData = {
  /** The student's classes in Home's order and colors (the calendar's class switches). */
  classes: { id: string; name: string; color: string }[];
  tests: HomeTestItem[];
  homework: HomeItem[];
  feed: { on: boolean; createdAt: string | null; lastFetchedAt: string | null };
};

/** Practice is finished when every skill is Proficient (or it reached 100% by its due time, or closed at 100%); a lab once handed in. */
export function homeworkFinished(a: StudentAssignment): boolean {
  if (a.excused) return true;
  if (a.kind === "lab" || a.kind === "video" || a.kind === "handin") return a.state === "done";
  if (a.skillsTotal > 0 && a.skillsProficient >= a.skillsTotal) return true;
  if (a.fullCredit) return true;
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
          submitBy: a.submitBy,
          unchecked: a.kind === "handin" && a.submitBy !== "online" && a.handIn?.paper !== "missing",
          ...lessonMark(a.lab?.labId),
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

  const [hidden, feed, myTests, own, ways] = await Promise.all([
    supabase.from("student_hidden_items").select("item_kind, item_id, hidden_at"),
    supabase.rpc("my_calendar_feed"),
    courses.length ? getMyTests(courses.map((c) => c.id)) : [],
    // What a teacher set for this student alone: another attempt, or their own opening time.
    supabase.from("assessment_student_settings").select("assignment_id, attempts_allowed, opens_at").eq("student_id", studentId),
    getSubmitWays(),
  ]);
  if (hidden.error || feed.error || own.error) throw new Error("Could not load your Home.");

  // Dismissed while past due; with a new due time since, it's back.
  const hiddenAt = new Map((hidden.data ?? []).map((h) => [`${h.item_kind}:${h.item_id}`, h.hidden_at as string]));
  for (const h of homework) {
    const at = hiddenAt.get(`${h.kind}:${h.id}`);
    h.hidden = at !== undefined && (h.dueAt === null || Date.parse(at) >= Date.parse(h.dueAt));
  }

  // Every quiz and test (the calendar shows past ones too); "Study N skills"
  // is only for the ones still to take (the List's card).
  const ownOf = new Map((own.data ?? []).map((s) => [s.assignment_id as string, { attemptsAllowed: Number(s.attempts_allowed), opensAt: (s.opens_at as string | null) ?? null }]));
  const now = Date.now();
  const rows = myTests
    .filter((r) => byCourse.has(r.course_id as string))
    .map((r) => {
      const mine = ownOf.get(r.assessment_assignment_id as string) ?? null;
      const opensAt = mine?.opensAt ?? (r.opens_at as string);
      const again =
        r.status === "submitted"
          ? takeAgain({ excused: r.excused === true, attemptsUsed: Number(r.attempts_used ?? 0), own: mine, opensAt, closesAt: (r.my_close_at as string | null) ?? null, nextAttemptAt: (r.next_attempt_at as string | null) ?? null }, now)
          : null;
      return { ...r, opens_at: again?.opensAt ?? opensAt, status: again?.status ?? (r.status as HomeTest["status"]), attempt: again?.attempt ?? null };
    });
  const toTake = new Set(["upcoming", "open", "in_progress"]);
  const testIds = rows
    .filter((r) => toTake.has(r.status) && r.excused !== true)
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
      const minutes = Number(r.my_time_limit_minutes); // with their extra time
      return {
        id,
        title: r.title as string,
        kind: r.kind as "quiz" | "test",
        submitBy: submitByOf("test", ways.get(id))!,
        courseId: course.id,
        className: course.name,
        color: course.color,
        period: course.periodLabel,
        status: r.status,
        attempt: r.attempt,
        excused: r.excused === true,
        opensAt: r.opens_at,
        closesAt: (r.my_close_at as string | null) ?? null,
        minutes,
        skillsTotal: ids.length,
        skillsProficient: ids.filter((o) => proficient.has(`${course.id}:${o}`)).length,
        // Another attempt starts from its own start page, not the result of the last one.
        href: r.attempt !== null && r.status === "open" ? `${studentTestPath(id)}?attempt=next` : studentTestPath(id),
        studyHref: studySkillsPath(course.id, id),
        resources: course.assignments.find((a) => a.kind === "test" && a.id === id)?.resources ?? [],
      };
    });

  const f = (feed.data ?? {}) as { on?: boolean; created_at?: string | null; last_fetched_at?: string | null };
  return {
    classes: courses.map((c) => ({ id: c.id, name: c.name, color: c.color })),
    tests,
    homework,
    feed: { on: Boolean(f.on), createdAt: f.created_at ?? null, lastFetchedAt: f.last_fetched_at ?? null },
  };
}

/** A score or a teacher's feedback from the last 14 days. Home says it's there, never the score. */
export type NewScore = { key: string; kind: "test" | "handin"; id: string; title: string; courseName: string; teacher: string; at: string; hasNote: boolean; /** Feedback, without a score. */ feedback: boolean; /** Part of a score, or one the grading just finished. */ part: ScorePart; fromAttempt: number | null; waitingAttempt: number | null; href: string };

export const getMyScores = cache(async (): Promise<NewScore[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_score_news");
  if (error) throw new Error("Could not load your new scores.");
  // Newest first. One line each: an earlier attempt's score gives way to the news about the latest.
  const seen = new Set<unknown>();
  const rows = ((data ?? []) as Record<string, unknown>[]).filter((r) => !seen.has(r.assignment_id) && seen.add(r.assignment_id));
  // Not "final" while they can still take another attempt, or are in one. If this can't be read, it's just "your score".
  const graded = rows.filter((r) => r.part === "final").map((r) => r.assignment_id as string);
  const over = new Set<string>();
  if (graded.length > 0) {
    const tests = await supabase.from("my_tests").select("assessment_assignment_id, another_attempt, status, practice").in("assessment_assignment_id", graded);
    for (const t of tests.data ?? []) if (!t.another_attempt && (t.status !== "in_progress" || t.practice)) over.add(t.assessment_assignment_id as string);
  }
  return rows.map((r) => {
    const id = r.assignment_id as string;
    const kind = r.kind as "test" | "handin";
    return {
      key: `${kind}:${id}`,
      kind,
      id,
      title: r.title as string,
      courseName: r.course_name as string,
      teacher: r.teacher as string,
      at: r.at as string,
      hasNote: r.has_note === true,
      feedback: r.kind === "handin" && r.test_kind === "feedback",
      part: r.part === "final" ? (over.has(id) ? "final" : "graded") : r.part === "so_far" || r.part === "now" ? r.part : null,
      fromAttempt: r.from_attempt == null ? null : Number(r.from_attempt),
      waitingAttempt: r.waiting_attempt == null ? null : Number(r.waiting_attempt),
      href: kind === "test" ? studentTestPath(id) : studentHandInPath(id),
    };
  });
});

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
