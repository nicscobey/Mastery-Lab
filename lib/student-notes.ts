// Private notes about a student (docs/co-teachers-design.md §6). Pure.

export type StudentNote = {
  id: string;
  body: string;
  /** Off: only its author sees it. On: the class's teachers. Never students or observers. */
  shared: boolean;
  createdAt: string;
  mine: boolean;
  author: string;
  /** Shows beside this student's work while I grade. */
  pinned: boolean;
};

export const NOTE_MAX = 2000;

type Row = { id: string; student_id?: string; body: string; shared: boolean; created_at: string; mine: boolean; author: string; pinned?: boolean };

export const toNote = (r: Row): StudentNote => ({
  id: r.id,
  body: r.body,
  shared: r.shared === true,
  createdAt: r.created_at,
  mine: r.mine === true,
  author: r.author,
  pinned: r.pinned !== false,
});

/** The notes to show while grading, by student. */
export function notesByStudent(rows: Row[]): Record<string, StudentNote[]> {
  const by: Record<string, StudentNote[]> = {};
  for (const r of rows) (by[r.student_id ?? ""] ??= []).push(toNote(r));
  return by;
}

/** "Ms. Rivera, Mr. Osei and Ms. Lindqvist". */
export const listNames = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Who a shared note reaches: the others in the class who have this student. */
export function whoSeesShared(teachers: { name: string; you: boolean; ended: boolean; allPeriods: boolean; periodIds: string[] }[], studentPeriods: string[]): string {
  const names = teachers.filter((t) => !t.you && !t.ended && (t.allPeriods || t.periodIds.some((p) => studentPeriods.includes(p)))).map((t) => t.name);
  return `${names.length > 0 ? listNames(names) : "Teachers added to this class later"} will see it.`;
}

export const notesText = (n: number) => `${n} ${n === 1 ? "note" : "notes"}`;
