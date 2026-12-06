// After a review's objectives change, which of its classes could follow
// (docs/review-classes-design.md §3). The rules are the existing ones
// (docs/assignment-objectives-design.md §2), enforced again by
// add_assignment_objectives and remove_assignment_objective:
//   - add: practice classes any time while open; graded only before anyone
//     practices; the objective needs 10 active questions;
//   - remove: only before anyone practices, never a class's last objective.
// Additions are ticked by default; removals start unticked (decision 5).

export type SyncClass = {
  assignmentId: string;
  label: string;
  mode: "formative" | "graded";
  live: boolean;
  /** Any practice, progress, result or deadline change. */
  hasHistory: boolean;
  /** Students with a progress row (their mastery is recalculated on an addition). */
  studentsWithProgress: number;
  objectiveIds: string[];
};

export type SyncOption = {
  assignmentId: string;
  label: string;
  mode: "formative" | "graded";
  /** The objectives this class would get or lose. */
  objectiveIds: string[];
  /** Null when allowed; otherwise why it's shown disabled. */
  locked: string | null;
  /** Ticked when the prompt opens. */
  checked: boolean;
  /** For allowed additions: "No one has started yet" or the recalculation. */
  note: string | null;
};

export function additionOptions(classes: SyncClass[], added: string[], ready: (id: string) => boolean): SyncOption[] {
  return classes
    .filter((c) => c.live)
    .map((c) => ({ c, ids: added.filter((id) => !c.objectiveIds.includes(id)) }))
    .filter(({ ids }) => ids.length > 0)
    .map(({ c, ids }) => {
      const readyIds = ids.filter(ready);
      const locked =
        c.mode === "graded" && c.hasHistory
          ? "Locked: students have started this graded review. Duplicate the review for a retake."
          : readyIds.length === 0
            ? "Needs 10 active questions first."
            : null;
      const before = c.objectiveIds.length;
      const after = before + readyIds.length;
      const note =
        locked !== null
          ? null
          : c.studentsWithProgress === 0
            ? "No one has started yet."
            : `Proficiency is recalculated: anyone at 100% now will be at ${Math.floor((100 * before) / after)}%.`;
      return { assignmentId: c.assignmentId, label: c.label, mode: c.mode, objectiveIds: locked ? ids : readyIds, locked, checked: locked === null, note };
    });
}

export function removalOptions(classes: SyncClass[], removed: string[]): SyncOption[] {
  return classes
    .filter((c) => c.live)
    .map((c) => ({ c, ids: removed.filter((id) => c.objectiveIds.includes(id)) }))
    .filter(({ ids }) => ids.length > 0)
    .map(({ c, ids }) => {
      const locked = c.hasHistory
        ? "Locked: students have started, so objectives can't be removed."
        : ids.length >= c.objectiveIds.length
          ? "It would leave this class with no objectives."
          : null;
      return { assignmentId: c.assignmentId, label: c.label, mode: c.mode, objectiveIds: ids, locked, checked: false, note: null };
    });
}
