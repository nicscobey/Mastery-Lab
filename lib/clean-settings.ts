import { isSubmitChoice, SUBMIT_NOTE_MAX } from "@/lib/submit-by";
import { isDays, isShare } from "@/lib/after-score";
import { toPaperMinutes } from "@/lib/answer-files";
import { isCalculator } from "@/lib/assessment-page";
import { RELOAD } from "@/lib/db-errors";
import { cleanFileTypes, cleanRubric } from "@/lib/hand-in/settings";
import { INSTRUCTIONS_MAX_LENGTH, instructionsHasContent } from "@/lib/instructions";
import { isSheetId } from "@/lib/reference-sheets/registry";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { checkRubricUse } from "@/lib/rubric";
import { SPEEDS } from "@/lib/videos";
import { atMostTwoDecimals } from "@/lib/two-decimals";

// What a teacher can set on each kind of work, checked and cleaned on the
// server before the database checks it again. Used by each item's own autosave
// (lib/*-actions.ts) and by Save changes (lib/open-work-actions.ts), so a
// setting is checked the same way whichever saves it.

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type Cleaned = { clean: Record<string, unknown>; error?: undefined } | { clean?: undefined; error: string; retry: false };

// Its own, not lib/classes.ts's: that file only loads inside the app, and this one is tested on its own.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const invalid: Cleaned = { error: RELOAD, retry: false };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length > 0;

const BOOLEAN_KEYS = new Set(["shuffle_questions", "shuffle_choices", "one_at_a_time", "allow_back", "lock_on_leave", "show_answers", "practice_missed"]);

export function cleanAssessmentSettings(settings: unknown): Cleaned {
  if (!isObject(settings)) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "instructions_html") {
      if (typeof value !== "string") return invalid;
      const html = sanitizeRich(value, "full");
      if (html.length > INSTRUCTIONS_MAX_LENGTH) return { error: "These instructions are too long to save. Shorten them, or put the long part in a resource.", retry: false };
      clean.instructions_html = instructionsHasContent(html) ? html : "";
    } else if (key === "time_limit_minutes") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 300) return { error: "1 to 300 minutes.", retry: false };
      clean[key] = value;
    } else if (BOOLEAN_KEYS.has(key)) {
      if (typeof value !== "boolean") return invalid;
      clean[key] = value;
    } else if (key === "points_back") {
      if (!isShare(value)) return invalid;
      clean[key] = value;
    } else if (key === "points_back_days") {
      if (!isDays(value)) return invalid;
      clean[key] = value;
    } else if (key === "calculator") {
      if (!isCalculator(value)) return invalid;
      clean[key] = value;
    } else if (key === "reference_sheet_ids") {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && isSheetId(v))) return invalid;
      clean[key] = value;
    } else if (key === "results_release") {
      if (value !== "on_submit" && value !== "after_close" && value !== "manual") return invalid;
      clean[key] = value;
    } else if (key === "paper_upload_minutes") {
      if (value !== null && toPaperMinutes(value) === null) return { error: "1 to 120 minutes.", retry: false };
      clean[key] = value;
    } else if (key === "code_lock_after") {
      if (value !== null && (typeof value !== "number" || !Number.isInteger(value) || value < 3 || value > 20)) {
        return { error: "Use 3 to 20.", retry: false };
      }
      clean[key] = value;
    } else {
      return invalid;
    }
  }
  return { clean };
}

export function cleanPracticeSettings(settings: unknown): Cleaned {
  if (!isObject(settings)) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "instructions_html") {
      if (typeof value !== "string") return invalid;
      const html = sanitizeRich(value, "full");
      if (html.length > INSTRUCTIONS_MAX_LENGTH) return { error: "These instructions are too long to save. Shorten them, or put the long part in a resource.", retry: false };
      clean.instructions_html = instructionsHasContent(html) ? html : "";
    } else if (key === "calculator") {
      if (!isCalculator(value)) return invalid;
      clean[key] = value;
    } else if (key === "full_screen") {
      if (typeof value !== "boolean") return invalid;
      clean[key] = value;
    } else if (key === "reference_sheet_ids") {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && isSheetId(v))) return invalid;
      clean[key] = value;
    } else {
      return invalid;
    }
  }
  return { clean };
}

export function cleanHandInSettings(settings: unknown): Cleaned {
  if (!isObject(settings)) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "instructions") {
      if (typeof value !== "string") return invalid;
      if (value.length > 10000) return { error: "Keep the instructions to 10,000 characters or fewer.", retry: false };
      clean.instructions = value;
    } else if (key === "instructions_html") {
      if (typeof value !== "string") return invalid;
      const html = sanitizeRich(value, "full");
      if (html.length > INSTRUCTIONS_MAX_LENGTH) return { error: "These instructions are too long to save. Shorten them, or put the long part in a resource.", retry: false };
      clean.instructions_html = instructionsHasContent(html) ? html : "";
    } else if (key === "points") {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1000 || !atMostTwoDecimals(value)) {
        return { error: "Use a number of points from 0.01 to 1000.", retry: false };
      }
      clean.points = value;
    } else if (key === "rubric") {
      const rows = cleanRubric(value);
      if (typeof rows === "string") return { error: rows, retry: false };
      clean.rubric = rows;
    } else if (key === "rubric_use") {
      const use = value === null ? null : checkRubricUse(value);
      if (typeof use === "string") return { error: use, retry: false };
      clean.rubric_use = use;
    } else if (key === "photo_sharpness") {
      if (value !== "class" && value !== "normal" && value !== "relaxed" && value !== "off") return invalid;
      clean.photo_sharpness = value;
    } else if (key === "file_types") {
      const types = cleanFileTypes(value);
      if (!types) return { error: "Keep at least one file type, so students can hand something in.", retry: false };
      clean.file_types = types;
    } else if (key === "submit_by") {
      if (!isSubmitChoice(value)) return invalid;
      clean.submit_by = value;
    } else if (key === "submit_note") {
      if (typeof value !== "string") return invalid;
      const note = value.trim().replace(/\s+/g, " ");
      if (note.length > SUBMIT_NOTE_MAX) return { error: `Keep where to put it to ${SUBMIT_NOTE_MAX} characters or fewer.`, retry: false };
      clean.submit_note = note;
    } else if (key === "group_set_id") {
      if (value !== null && (typeof value !== "string" || !UUID.test(value))) return invalid;
      clean.group_set_id = value;
    } else {
      return invalid;
    }
  }
  return { clean };
}

const isSeconds = (v: unknown, min = 0) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= min && v <= 86400);

export function cleanVideoSettings(settings: unknown): Cleaned {
  if (!isObject(settings)) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "note") {
      if (typeof value !== "string") return invalid;
      if (value.length > 5000) return { error: "Keep the note to 5000 characters or fewer.", retry: false };
      clean.note = value;
    } else if (key === "start_seconds") {
      if (!isSeconds(value)) return { error: "Use a time like 1:30.", retry: false };
      clean[key] = value;
    } else if (key === "end_seconds") {
      if (!isSeconds(value, 1)) return { error: "Use a time like 4:05.", retry: false };
      clean[key] = value;
    } else if (key === "skip_mode") {
      if (value !== "watched" && value !== "free") return invalid;
      clean[key] = value;
    } else if (key === "max_speed") {
      if (!(SPEEDS as readonly number[]).includes(value as number)) return invalid;
      clean[key] = value;
    } else if (key === "captions_on" || key === "show_answer_after" || key === "rewatch_with_answers") {
      if (typeof value !== "boolean") return invalid;
      clean[key] = value;
    } else if (key === "tries_per_question") {
      if (value !== null && value !== 1 && value !== 2 && value !== 3) return invalid;
      clean[key] = value;
    } else if (key === "later_try_credit") {
      if (value !== "full" && value !== "half" && value !== "none") return invalid;
      clean[key] = value;
    } else {
      return invalid;
    }
  }
  return { clean };
}

const TEXT_MAX_LENGTH = 500_000;

/** A resource's title and text (null: that one isn't changing), and its words for search. */
export function cleanResourceText(change: unknown): Cleaned {
  if (typeof change !== "object" || change === null) return invalid;
  const { title: rawTitle, html: rawHtml } = change as { title?: unknown; html?: unknown };
  let title: string | null = null;
  if (rawTitle !== undefined) {
    if (typeof rawTitle !== "string") return invalid;
    title = rawTitle.trim();
    if (!title) return { error: "Give the resource a title.", retry: false };
    if (title.length > 200) return { error: "Keep the title to 200 letters or fewer.", retry: false };
  }
  let html: string | null = null;
  let text: string | null = null;
  if (rawHtml !== undefined) {
    if (typeof rawHtml !== "string") return invalid;
    html = sanitizeRich(rawHtml, "full");
    if (html.length > TEXT_MAX_LENGTH) return { error: "This resource is too long to save. Split it into two resources.", retry: false };
    text = richToPlain(html, "full").slice(0, 200_000);
  }
  return { clean: { title, html, text } };
}

/** The syllabus's text and its words for search. */
export function cleanSyllabusText(raw: unknown): Cleaned {
  if (typeof raw !== "string") return invalid;
  const html = sanitizeRich(raw, "full");
  if (html.length > TEXT_MAX_LENGTH) return { error: "The syllabus is too long to save. Move some of it into a resource.", retry: false };
  return { clean: { html, text: richToPlain(html, "full").slice(0, 200_000) } };
}
