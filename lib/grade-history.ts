import { scoreText, type ShownAs } from "@/lib/grades";

// A grade's history in words (docs/gradebook-typing-design.md). Pure.

/** A grade_log row: what it became; null when it was taken away. */
export type HistoryRow = { kind: "fill" | "curve" | "set" | "mark" | "note" | "excused"; value: unknown; logged_at: string; teacher_id?: string };

const trim = (n: number) => String(Math.round(n * 100) / 100);

function words(kind: HistoryRow["kind"], value: unknown, show: ShownAs): string {
  if (kind === "fill" || kind === "set") return value === null ? "Typed grade taken away" : `Grade entered: ${scoreText(Number(value), show)}`;
  if (kind === "curve") return value === null ? "Curve taken away" : `Curved: ${trim(Number(value))}% added`;
  if (kind === "excused") return value === null ? "Not excused anymore" : "Excused";
  if (kind === "note") return value === null ? "Note removed" : "Note saved";
  const mark = value as { mark?: string; percent?: number } | null;
  if (!mark) return "Status back to its own";
  if (mark.mark === "missing") return "Marked Missing";
  if (mark.mark === "none") return "Marked not late or missing";
  return Number(mark.percent) > 0 ? `Marked Late, ${trim(Number(mark.percent))}% off` : "Marked Late, nothing off";
}

/** Newest first; what one save changed is one line. `rows`: newest first. */
export function historyLines(rows: HistoryRow[], show: ShownAs): { at: string; text: string; by?: string }[] {
  const saves = new Map<string, Map<string, HistoryRow>>();
  for (const r of rows) {
    const save = saves.get(r.logged_at) ?? new Map<string, HistoryRow>();
    // Typed in an empty cell or over a score: the same thing to the teacher. A value beats a removal.
    const about = r.kind === "fill" ? "set" : r.kind;
    const other = save.get(about);
    if (!other || (other.value === null && r.value !== null)) save.set(about, r);
    saves.set(r.logged_at, save);
  }
  return [...saves].map(([at, save]) => {
    const all = [...save.values()].reverse();
    // Clearing a curve to type a grade isn't news of its own.
    const typed = all.some((r) => (r.kind === "set" || r.kind === "fill") && r.value !== null);
    const said = all.filter((r) => !(typed && r.value === null && r.kind !== "note"));
    const by = all[0]?.teacher_id;
    return { at, ...(by && { by }), text: said.map((r, i) => (i === 0 ? words(r.kind, r.value, show) : words(r.kind, r.value, show).replace(/^./, (c) => c.toLowerCase()))).join(", ") };
  });
}
