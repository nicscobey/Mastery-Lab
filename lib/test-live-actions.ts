"use server";

import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { AttemptClock } from "@/lib/test-live";

// The live view (docs/redesign-phase-8-plan.md §8b): its full state (first
// load, the 20-second refresh, after a reconnect) and "lost connection";
// and the teacher's controls (§8c): Add time, Pause, Resume, Submit for
// student. The database checks that the caller teaches the period.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** get_assessment_live's JSON (lib/test-live.ts toLiveState types it). */
export async function loadLiveState(testId: string): Promise<Result<Record<string, unknown>>> {
  if (!isUuid(testId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_live", { p_assessment_id: testId });
  if (error || !data) return { ok: false, error: error ? explain(error) : "Something went wrong." };
  return { ok: true, value: data as Record<string, unknown> };
}

/** After 45 seconds without a sign of life. Written once per silence (the database decides). */
export async function recordConnectionLost(attemptId: string): Promise<Result<boolean>> {
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_connection_lost", { p_attempt_id: attemptId });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: Boolean(data) };
}

async function control(fn: string, args: Record<string, unknown>): Promise<Result<AttemptClock>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error || !data) return { ok: false, error: error ? explain(error) : "Something went wrong." };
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
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  return control("pause_student", { p_attempt_id: attemptId });
}

/** Resume: their deadline moves later by exactly the time paused. */
export async function resumeStudent(attemptId: string): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  return control("unpause_student", { p_attempt_id: attemptId });
}

/** Submit for student: ends the attempt now, graded as usual. */
export async function submitForStudent(attemptId: string): Promise<Result<AttemptClock>> {
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  return control("submit_for_student", { p_attempt_id: attemptId });
}

/** "Let them try again": a student locked out by wrong access codes may try again (live view and Results). */
export async function letStudentTryAgain(periodTestId: string, studentId: string): Promise<Result<true>> {
  if (!isUuid(periodTestId) || !isUuid(studentId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("let_student_try_code_again", { p_assignment_id: periodTestId, p_student_id: studentId });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: true };
}
