import { createClient } from "@/lib/supabase/server";

// Students waiting to be let back into a quiz or test, for the teacher's Home
// (app/ui/waiting-to-get-in.tsx). The database gives only those of the
// caller's own classes and the ones they help with, never the Test student.

export type WaitingAssessment = {
  assessmentId: string;
  courseId: string;
  title: string;
  kind: "quiz" | "test";
  students: { attemptId: string; name: string; reason: string | null; from: string; back: string; deadlineAt: string | null; pausedAt: string | null }[];
};

/** Null when it couldn't be read. */
export async function getWaiting(): Promise<{ serverNow: string; tests: WaitingAssessment[] } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("students_waiting_to_get_in");
  if (error || !data) return null;
  const raw = data as { server_now: string; students: Record<string, string | null>[] };
  const tests = new Map<string, WaitingAssessment>();
  for (const s of raw.students) {
    const id = String(s.assessment_id);
    if (!tests.has(id)) tests.set(id, { assessmentId: id, courseId: String(s.course_id), title: String(s.title), kind: s.kind === "test" ? "test" : "quiz", students: [] });
    tests.get(id)!.students.push({ attemptId: String(s.attempt_id), name: s.name ?? "A student", reason: s.reason, from: String(s.left_at), back: String(s.back_at), deadlineAt: s.deadline_at, pausedAt: s.paused_at });
  }
  return { serverNow: raw.server_now, tests: [...tests.values()] };
}
