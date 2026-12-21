// A hand-in's settings, shared by the teacher's page and the server actions
// (docs/hand-in-grader-calendar-design.md, Part 1).

export type RubricRow = { title: string; points: number };
export type Sharpness = "normal" | "relaxed" | "off";
export type SharpnessChoice = Sharpness | "class";

export const SHARPNESS_LABELS: Record<Sharpness, string> = {
  normal: "Normal",
  relaxed: "Relaxed",
  off: "Off",
};

export const SHARPNESS_HINTS: Record<Sharpness, string> = {
  normal: "Blurry or dark photos must be retaken before handing in.",
  relaxed: "Only very blurry or very dark photos must be retaken.",
  off: "Any photo can be handed in.",
};

export const HAND_IN_TABS = ["instructions", "settings", "periods", "results"] as const;
export type HandInTab = (typeof HAND_IN_TABS)[number];

export const HAND_IN_TAB_LABELS: Record<HandInTab, string> = {
  instructions: "Instructions",
  settings: "Settings",
  periods: "Periods & dates",
  results: "Results",
};

export function parseHandInTab(value: unknown, assigned: boolean): HandInTab {
  return typeof value === "string" && (HAND_IN_TABS as readonly string[]).includes(value)
    ? (value as HandInTab)
    : assigned
      ? "periods"
      : "instructions";
}

export const handInStatusTag = (assigned: number) =>
  assigned === 0 ? "Draft" : `Assigned · ${assigned} ${assigned === 1 ? "period" : "periods"}`;

/** Rubric rows checked and tidied, or a plain message saying what to fix. */
export function cleanRubric(value: unknown): RubricRow[] | string {
  if (!Array.isArray(value)) return "Reload the page and try again.";
  if (value.length > 20) return "A rubric can have at most 20 rows.";
  const rows: RubricRow[] = [];
  for (const row of value) {
    const title = typeof row?.title === "string" ? row.title.trim().replace(/\s+/g, " ") : "";
    const points = row?.points;
    if (!title) return "Give each rubric row a name.";
    if (title.length > 200) return "Keep each rubric row's name to 200 characters or fewer.";
    if (typeof points !== "number" || !Number.isFinite(points) || points <= 0 || points > 1000 || Math.round(points * 100) !== points * 100) {
      return "Rubric points must be more than 0 and at most 1000.";
    }
    rows.push({ title, points });
  }
  if (rows.reduce((n, r) => n + r.points, 0) > 1000) return "The rubric's points can add up to at most 1000.";
  return rows;
}

/** "10 points", "1 point", "12.5 points". */
export const pointsText = (n: number) => `${Number(n.toFixed(2))} ${n === 1 ? "point" : "points"}`;

/** Settings tab's status line: "10 points · no rubric · photo check Normal (class)". */
export function settingsSummary(points: number, rubric: RubricRow[], choice: SharpnessChoice, classValue: Sharpness): string {
  const check = choice === "class" ? `${SHARPNESS_LABELS[classValue]} (class setting)` : SHARPNESS_LABELS[choice];
  return [pointsText(points), rubric.length ? `rubric of ${rubric.length} ${rubric.length === 1 ? "row" : "rows"}` : "no rubric", `photo check ${check}`].join(" · ");
}

/** The most pages a hand-in can have. */
export const MAX_PAGES = 20;
/** The largest file the bucket takes (15 MB). */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
