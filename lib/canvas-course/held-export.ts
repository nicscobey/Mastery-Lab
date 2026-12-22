// The teacher's course export, kept in this browser tab after it's uploaded
// (P2): the review step takes the questions' pictures out of it. Only the
// small copy went to STEMwise; the whole file never leaves the computer.
// A reload loses it, and the review page asks for the same file again.

let held: { importId: string; file: Blob } | null = null;

export function holdExport(importId: string, file: Blob) {
  held = { importId, file };
}

/** The export for this import, if this tab still has it. */
export const heldExport = (importId: string): Blob | null => (held?.importId === importId ? held.file : null);
