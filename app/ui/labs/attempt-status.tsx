import { StatusBadge } from "@/app/ui/student-class-list";
import { formatScore } from "@/lib/lab-grades";
import type { LabAttemptRow } from "@/lib/labs/attempts";
import { isReadLab } from "@/lib/labs/read";

/** "In progress · Trial 2 of 3", "Handed in", "Finished". */
export function AttemptStatus({ attempt }: { attempt: LabAttemptRow }) {
  if (attempt.status === "in_progress") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <StatusBadge tone="accent">In progress</StatusBadge>
        <span className="text-slate-600">{attempt.progress.label}</span>
      </span>
    );
  }
  return <StatusBadge tone="slate">{attempt.mode === "guided" ? "Handed in" : "Finished"}</StatusBadge>;
}

/** The score, "Not scored" (free play), "Scoring…" (handed in, score not stored yet), "Not read yet" (the teacher reads a part of it first), or a dash. */
export function scoreText(a: LabAttemptRow): string {
  if (a.score !== null) return formatScore(a.score);
  if (a.status !== "handed_in") return "—";
  if (isReadLab(a.labId)) return "Not read yet";
  return a.mode === "guided" ? "Scoring…" : "Not scored";
}
