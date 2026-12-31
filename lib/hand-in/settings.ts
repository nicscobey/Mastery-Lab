import { SUBMIT_WORDS, takesFiles, type SubmitChoice } from "@/lib/submit-by";
import { atMostTwoDecimals } from "@/lib/two-decimals";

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

/** What students can hand in (docs/hand-in-file-types-design.md). The database stores these words, in this order. */
export const FILE_TYPES = ["photo", "pdf", "word"] as const;
export type FileType = (typeof FILE_TYPES)[number];
/** A new class starts with these. */
export const FIRST_FILE_TYPES: FileType[] = ["photo", "pdf"];

export const FILE_TYPE_LABELS: Record<FileType, string> = { photo: "Photos", pdf: "PDF files", word: "Word files" };
export const FILE_TYPE_NOTES: Record<FileType, string> = {
  photo: "Taken with a phone or a computer's camera, or chosen (JPG, PNG or HEIC).",
  pdf: "Each page of the PDF becomes a page of the hand-in.",
  word: "Turned into pages you can mark up, and you can download the original (.docx).",
};

/** For a file input's `accept`. */
export const ACCEPT: Record<FileType, string> = {
  photo: "image/jpeg,image/png,image/heic,image/heif,.heic,.heif",
  pdf: "application/pdf",
  word: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Known types only, each once, in the usual order. Null when none is left. */
export function cleanFileTypes(value: unknown): FileType[] | null {
  if (!Array.isArray(value) || value.some((v) => !(FILE_TYPES as readonly unknown[]).includes(v))) return null;
  const types = FILE_TYPES.filter((t) => value.includes(t));
  return types.length ? types : null;
}

const listed = (words: string[], last: string) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`);

/** "Photos and PDF files". */
export function fileTypesText(types: readonly FileType[]): string {
  const text = listed(FILE_TYPES.filter((t) => types.includes(t)).map((t) => (t === "photo" ? "photos" : FILE_TYPE_LABELS[t])), "and");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** For students: "JPG, PNG, HEIC, PDF or Word (.docx)". */
export const fileKindsText = (types: readonly FileType[]) =>
  listed([...(types.includes("photo") ? ["JPG", "PNG", "HEIC"] : []), ...(types.includes("pdf") ? ["PDF"] : []), ...(types.includes("word") ? ["Word (.docx)"] : [])], "or");

/** What to add, said above the buttons while there are no pages. */
export function addWorkText(types: readonly FileType[]): string {
  const files = listed([...(types.includes("pdf") ? ["PDF"] : []), ...(types.includes("word") ? ["Word file"] : [])], "or");
  if (!types.includes("photo")) return `Add your work as a ${files}.`;
  return files ? `Take a photo of each page of your work, or choose a ${files}.` : "Take a photo of each page of your work.";
}

export const sameFileTypes = (a: readonly FileType[], b: readonly FileType[]) => FILE_TYPES.every((t) => a.includes(t) === b.includes(t));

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
    if (typeof points !== "number" || !Number.isFinite(points) || points <= 0 || points > 1000 || !atMostTwoDecimals(points)) {
      return "Rubric points must be more than 0 and at most 1000.";
    }
    rows.push({ title, points });
  }
  if (rows.reduce((n, r) => n + r.points, 0) > 1000) return "The rubric's points can add up to at most 1000.";
  return rows;
}

/** "10 points", "1 point", "12.5 points". */
export const pointsText = (n: number) => `${Number(n.toFixed(2))} ${n === 1 ? "point" : "points"}`;

/** Settings tab's status line: "10 points · no rubric · photos and PDF files · photo check Normal (class setting)". */
export function settingsSummary(points: number, rubricRows: number, choice: SharpnessChoice, classValue: Sharpness, types: readonly FileType[] = FIRST_FILE_TYPES, submitBy: SubmitChoice = "online"): string {
  const check = choice === "class" ? `${SHARPNESS_LABELS[classValue]} (class setting)` : SHARPNESS_LABELS[choice];
  return [
    ...(submitBy === "online" ? [] : [SUBMIT_WORDS[submitBy]]),
    pointsText(points),
    rubricRows ? `rubric of ${rubricRows} ${rubricRows === 1 ? "row" : "rows"}` : "no rubric",
    ...(takesFiles(submitBy) ? [fileTypesText(types).replace(/^Photos/, "photos"), ...(types.includes("photo") ? [`photo check ${check}`] : [])] : []),
  ].join(" · ");
}

/** The most pages a hand-in can have. */
export const MAX_PAGES = 20;
/** The largest file the bucket takes (15 MB). */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
