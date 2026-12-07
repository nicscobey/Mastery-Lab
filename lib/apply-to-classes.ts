// "Apply to all classes" (docs/review-classes-design.md §2): what a shared
// setting would do in each class of a review, before anything is saved. The
// page shows this plan as a preview; the server action recomputes it from
// fresh data and makes one call per class. The database enforces every rule
// again, so this only explains the outcome in advance.

import type { SheetId } from "@/lib/reference-sheets/registry";

export type PlanClass = {
  assignmentId: string;
  label: string;
  mode: "formative" | "graded";
  live: boolean;
  opensAt: string;
  dueAt: string | null;
  /** Students have started: the opening time is locked. */
  hasAttempts: boolean;
  /** A grade has been finalized: the class deadline is locked. */
  gradesFinalized: boolean;
  referenceSheets: SheetId[];
};

export type ClassChange =
  | { kind: "opens"; opensAt: string }
  | { kind: "due"; dueAt: string | null }
  | { kind: "sheets"; sheets: SheetId[] }
  | { kind: "extend"; dueAt: string; reason: string };

export type PlanStep =
  | { assignmentId: string; label: string; action: "change" }
  | { assignmentId: string; label: string; action: "same" }
  | { assignmentId: string; label: string; action: "skip"; reason: string };

const time = (iso: string) => Date.parse(iso);
const sameSheets = (a: SheetId[], b: SheetId[]) => a.length === b.length && a.every((x) => b.includes(x));

/** One step per live class, in the given order. Closed classes are left out. */
/** The choices in the Apply to all form. Clearing due dates is its own choice, never an empty date. */
export type FormKind = "opens" | "due" | "clear-due" | "extend" | "sheets";

/** The change the form describes, or null until it's complete (Apply stays disabled). */
export function changeFromForm(
  kind: FormKind,
  input: { when: string; reason: string; sheets: SheetId[] },
): ClassChange | null {
  const when = input.when.trim();
  const reason = input.reason.trim();
  switch (kind) {
    case "sheets":
      return { kind, sheets: input.sheets };
    case "clear-due":
      return { kind: "due", dueAt: null };
    case "due":
      return when ? { kind, dueAt: when } : null;
    case "opens":
      return when ? { kind, opensAt: when } : null;
    case "extend":
      return when && reason ? { kind, dueAt: when, reason } : null;
  }
}

export function planChange(classes: PlanClass[], change: ClassChange): PlanStep[] {
  return classes
    .filter((c) => c.live)
    .map((c): PlanStep => {
      const base = { assignmentId: c.assignmentId, label: c.label };
      const skip = (reason: string): PlanStep => ({ ...base, action: "skip", reason });
      switch (change.kind) {
        case "opens":
          if (time(c.opensAt) === time(change.opensAt)) return { ...base, action: "same" };
          if (c.hasAttempts) return skip("Students have started, so the opening time is locked.");
          if (c.dueAt && time(c.dueAt) <= time(change.opensAt)) return skip("It would open after it's due.");
          return { ...base, action: "change" };
        case "due":
          if (c.mode === "graded") return skip("Graded: deadlines change with Extend.");
          if ((c.dueAt === null) === (change.dueAt === null) && (c.dueAt === null || time(c.dueAt) === time(change.dueAt!))) {
            return { ...base, action: "same" };
          }
          if (change.dueAt && time(change.dueAt) <= time(c.opensAt)) return skip("It would be due before it opens.");
          return { ...base, action: "change" };
        case "extend":
          if (c.mode !== "graded") return skip("Practice: change its due date instead.");
          if (c.gradesFinalized) return skip("Grades are finalized, so the deadline is locked.");
          if (c.dueAt && time(change.dueAt) <= time(c.dueAt)) return skip("The new deadline isn't later than this period's.");
          return { ...base, action: "change" };
        case "sheets":
          return sameSheets(c.referenceSheets, change.sheets) ? { ...base, action: "same" } : { ...base, action: "change" };
      }
    });
}
