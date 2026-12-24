import { toLetters, type Letters } from "@/lib/letters";
import { lateChoiceOf, lateScore, latePoints, toLatePolicy, type LatePolicy } from "@/lib/late-policy";

// The Syllabus tab (docs/resources-design.md §4, R4): the teacher's own text,
// then blocks STEMwise fills in from the class's settings, read live so
// they're never typed twice: how grades are worked out, the late and missing
// work policy, and (if the teacher wants) the list of units.

export type Syllabus = {
  /** Null: the class has no syllabus yet. */
  id: string | null;
  html: string;
  visible: boolean;
  showGrading: boolean;
  showLate: boolean;
  showUnits: boolean;
  updatedAt: string | null;
  weighted: boolean;
  categories: { name: string; weight: number; drop?: number }[];
  /** The letter scale; null when the class shows no letters. */
  letters: Letters | null;
  /** The policy grading uses; null when none is applied. */
  late: LatePolicy | null;
  units: string[];
};

/** syllabus_of's answer, as the pages use it; null stays null (a student and a draft). */
export function toSyllabus(raw: unknown): Syllabus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    id: typeof r.id === "string" ? r.id : null,
    html: typeof r.body_html === "string" ? r.body_html : "",
    visible: r.visible === true,
    showGrading: r.show_grading !== false,
    showLate: r.show_late !== false,
    showUnits: r.show_units === true,
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
    weighted: r.weighted === true,
    categories: list<{ name: unknown; weight: unknown; drop?: unknown }>(r.categories).map((c) => ({ name: String(c.name), weight: Number(c.weight), drop: Number(c.drop ?? 0) })),
    letters: toLetters(r.letters),
    late: r.late && typeof r.late === "object" ? toLatePolicy(r.late) : null,
    units: list<unknown>(r.units).map(String),
  };
}

const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(/\.0$/, "")}%`;

/** How the grade is worked out, in plain words for students and observers. */
export function gradingLines(s: Pick<Syllabus, "weighted" | "categories">): string[] {
  if (s.categories.length === 0) return ["Your grade is the points you earn out of the points possible, so bigger items count more."];
  if (!s.weighted) {
    return [`Graded work is grouped as ${listWords(s.categories.map((c) => c.name))}. Your grade is the points you earn out of the points possible, so bigger items count more.`];
  }
  return ["Your grade is made of these parts:"];
}

/** The late and missing work policy, in plain words. */
export function latePolicyLines(p: LatePolicy | null): string[] {
  if (!p || (!p.late_on && !p.missing_on)) return ["Late work gets no credit until your teacher changes the grade. Hand everything in by its due date."];
  const lines: string[] = [];
  if (p.missing_on) {
    lines.push(`Work not handed in by its due date counts as ${pct(p.missing_percent)} until you hand it in.`);
  }
  if (lateChoiceOf(p) === "full") lines.push("Late work gets full credit, and it's marked Late.");
  if (p.late_on && p.late_percent > 0) {
    const unit = p.late_interval === "hour" ? "hour" : "day";
    lines.push(`Late work loses ${pct(p.late_percent)} for each ${unit} (or part of ${unit === "hour" ? "an" : "a"} ${unit}) it's late.`);
    if (p.lowest_percent > 0) lines.push(`Late work never goes below ${pct(p.lowest_percent)}.`);
    const ms = 2 * (unit === "hour" ? 3_600_000 : 86_400_000);
    lines.push(`For example, a 90% handed in two ${unit}s late becomes ${pct(lateScore(p, 90, latePoints(p, ms)))}.`);
    lines.push("For practice, only what you finish after the due date loses points.");
  }
  return lines;
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
