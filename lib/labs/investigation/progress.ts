import type { Progress } from "@/lib/labs/titration/progress";
import { SUBSTANCES, isSub, isTest, type SubId, type TestId } from "./constants";
import type { State } from "./model";

// The tests done so far, saved with the attempt as its results table
// (`trials`), and where that puts it, for "Continue" and "Your attempts".

export type TestRow = { test: TestId; out: SubId[] };
export const testRows = (s: State): TestRow[] => s.ran.map((test) => ({ test, out: SUBSTANCES.filter((x) => s.out[x] === test) }));

export function investigationProgress(trials: unknown): Progress {
  const rows = (Array.isArray(trials) ? trials : []).filter((r): r is TestRow => typeof r === "object" && r !== null && isTest(r.test) && Array.isArray(r.out));
  const left = SUBSTANCES.length - new Set(rows.flatMap((r) => r.out).filter(isSub)).size;
  if (!rows.length) return { label: "Planning the first test", percent: 0 };
  if (left <= 1) return { label: "Making the case", percent: 90 };
  return { label: `${rows.length} ${rows.length === 1 ? "test" : "tests"} done, ${left} still possible`, percent: Math.round(((SUBSTANCES.length - left) / (SUBSTANCES.length - 1)) * 80) };
}
