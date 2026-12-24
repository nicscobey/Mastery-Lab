// A Canvas course's grade setup (docs/canvas-grade-setup-design.md):
// assignment groups and their weights, the late policy, and each item's group,
// points and due date. Pure. The first half reads the export's XML; the second
// is what STEMwise suggests, as the review page shows it.

import { readRubricLink, type RubricLink } from "./rubrics";
import { child, childrenNamed, textOf, type XmlNode } from "./xml";
import { MAX_CATEGORIES } from "@/lib/gradebook";
import { policyIsOn, type LatePolicy } from "@/lib/late-policy";

/** How a Canvas assignment is graded. */
export type ItemGrade = {
  /** The assignment group's id; null: in none. */
  group: string | null;
  points: number | null;
  dueAt: string | null;
  /** Canvas's grading type: points, percent, pass_fail, letter_grade, gpa_scale, not_graded. */
  type: string;
  /** Counts in Canvas's class grade. */
  counts: boolean;
  /** The rubric it's scored with. */
  rubric?: RubricLink;
};
export type CanvasGroup = { id: string; title: string; weight: number; dropLowest: number };
export type CanvasGrades = {
  groups: CanvasGroup[];
  /** Canvas weights its groups; otherwise every point counts the same. */
  weighted: boolean;
  /** Canvas's late policy as STEMwise's; null: Canvas has none turned on. */
  late: LatePolicy | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const between = (s: string, low: number, high: number) => {
  const n = Number(s);
  return s !== "" && Number.isFinite(n) ? round2(Math.min(high, Math.max(low, n))) : low;
};
const yes = (node: XmlNode | undefined, key: string) => textOf(node, key) === "true";

/** A Canvas time, as an ISO time. Canvas writes UTC, with or without the Z. */
export function canvasTime(text: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text.trim());
  if (!m) return null;
  const at = new Date(`${m[1]}T${m[2]}${m[3] ?? "Z"}`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

export function readCanvasGrades(groups: XmlNode | undefined, late: XmlNode | undefined, settings: XmlNode | undefined): CanvasGrades {
  return {
    groups: childrenNamed(groups, "assignmentGroup")
      .map((g, i) => ({ g, i, position: Number(textOf(g, "position")) || i + 1 }))
      .sort((a, b) => a.position - b.position || a.i - b.i)
      .slice(0, 200)
      .map(({ g, i }) => ({
        id: (g.attrs.identifier || `group-${i + 1}`).slice(0, 100),
        title: textOf(g, "title").replace(/\s+/g, " ").trim().slice(0, 60).trim() || `Group ${i + 1}`,
        weight: between(textOf(g, "group_weight"), 0, 100),
        dropLowest: Math.floor(
          childrenNamed(child(g, "rules"), "rule").reduce((n, r) => (textOf(r, "drop_type") === "drop_lowest" ? between(textOf(r, "drop_count"), 0, 20) : n), 0),
        ),
      })),
    weighted: textOf(settings, "group_weighting_scheme") === "percent",
    late: readLatePolicy(late),
  };
}

function readLatePolicy(x: XmlNode | undefined): LatePolicy | null {
  const missing = yes(x, "missing_submission_deduction_enabled");
  const late = yes(x, "late_submission_deduction_enabled");
  if (!missing && !late) return null;
  return {
    missing_on: missing,
    // Canvas says what's taken off; STEMwise, what's left.
    missing_percent: missing ? round2(100 - between(textOf(x, "missing_submission_deduction"), 0, 100)) : 0,
    // With nothing taken off in Canvas, late work keeps its full score, so it does here.
    late_on: true,
    late_percent: late ? between(textOf(x, "late_submission_deduction"), 0, 100) : 0,
    late_interval: textOf(x, "late_submission_interval") === "hour" ? "hour" : "day",
    lowest_percent: late && yes(x, "late_submission_minimum_percent_enabled") ? between(textOf(x, "late_submission_minimum_percent"), 0, 100) : 0,
  };
}

/** From an <assignment> (its own file, or the one inside a quiz's). */
export function readItemGrade(a: XmlNode | undefined): ItemGrade | null {
  if (!a) return null;
  const rubric = readRubricLink(a);
  const type = textOf(a, "grading_type").slice(0, 40) || "points";
  const text = textOf(a, "points_possible");
  const points = text !== "" && Number.isFinite(Number(text)) ? round2(Number(text)) : null;
  return {
    group: textOf(a, "assignment_group_identifierref").slice(0, 100) || null,
    points,
    dueAt: canvasTime(textOf(a, "due_at")),
    type,
    ...(rubric ? { rubric } : {}),
    counts: type !== "not_graded" && !yes(a, "omit_from_final_grade") && !/not_graded/.test(textOf(a, "submission_types")),
  };
}

// ---- What STEMwise suggests ----------------------------------------------------

/** One Canvas group on the review page. */
export type CategoryChoice = {
  source_id: string;
  /** Its name in Canvas, and the one it gets. */
  canvas: string;
  name: string;
  weight: number;
  drop: number;
  include: boolean;
  /** Goes in a category the class already has. */
  existing_id: string | null;
};
export type GradeSetup = {
  weighted: boolean;
  categories: CategoryChoice[];
  late: LatePolicy | null;
  use_late: boolean;
  use_points: boolean;
  use_due: boolean;
};

const RESERVED = "not graded";

/**
 * Groups with something in them become categories. One worth 0% (Canvas's way
 * to keep things out of the grade) does too: its items can be assigned and
 * scored like any other, and count for nothing. An empty one starts unticked.
 * `used`: the groups of the items that can come over.
 */
export function planGradeSetup(grades: CanvasGrades, used: (string | null)[]): GradeSetup | null {
  if (grades.groups.length === 0 && !grades.late) return null;
  const counts = new Map<string, number>();
  for (const id of used) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  const names = new Set([RESERVED]);
  let on = 0;
  const categories = grades.groups.map((g) => {
    let name = g.title;
    for (let n = 2; names.has(name.toLowerCase()); n += 1) name = `${g.title.slice(0, 54).trim()} (${n})`;
    names.add(name.toLowerCase());
    const include = (counts.get(g.id) ?? 0) > 0 && on < MAX_CATEGORIES;
    if (include) on += 1;
    return { source_id: g.id, canvas: g.title, name, weight: grades.weighted ? g.weight : 0, drop: g.dropLowest, include, existing_id: null };
  });
  return { weighted: grades.weighted, categories, late: grades.late, use_late: grades.late !== null, use_points: true, use_due: true };
}

/** What's wrong with the choices, in words; null: nothing. `has`: the class's own categories. */
export function setupProblem(setup: GradeSetup, has: { id: string; name: string }[]): string | null {
  const fresh = setup.categories.filter((c) => c.include && !c.existing_id);
  if (has.length + fresh.length > MAX_CATEGORIES) return `A class can have ${MAX_CATEGORIES} grade categories. Untick some.`;
  const names = new Set(has.map((c) => c.name.trim().toLowerCase()));
  for (const c of fresh) {
    const name = c.name.trim().toLowerCase();
    if (!name) return "Give each grade category a name.";
    if (name === RESERVED) return "A grade category can't be called “Not graded”.";
    if (names.has(name)) return `Two grade categories are called “${c.name.trim()}”. Rename one, or put both in the same one.`;
    names.add(name);
  }
  return null;
}

const pct = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** A late policy in a sentence or two. */
export function lateWords(p: LatePolicy | null): string {
  if (!p || !policyIsOn(p)) return "No points once it's late.";
  const late = !p.late_on
    ? "No points once it's late."
    : p.late_percent === 0
      ? "Late work keeps full credit."
      : `${pct(p.late_percent)} off for each ${p.late_interval} late${p.lowest_percent > 0 ? `, never below ${pct(p.lowest_percent)}` : ""}.`;
  return p.missing_on ? `${late} Missing work counts as ${pct(p.missing_percent)}.` : late;
}
