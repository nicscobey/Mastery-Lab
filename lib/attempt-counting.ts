import type { AttemptCounts } from "@/lib/gradebook";

// Which of a student's attempts count toward their score, and the line that
// says so on Results. Plain functions, no database: the database picks the
// counted attempt (private.test_counted_attempt); with Average every
// submitted attempt counts. Practice retakes never count. A paper score is
// an attempt like any other, even past "attempts allowed".

export type CountedAttempt = {
  id: string;
  number: number;
  status: string;
  /** A practice retake after the student has seen the answers: never counts. */
  practice: boolean;
  /** Scored on a printed copy. */
  paper: boolean;
  paperVersion: number | null;
};

/** The attempts whose score counts. */
export function countingIds(rule: AttemptCounts, attempts: CountedAttempt[], countedId: string | null): Set<string> {
  if (rule === "average") return new Set(attempts.filter((a) => a.status !== "in_progress" && !a.practice).map((a) => a.id));
  return new Set(countedId ? [countedId] : []);
}

/** "Attempt 3", "Attempt 3 (on paper, version 2)". */
export function attemptLabel(a: CountedAttempt): string {
  if (!a.paper) return `Attempt ${a.number}`;
  return `Attempt ${a.number} (on paper${a.paperVersion !== null ? `, version ${a.paperVersion}` : ""})`;
}

/**
 * Results' line under a student's attempts, once there's more than one:
 * "Attempt 3 (on paper) counts" or "The average of 3 attempts counts (1 on paper)".
 * Null with one attempt or none.
 */
export function countedNote(rule: AttemptCounts, attempts: CountedAttempt[], countedId: string | null): string | null {
  const done = attempts.filter((a) => a.status !== "in_progress" && !a.practice);
  if (done.length < 2) return null;
  if (rule === "average") {
    const paper = done.filter((a) => a.paper).length;
    return `The average of ${done.length} attempts counts${paper ? ` (${paper} on paper)` : ""}`;
  }
  const counted = done.find((a) => a.id === countedId);
  if (!counted) return null;
  return `${attemptLabel(counted)} counts (${rule === "latest" ? "the latest" : "the highest"})`;
}
