// Which objectives the review's objective picker offers under "Add"
// (app/ui/objective-picker.tsx). Any non-archived objective that isn't
// selected right now can be added, including ones removed earlier in the
// same editing session or just saved out of the review.

export type PickerObjective = {
  id: string;
  code: string | null;
  title: string;
  archived: boolean;
  activeQuestions: number;
  ready: boolean;
};

/**
 * Every objective from these lists, once each, in the order first seen.
 * Later lists win, so pass the session's first lists first and the latest
 * props last (fresh readiness counts and archived flags).
 */
export function mergeObjectives(...lists: PickerObjective[][]): Map<string, PickerObjective> {
  const all = new Map<string, PickerObjective>();
  for (const list of lists) for (const o of list) all.set(o.id, o);
  return all;
}

/** Objectives that can be added: not archived and not currently selected. */
export function addableObjectives(all: Map<string, PickerObjective>, selectedIds: string[]): PickerObjective[] {
  return [...all.values()].filter((o) => !o.archived && !selectedIds.includes(o.id));
}
