import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { trialVolumeML, type TrialData } from "@/lib/labs/titration/attempt";
import { progressOf, type Progress } from "@/lib/labs/titration/progress";
import { parseResumeState } from "@/lib/labs/titration/saved";
import { densityProgressOf } from "@/lib/labs/density/progress";
import { isDissection } from "@/lib/labs/dissection/labs";
import { dissectionProgress } from "@/lib/labs/dissection/progress";
import { LAB_ID as JAR } from "@/lib/labs/investigation/constants";
import { investigationProgress } from "@/lib/labs/investigation/progress";
import { isLesson } from "@/lib/lessons/catalog";
import { lessonProgress } from "@/lib/lessons/progress";
import type { LabMode } from "@/lib/labs/registry";

// Saved lab attempts for the Labs pages (docs/labs-dashboard-design.md,
// phase 2 parts). Read-only, as the signed-in user: RLS lets a student read
// their own attempts and a teacher their actively enrolled students' ones
// (docs/lab-attempts-design.md §3.5). Call inside a <Suspense> boundary.

export type LabAttemptStatus = "in_progress" | "handed_in";

export type LabAttemptRow = {
  id: string;
  labId: string;
  studentId: string;
  mode: LabMode;
  status: LabAttemptStatus;
  startedAt: string;
  lastSavedAt: string;
  endedAt: string | null;
  /** Attempt 1, 2, … at this lab (abandoned ones aren't counted or listed). */
  number: number;
  progress: Progress;
  /** The stored score (guided, handed in); null if none yet. */
  score: number | null;
  /** The lab assignment it's for (phase 7); null for free work. */
  assignmentId: string | null;
};


type Raw = {
  id: string;
  lab_id: string;
  student_id: string;
  mode: LabMode;
  status: LabAttemptStatus | "abandoned";
  started_at: string;
  last_saved_at: string;
  ended_at: string | null;
  resume_state: unknown;
  trials: unknown;
  assignment_id: string | null;
};

const COLUMNS = "id, lab_id, student_id, mode, status, started_at, last_saved_at, ended_at, resume_state, trials, assignment_id";

function finishedTrials(trials: unknown): number {
  if (!Array.isArray(trials)) return 0;
  return (trials as TrialData[]).filter((t) => t && !t.rough && typeof t.initialReadingML === "number" && typeof t.finalReadingML === "number" && trialVolumeML(t) !== null).length;
}

async function toRows(supabase: Awaited<ReturnType<typeof createClient>>, raw: Raw[]): Promise<LabAttemptRow[]> {
  const kept = raw.filter((r) => r.status !== "abandoned");
  const ids = kept.filter((r) => r.status === "handed_in" && r.mode === "guided").map((r) => r.id);
  const scores = new Map<string, number>();
  if (ids.length) {
    const { data, error } = await supabase.from("lab_attempt_scores").select("attempt_id, total").in("attempt_id", ids);
    if (error) throw new Error("Could not load lab scores.");
    for (const s of data ?? []) scores.set(s.attempt_id, Number(s.total));
  }
  // Numbered per student and lab, oldest first.
  const numbers = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const r of [...kept].sort((a, b) => a.started_at.localeCompare(b.started_at))) {
    const key = `${r.student_id}:${r.lab_id}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    numbers.set(r.id, n);
  }
  return kept.map((r) => ({
    id: r.id,
    labId: r.lab_id,
    studentId: r.student_id,
    mode: r.mode,
    status: r.status as LabAttemptStatus,
    startedAt: r.started_at,
    lastSavedAt: r.last_saved_at,
    endedAt: r.ended_at,
    number: numbers.get(r.id) ?? 1,
    progress: isLesson(r.lab_id)
      ? lessonProgress(r.lab_id, r.resume_state)
      : r.lab_id === "density"
        ? densityProgressOf(r.mode, r.trials)
        : isDissection(r.lab_id)
          ? dissectionProgress(r.lab_id, r.resume_state)
          : r.lab_id === JAR
            ? investigationProgress(r.trials)
            : progressOf(r.mode, parseResumeState(r.resume_state), finishedTrials(r.trials)),
    score: scores.get(r.id) ?? null,
    assignmentId: r.assignment_id,
  }));
}

/** The student's own attempts, newest activity first. */
export async function getMyLabAttempts(studentId: string): Promise<LabAttemptRow[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lab_attempts")
    .select(COLUMNS)
    .eq("student_id", studentId)
    .order("last_saved_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Could not load your lab attempts.");
  return toRows(supabase, (data ?? []) as Raw[]);
}

