import type { Progress } from "@/lib/labs/titration/progress";
import { parseRows } from "./saved";

// Where a saved density attempt is, for the Continue card and "Your
// attempts", from its saved data table: "Sample 2 of 3", "Calculations";
// free play, how many samples are measured.

export function densityProgressOf(mode: "guided" | "free_play", trials: unknown): Progress {
  const rows = parseRows(trials);
  const filled = rows.reduce((n, r) => n + (r.massG !== null ? 1 : 0) + (r.initialML !== null ? 1 : 0) + (r.finalML !== null ? 1 : 0), 0);
  const measured = rows.filter((r) => r.massG !== null && r.initialML !== null && r.finalML !== null).length;
  if (mode === "free_play") {
    return { label: measured === 0 ? "No samples measured yet" : `${measured} ${measured === 1 ? "sample" : "samples"} measured`, percent: null };
  }
  if (filled === 0) return { label: "Getting set up", percent: 0 };
  if (measured === rows.length) return { label: "Calculations", percent: 90 };
  return { label: `Sample ${measured + 1} of ${rows.length}`, percent: Math.round((filled / (rows.length * 3)) * 90) };
}
