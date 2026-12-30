"use server";

import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { AttemptClock } from "@/lib/test-live";
import { stillTakingCount, type OwnDate, type TestStudentStatus } from "@/lib/test-rules";

// The live view (docs/redesign-phase-8-plan.md §8b): "lost connection" (its
// full state is read in the browser: app/ui/test-live.tsx);
// and the teacher's controls (§8c): Add time, Pause, Resume, Submit for
// student. The database checks that the caller teaches the period.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** After 45 seconds without a sign of life. Written once per silence (the database decides). */
export async function recordConnectionLost(attemptId: string): Promise<Result<boolean>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_connection_lost", { p_attempt_id: attemptId });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: Boolean(data) };
}

/** Before "Close now": the students taking it this moment, and who can still take it afterwards. Null: couldn't be read. */
export async function whoCloseNowEnds(assignmentId: string): Promise<{ taking: string[]; own: OwnDate[] | null } | null> {
  if (!isUuid(assignmentId)) return null;
  const supabase = await createClient();
  // A paused student stays paused: closing doesn't hand their answers in.
  const { data, error } = await supabase.from("assessment_attempts").select("student_id").eq("assignment_id", assignmentId).eq("status", "in_progress").eq("practice", false).is("paused_at", null);
  if (error) return null;
  const taking = [...new Set((data ?? []).map((a) => a.student_id as string))];
  return { taking, own: await ownLaterDates(supabase, assignmentId, taking) };
}

/** Students with a later date of their own, who keep it. */
async function ownLaterDates(supabase: Awaited<ReturnType<typeof createClient>>, assignmentId: string, taking: string[]): Promise<OwnDate[] | null> {
  const { data: own, error } = await supabase
    .from("assessment_student_settings")
    .select("student_id")
    .eq("assignment_id", assignmentId)
    .gt("closes_at", new Date().toISOString());
  if (error) return null;
  const ids = (own ?? []).map((s) => s.student_id as string);
  if (ids.length === 0) return [];
  const [cells, names] = await Promise.all([
    supabase
      .from("test_gradebook_cells")
      .select("student_id, enrollment_status, status, past_close, attempts_used, attempts_allowed, effective_close_at")
      .eq("assessment_assignment_id", assignmentId)
      .in("student_id", ids),
    supabase.from("profiles").select("id, display_name").in("id", ids),
  ]);
  if (cells.error || names.error) return null;
  const nameOf = new Map((names.data ?? []).map((p) => [p.id as string, p.display_name as string]));
  return (cells.data ?? [])
    .filter((c) =>
      stillTakingCount([
        {
          removed: c.enrollment_status !== "active",
          status: c.status as TestStudentStatus,
          pastClose: Boolean(c.past_close),
          attemptsUsed: Number(c.attempts_used ?? 0),
          attemptsAllowed: c.attempts_allowed === null ? null : Number(c.attempts_allowed),
        },
      ]),
    )
    .map((c) => ({ name: nameOf.get(c.student_id as string) ?? "A student", until: c.effective_close_at as string, taking: taking.includes(c.student_id as string) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function control(fn: string, args: Record<string, unknown>): Promise<Result<AttemptClock>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  const r = data as Record<string, unknown>;
  return {
    ok: true,
    value: {
      attemptId: String(r.attempt_id),
      status: String(r.status),
      deadlineAt: String(r.deadline_at),
      pausedAt: r.paused_at ? String(r.paused_at) : null,
      serverNow: String(r.server_now),
    },
  };
}

/** Add time for one student: 1 to 120 minutes on their attempt in progress. */
export async function addStudentTime(attemptId: string, minutes: number): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId) || !Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
    return { ok: false, error: "Add from 1 to 120 minutes." };
  }
  return control("add_student_time", { p_attempt_id: attemptId, p_minutes: minutes });
}

/** Pause one student: their clock stops and nothing saves until Resume. */
export async function pauseStudent(attemptId: string): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  return control("pause_student", { p_attempt_id: attemptId });
}

/** Resume: their deadline moves later by exactly the time paused. */
export async function resumeStudent(attemptId: string): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  return control("unpause_student", { p_attempt_id: attemptId });
}

/** Submit for student: ends the attempt now, graded as usual. */
export async function submitForStudent(attemptId: string): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  return control("submit_for_student", { p_attempt_id: attemptId });
}

/** "Let back in": students who left and are waiting on the page. Gives back who was let in (someone who left again wasn't). */
export async function letStudentsBackIn(attemptIds: string[]): Promise<Result<string[]>> {
  if (!Array.isArray(attemptIds) || attemptIds.length < 1 || attemptIds.length > 500 || !attemptIds.every((id) => isUuid(id))) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("let_students_back_in", { p_attempt_ids: attemptIds });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: (data as string[] | null) ?? [] };
}

/** "Let them try again": a student locked out by wrong access codes may try again (live view and Results). */
export async function letStudentTryAgain(periodTestId: string, studentId: string): Promise<Result<true>> {
  if (!isUuid(periodTestId) || !isUuid(studentId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("let_student_try_code_again", { p_assignment_id: periodTestId, p_student_id: studentId });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: true };
}
