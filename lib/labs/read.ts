// Labs with a written part that a teacher reads before there's a score. Small
// on purpose, as lib/lessons/kind.ts: pages' code in the browser uses it. The
// database has the same list (private.lab_is_read).

const READ_LABS: readonly string[] = ["unlabeled-jar"];

export const isReadLab = (labId: string | null | undefined): boolean => typeof labId === "string" && READ_LABS.includes(labId);
/** Set on a row whose kind is "lab" when a teacher reads it, for rows that don't carry the lab's id. */
export type ReadMark = { read?: true };
export const readMark = (labId: string | null | undefined): ReadMark => (isReadLab(labId) ? { read: true } : {});
