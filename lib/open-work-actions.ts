"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import {
  cleanAssessmentSettings,
  cleanHandInSettings,
  cleanPracticeSettings,
  cleanResourceText,
  cleanSyllabusText,
  cleanVideoSettings,
  type Cleaned,
} from "@/lib/clean-settings";
import { RELOAD, saveError } from "@/lib/db-errors";
import { keepNewerSlide, slideForDatabase, SLIDE_COLUMNS, toSlides, type Slide, type SlideRow } from "@/lib/made-notes";
import { keepNewer, keepNewerIds, keepNewerItems } from "@/lib/keep-newer";
import { toAttemptCounts, toAttemptsAllowed, toAttemptWait } from "@/lib/gradebook";
import { OPEN_WORK_KINDS, sameValue, type HeldEdit, type OpenWorkKind } from "@/lib/open-work";
import { toPlace } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";
import { itemRows, itemsPayload, readItems, type BuilderItem, type ItemRow } from "@/lib/test-rules";

// Save changes (docs/ux-principles.md §5): every waiting edit on open work,
// checked here as its own autosave checks it, then saved in one transaction
// (save_open_work, migration 20270411120000): all of them or none.

type Edit = { op: string; value: unknown; was?: unknown };
type Ready = { value: unknown; error?: undefined } | { error: string; value?: undefined };

const outOfDate = { error: RELOAD };
const isKind = (v: unknown): v is OpenWorkKind => (OPEN_WORK_KINDS as readonly unknown[]).includes(v);
const isId = (v: unknown): v is string => typeof v === "string" && isUuid(v);
const isIds = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isId) && new Set(v).size === v.length;
const cleaned = (c: Cleaned): Ready => (c.clean ? { value: c.clean } : { error: c.error });

/** One edit, checked and as the database wants it. */
function ready(kind: OpenWorkKind, { op, value }: Edit): Ready {
  const v = value as Record<string, unknown> | null;
  switch (op) {
    case "settings":
      if (kind === "test") return cleaned(cleanAssessmentSettings(value));
      if (kind === "practice") return cleaned(cleanPracticeSettings(value));
      if (kind === "handin") return cleaned(cleanHandInSettings(value));
      return kind === "video" ? cleaned(cleanVideoSettings(value)) : outOfDate;
    case "category":
      return value === null || isId(value) ? { value } : outOfDate;
    case "points":
      return typeof value === "number" && Number.isFinite(value) ? { value } : outOfDate;
    case "term":
      return value === null || (value !== 20 && toPlace(value) === value) ? { value } : outOfDate;
    case "items": {
      const items = readItems(value, isUuid);
      return items ? { value: itemsPayload(items) } : outOfDate;
    }
    case "attempts":
      return v && toAttemptsAllowed(v.allowed) === v.allowed && toAttemptWait(v.wait) === v.wait ? { value: { allowed: v.allowed, wait: v.wait } } : outOfDate;
    case "attempt_counts":
      return toAttemptCounts(value) === value ? { value } : outOfDate;
    case "code":
      return value === null || (typeof value === "string" && value.length <= 40) ? { value } : outOfDate;
    case "skills":
      if (!isIds(value, 100)) return outOfDate;
      return value.length > 0 ? { value } : { error: "A practice needs at least one skill." };
    case "release":
      return ["class", "on_grade", "after_close", "manual"].includes(value as string) ? { value: value === "class" ? null : value } : outOfDate;
    case "question_time":
      return v && isId(v.id) && Number.isInteger(v.at) && (v.at as number) >= 0 ? { value: { id: v.id, at: v.at } } : outOfDate;
    case "text":
      return kind === "resource" ? cleaned(cleanResourceText(value)) : cleaned(cleanSyllabusText(v?.html));
    case "slide": {
      if (kind !== "notes" || !v || !isId(v.id)) return outOfDate;
      const r = slideForDatabase(v);
      return "error" in r ? r : { value: { id: v.id, ...r.value } };
    }
    case "pinned":
      return typeof value === "boolean" ? { value } : outOfDate;
    case "links":
      return isIds(value, 200) ? { value } : outOfDate;
    case "options": {
      const known = ["show_grading", "show_late", "show_units"];
      return v && Object.entries(v).every(([k, x]) => known.includes(k) && typeof x === "boolean") ? { value: v } : outOfDate;
    }
    default:
      return outOfDate;
  }
}

export type SaveChangesResult =
  /**
   * Saved. `note`: what about it students don't see yet, or in some periods never.
   * `kept`: edits saved with another window's part in them, as they are now.
   */
  | { ok: true; version: string; note: string | null; kept: { at: number; value: unknown }[] }
  /** Changed in another window since this page loaded it. Nothing saved. */
  | { changed: true }
  /** Nothing saved. `at`: the edit that stopped it. */
  | { error: string; at: number | null };

type Client = Awaited<ReturnType<typeof createClient>>;
type Attempts = { allowed: number | null; wait: string };

/**
 * An edit of several things in one (a list, or attempts and their wait), with
 * what another window changed in it since `was`. The value as the page has it.
 */
async function withNewer(supabase: Client, kind: OpenWorkKind, itemId: string, { op, value, was }: Edit): Promise<Ready> {
  if (was === undefined) return { value };
  if (op === "items" && kind === "test") {
    const known = readItems(was, isUuid);
    if (!known) return outOfDate;
    const { data, error } = await supabase.from("assessment_items").select("kind, question_id, objective_id, draw_count, points").eq("assessment_id", itemId).order("position");
    return error ? saveError(error) : { value: keepNewerItems(known, value as BuilderItem[], itemRows(data as ItemRow[])) };
  }
  if (op === "skills" && kind === "practice") {
    if (!isIds(was, 100)) return outOfDate;
    const { data, error } = await supabase.from("review_objectives").select("objective_id").eq("review_id", itemId).order("position");
    return error ? saveError(error) : { value: keepNewerIds(was, value as string[], data.map((x) => x.objective_id as string)) };
  }
  if (op === "links" && kind === "resource") {
    if (!isIds(was, 200)) return outOfDate;
    const { data, error } = await supabase.from("resource_links").select("activity_id").eq("resource_id", itemId).order("position").order("activity_id");
    return error ? saveError(error) : { value: keepNewerIds(was, value as string[], data.map((x) => x.activity_id as string)) };
  }
  if (op === "slide" && kind === "notes") {
    const [mine, before] = [value as Slide, was as Slide];
    const { data, error } = await supabase.from("note_slides").select(SLIDE_COLUMNS).eq("note_id", itemId).eq("id", mine.id).maybeSingle();
    if (error) return saveError(error);
    if (!data) return { error: "It was removed somewhere else, so this change can’t be saved. Choose “Cancel just that one”, then reload the page." };
    // Both changed the same one: this page's replaces it, as the page says.
    return { value: keepNewerSlide(before, mine, toSlides([data as SlideRow])[0]) };
  }
  if (op === "attempts" && kind === "test") {
    const { data, error } = await supabase.from("assessments").select("attempts_allowed, attempt_wait").eq("id", itemId).single();
    if (error) return saveError(error);
    // Both changed the same one: this page's replaces it, as the page says.
    return { value: keepNewer(was as Attempts, value as Attempts, { allowed: data.attempts_allowed, wait: data.attempt_wait }) ?? value };
  }
  return { value };
}

/** Another window can save between reading its part and saving over it. */
const TRIES = 4;

/** "Save changes". `version`: the work as this page first saw it; `anyway`: save over a change from another window. */
export async function saveOpenWork(courseId: string, kind: OpenWorkKind, itemId: string, edits: Edit[], version: string, anyway: boolean): Promise<SaveChangesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isKind(kind) || !isUuid(itemId) || !Array.isArray(edits) || edits.length === 0 || edits.length > 300 || typeof version !== "string" || typeof anyway !== "boolean") {
    return { error: RELOAD, at: null };
  }
  for (const [at, edit] of edits.entries()) {
    if (!edit || typeof edit.op !== "string") return { error: RELOAD, at };
    const r = ready(kind, edit);
    if (r.error !== undefined) return { error: r.error, at };
  }
  const supabase = await createClient();
  const parts = edits.some((e) => e.was !== undefined);
  let result: { changed?: boolean; version?: string; kept?: string[] } = {};
  let kept: { at: number; value: unknown }[] = [];
  for (let tries = 1; tries <= TRIES; tries++) {
    // The version first, then the lists: the save below goes through only if
    // the work is still that version, so nothing newer than what was read is lost.
    let over = version;
    if (parts) {
      const { data, error } = await supabase.rpc("open_work_version", { p_kind: kind, p_item_id: itemId });
      if (error) return { error: saveError(error).error, at: null };
      if (data !== version && !anyway) return { changed: true };
      over = data as string;
    }
    const send: Edit[] = [];
    kept = [];
    for (const [at, edit] of edits.entries()) {
      const merged = await withNewer(supabase, kind, itemId, edit);
      if (merged.error !== undefined) return { error: merged.error, at };
      if (!sameValue(merged.value, edit.value)) kept.push({ at, value: merged.value });
      const r = ready(kind, { op: edit.op, value: merged.value });
      if (r.error !== undefined) return { error: r.error, at };
      send.push({ op: edit.op, value: r.value });
    }
    const { data, error } = await supabase.rpc("save_open_work", { p_kind: kind, p_item_id: itemId, p_edits: send, p_version: over, p_anyway: anyway && !parts });
    if (error) {
      const at = /^edit (\d+)$/.exec(error.details ?? "")?.[1];
      return { error: saveError(error).error, at: at === undefined ? null : Number(at) };
    }
    result = data as typeof result;
    if (!result.changed || !anyway) break;
  }
  if (result.changed) return { changed: true };
  // Its name and points show on the unit board and Grades, and all of it to students.
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/resources", "layout");
  revalidatePath("/");
  const stays = result.kept ?? [];
  let note = stays.length > 0 ? `${stays.join(", ")} ${stays.length === 1 ? "keeps" : "keep"} the removed skill: students there have practiced it.` : null;
  // Once students have answered, what a later try earns changes scores they already have: that has its own question.
  if (kind === "video" && edits.some((e) => e.op === "settings" && "later_try_credit" in (e.value as object))) {
    const { data: pending } = await supabase.rpc("video_pending_of", { p_video_id: itemId });
    if (((pending as { waiting?: number } | null)?.waiting ?? 0) > 0) note = "What a later try earns would change scores students already have. Choose at the top of the page whether to apply it.";
  }
  return { ok: true, version: result.version ?? "", note, kept };
}

/** Keeps the page's waiting edits, in case the browser closes (an empty list: there are none now). */
export async function keepUnsavedEdits(kind: OpenWorkKind, itemId: string, edits: HeldEdit[], version: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isKind(kind) || !isUuid(itemId) || !Array.isArray(edits) || typeof version !== "string") return outOfDate;
  const supabase = await createClient();
  const { error } = await supabase.rpc("keep_unsaved_edits", { p_kind: kind, p_item_id: itemId, p_edits: edits, p_version: version });
  return error ? { error: saveError(error).error } : {};
}

/** The work as it is now, after this page saved something of its own. */
export async function openWorkVersion(kind: OpenWorkKind, itemId: string): Promise<string | null> {
  await requireTeacher();
  if (!isKind(kind) || !isUuid(itemId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("open_work_version", { p_kind: kind, p_item_id: itemId });
  return typeof data === "string" ? data : null;
}
