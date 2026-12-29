"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { periodByPeriod } from "@/lib/assign-words";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain, type DbError } from "@/lib/db-errors";
import { getLab } from "@/lib/labs/registry";
import { isNoteKind } from "@/lib/unit-notes";
import { createClient } from "@/lib/supabase/server";

// Show / hide from the Units list (docs/units-page-design.md §1, U1). Nothing
// new is stored for an item: showing graded work to a period is today's
// "assign to periods" (a period that had it before gets the same row back,
// with its old dates), hiding it archives the period's row (students' work
// and grades are kept), and a resource has its flag. Every rule is the
// database's (each RPC checks the teacher); these check the shape of the
// input and turn errors into sentences.

export type VisibilityResult = {
  error?: string;
  /** Hiding needs the teacher's OK first: the question to ask. */
  confirm?: string;
  /** What happened, for the toast. */
  message?: string;
  ok?: boolean;
};

export type ShowInput = {
  /** The periods to show it to. */
  periodIds: string[];
  /** When it shows; null: now. */
  opensAt: string | null;
  /** Due (graded work); null: none (practice and labs are then not graded). */
  dueAt: string | null;
};

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);
const out = { error: RELOAD };

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Item = {
  id: string;
  kind: "practice" | "lab" | "test" | "video" | "handin" | "resource" | "heading" | "text" | "link" | "file" | "notes";
  reviewId: string | null;
  assessmentId: string | null;
  videoId: string | null;
  handInId: string | null;
  resourceId: string | null;
  /** A heading or text (U2), a link or a file (U3), or notes. */
  noteId: string | null;
  /** For a message about one of several. */
  title: string | null;
  /** In no category, in a class that has them: Not graded until it has one. */
  uncategorized: boolean;
};

/** Shown by a flag, to the whole class, at once: resources, headings, text, links, files and notes. */
const flagged = (kind: Item["kind"]) => kind === "resource" || isNoteKind(kind);

async function setFlag(supabase: Supabase, item: Item, visible: boolean): Promise<string | null> {
  const { error } =
    item.kind === "resource"
      ? await supabase.rpc("set_resource_visible", { p_resource_id: item.resourceId, p_visible: visible })
      : await supabase.rpc("set_unit_note_visible", { p_note_id: item.noteId, p_visible: visible });
  return error ? say(error) : null;
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/** Graded practice a student has started can't be closed before its due date (a database rule that keeps grades fair). */
const PRACTICE_WAITS =
  "Students have started this graded practice, so it can't be hidden before its due date: their grades stay fair. It can be hidden once the due date (and any extension) has passed.";

function say(error: DbError): string {
  if (/archived only after every effective deadline|cannot archive a graded assignment/.test(error.message)) return PRACTICE_WAITS;
  return explain(error);
}

async function loadItems(supabase: Supabase, courseId: string, activityIds: string[]): Promise<Item[] | null> {
  const [{ data, error }, categories] = await Promise.all([
    supabase
      .from("activities")
      .select("id, kind, review_id, assessment_id, video_id, hand_in_id, resource_id, note_id, lab_id, category_id, videos(title), hand_ins(title)")
      .eq("course_id", courseId)
      .in("id", activityIds),
    supabase.from("gradebook_categories").select("id").eq("course_id", courseId).limit(1),
  ]);
  if (error || categories.error || !data || data.length !== activityIds.length) return null;
  const titleOf = (x: unknown) => (x as { title: string } | null)?.title ?? null;
  return data.map((a) => ({
    id: a.id as string,
    kind: a.kind as Item["kind"],
    reviewId: (a.review_id as string | null) ?? null,
    assessmentId: (a.assessment_id as string | null) ?? null,
    videoId: (a.video_id as string | null) ?? null,
    handInId: (a.hand_in_id as string | null) ?? null,
    resourceId: (a.resource_id as string | null) ?? null,
    noteId: (a.note_id as string | null) ?? null,
    title: a.lab_id ? (getLab(a.lab_id as string)?.name ?? null) : (titleOf(a.videos) ?? titleOf(a.hand_ins)),
    uncategorized: a.category_id === null && (categories.data ?? []).length > 0,
  }));
}

/** An item's per-period rows: id, period, archived. */
async function rowsOf(supabase: Supabase, item: Item): Promise<{ id: string; periodId: string; archived: boolean }[] | null> {
  const query =
    item.kind === "practice"
      ? supabase.from("assignments").select("id, class_id, archived_at").eq("review_id", item.reviewId!)
      : item.kind === "test"
        ? supabase.from("assessment_assignments").select("id, class_id, archived_at").eq("assessment_id", item.assessmentId!)
        : item.kind === "lab"
          ? supabase.from("lab_assignments").select("id, class_id, archived_at").eq("activity_id", item.id)
          : item.kind === "video"
            ? supabase.from("video_assignments").select("id, class_id, archived_at").eq("video_id", item.videoId!)
            : item.kind === "handin"
              ? supabase.from("hand_in_assignments").select("id, class_id, archived_at").eq("hand_in_id", item.handInId!)
              : null;
  if (!query) return [];
  const { data, error } = await query;
  if (error) return null;
  return (data ?? []).map((r) => ({ id: r.id as string, periodId: r.class_id as string, archived: r.archived_at !== null }));
}

type Refused = { periodId: string; why: string }[];

/** What happened in each period, when one refused; null when none did. */
async function perPeriod(supabase: Supabase, done: "Hidden from" | "Shown to", periodIds: string[], refused: Refused): Promise<string | null> {
  if (refused.length === 0) return null;
  const { data } = await supabase.from("classes").select("id, name, section").in("id", periodIds);
  const labels = new Map((data ?? []).map((c) => [c.id as string, (c.section as string | null) ?? (c.name as string)]));
  const label = (id: string) => labels.get(id) ?? "a period";
  return periodByPeriod(done, periodIds.map(label), refused.map((r) => ({ label: label(r.periodId), why: r.why })));
}

/** Shows one item to the given periods. Returns what went wrong, or null. */
async function showOne(supabase: Supabase, item: Item, input: ShowInput): Promise<string | null> {
  if (flagged(item.kind)) return setFlag(supabase, item, true);
  const rows = await rowsOf(supabase, item);
  if (!rows) return TRY_AGAIN;
  if (item.kind === "practice") {
    const { data: review } = await supabase.from("reviews").select("status").eq("id", item.reviewId!).maybeSingle();
    if (review?.status === "draft") {
      const { error } = await supabase.rpc("publish_review", { p_review_id: item.reviewId });
      if (error) return say(error);
    }
  }
  const opensAt = input.opensAt ?? new Date().toISOString();
  const refused: Refused = [];
  for (const periodId of input.periodIds) {
    const row = rows.find((r) => r.periodId === periodId);
    if (row && !row.archived) continue; // already shown there
    let error: DbError | null = null;
    if (row) {
      // Shown there before: the same row comes back, with its dates.
      ({ error } =
        item.kind === "practice"
          ? await supabase.rpc("unarchive_assignment", { p_assignment_id: row.id })
          : item.kind === "test"
            ? await supabase.rpc("set_test_period_archived", { p_assignment_id: row.id, p_archived: false })
            : item.kind === "lab"
              ? await supabase.rpc("set_lab_assignment_archived", { p_lab_assignment_id: row.id, p_archived: false })
              : item.kind === "handin"
                ? await supabase.rpc("set_hand_in_assignment_archived", { p_assignment_id: row.id, p_archived: false })
                : await supabase.rpc("set_video_assignment_archived", { p_assignment_id: row.id, p_archived: false }));
    } else if (item.kind === "practice") {
      ({ error } = await supabase.rpc("create_assignment", {
        p_review_id: item.reviewId,
        p_class_id: periodId,
        p_mode: input.dueAt && !item.uncategorized ? "graded" : "formative",
        p_opens_at: opensAt,
        p_due_at: input.dueAt,
        p_questions_per_attempt: 10,
      }));
    } else if (item.kind === "test") {
      ({ error } = await supabase.rpc("assign_assessment", {
        p_assessment_id: item.assessmentId,
        p_class_id: periodId,
        p_opens_at: opensAt,
        p_due_at: input.dueAt,
        p_grade_locks_at: null,
        p_after_lock: "closed",
        p_due_day: null,
        p_due_rule: null,
        p_settings: null,
      }));
    } else if (item.kind === "lab") {
      ({ error } = await supabase.rpc("create_lab_assignment", {
        p_activity_id: item.id,
        p_class_id: periodId,
        p_opens_at: opensAt,
        p_due_at: input.dueAt,
        p_graded: input.dueAt !== null,
        p_completion: false,
      }));
    } else if (item.kind === "handin") {
      ({ error } = await supabase.rpc("assign_hand_in", {
        p_hand_in_id: item.handInId,
        p_class_id: periodId,
        p_opens_at: opensAt,
        p_due_at: input.dueAt,
        p_closes_at: null,
      }));
    } else {
      ({ error } = await supabase.rpc("assign_video", {
        p_video_id: item.videoId,
        p_class_id: periodId,
        p_opens_at: opensAt,
        p_due_at: input.dueAt,
      }));
    }
    if (error) refused.push({ periodId, why: say(error) });
  }
  return perPeriod(supabase, "Shown to", input.periodIds, refused);
}

/** How many students have work in an item's live rows (hiding asks first when any have). */
async function startedCount(supabase: Supabase, item: Item, liveIds: string[]): Promise<number | null> {
  if (liveIds.length === 0 || flagged(item.kind)) return 0;
  const table =
    item.kind === "practice"
      ? "practice_attempts"
      : item.kind === "test"
        ? "assessment_attempts"
        : item.kind === "lab"
          ? "lab_attempts"
          : item.kind === "handin"
            ? "hand_in_pages"
            : "video_progress";
  const { data, error } = await supabase.from(table).select("student_id").in("assignment_id", liveIds);
  if (error) return null;
  return new Set((data ?? []).map((r) => r.student_id as string)).size;
}

async function hideOne(supabase: Supabase, item: Item): Promise<string | null> {
  if (flagged(item.kind)) return setFlag(supabase, item, false);
  const rows = await rowsOf(supabase, item);
  if (!rows) return TRY_AGAIN;
  const live = rows.filter((r) => !r.archived);
  const refused: Refused = [];
  for (const row of live) {
    const { error } =
      item.kind === "practice"
        ? await supabase.rpc("archive_assignment", { p_assignment_id: row.id })
        : item.kind === "test"
          ? await supabase.rpc("set_test_period_archived", { p_assignment_id: row.id, p_archived: true })
          : item.kind === "lab"
            ? await supabase.rpc("set_lab_assignment_archived", { p_lab_assignment_id: row.id, p_archived: true })
            : item.kind === "handin"
              ? await supabase.rpc("set_hand_in_assignment_archived", { p_assignment_id: row.id, p_archived: true })
              : await supabase.rpc("set_video_assignment_archived", { p_assignment_id: row.id, p_archived: true });
    if (error) refused.push({ periodId: row.periodId, why: say(error) });
  }
  return perPeriod(supabase, "Hidden from", live.map((r) => r.periodId), refused);
}

function checkShow(input: ShowInput): string | null {
  if (!input || !Array.isArray(input.periodIds) || input.periodIds.length > 50 || !input.periodIds.every(isUuid)) return RELOAD;
  if (input.opensAt !== null && !isIso(input.opensAt)) return "Enter a valid date and time for when it shows.";
  if (input.dueAt !== null && !isIso(input.dueAt)) return "Enter a valid due date and time.";
  const opens = input.opensAt ? Date.parse(input.opensAt) : Date.now();
  if (input.dueAt !== null && Date.parse(input.dueAt) <= opens) return "Due has to be after it shows. Pick a later Due, or an earlier date.";
  return null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Show items to students: resources at once; graded work to the given
 * periods. Items that can't be shown are named; the rest are still shown.
 */
export async function showItems(courseId: string, activityIds: string[], input: ShowInput): Promise<VisibilityResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(activityIds) || activityIds.length === 0 || activityIds.length > 200 || !activityIds.every(isUuid)) return out;
  const bad = checkShow(input);
  if (bad) return { error: bad };
  const supabase = await createClient();
  const items = await loadItems(supabase, courseId, activityIds);
  if (!items) return out;
  if (input.periodIds.length === 0 && items.some((i) => !flagged(i.kind))) return { error: "Choose at least one period." };
  const failed: string[] = [];
  for (const item of items) {
    const problem = await showOne(supabase, item, input);
    if (problem) failed.push(items.length > 1 && item.title ? `${item.title}: ${problem}` : problem);
  }
  refresh(courseId);
  const shown = items.length - failed.length;
  if (failed.length) {
    const lead = items.length > 1 ? `Shown: ${shown} of ${items.length}. ` : "";
    return { error: `${lead}${[...new Set(failed)].join(" ")}`, message: shown ? "Shown to students" : undefined };
  }
  return { ok: true, message: items.length > 1 ? `${plural(shown, "item", "items")} shown to students` : "Shown to students" };
}

/**
 * Hide items from students. Students' work and grades are kept. When
 * students have started any of them, asks first (confirmed: false returns the
 * question; send confirmed: true to go ahead).
 */
export async function hideItems(courseId: string, activityIds: string[], confirmed: boolean): Promise<VisibilityResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(activityIds) || activityIds.length === 0 || activityIds.length > 200 || !activityIds.every(isUuid)) return out;
  const supabase = await createClient();
  const items = await loadItems(supabase, courseId, activityIds);
  if (!items) return out;
  if (!confirmed) {
    let started = 0;
    for (const item of items) {
      const rows = await rowsOf(supabase, item);
      const n = rows ? await startedCount(supabase, item, rows.filter((r) => !r.archived).map((r) => r.id)) : null;
      if (n === null) return { error: TRY_AGAIN };
      started += n;
    }
    if (started > 0) {
      return {
        confirm: `${plural(started, "student has", "students have")} started ${items.length === 1 ? "this" : "these"}. Hide ${items.length === 1 ? "it" : "them"} anyway? Their work and grades are kept.`,
      };
    }
  }
  const failed: string[] = [];
  for (const item of items) {
    const problem = await hideOne(supabase, item);
    if (problem) failed.push(items.length > 1 && item.title ? `${item.title}: ${problem}` : problem);
  }
  refresh(courseId);
  const hidden = items.length - failed.length;
  if (failed.length) {
    const lead = items.length > 1 ? `Hidden: ${hidden} of ${items.length}. ` : "";
    return { error: `${lead}${[...new Set(failed)].join(" ")}` };
  }
  return { ok: true, message: items.length > 1 ? `${plural(hidden, "item", "items")} hidden from students` : "Hidden from students" };
}

/** The unit eye: hidden, shown now, or shown from a date. */
export async function setUnitVisibility(
  courseId: string,
  unitId: string,
  state: { hidden: boolean; showsAt: string | null },
): Promise<VisibilityResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(unitId) || !state || typeof state.hidden !== "boolean") return out;
  if (state.showsAt !== null && !isIso(state.showsAt)) return { error: "Enter a valid date and time for when it shows." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_unit_visibility", { p_unit_id: unitId, p_hidden: state.hidden, p_shows_at: state.showsAt });
  if (error) return { error: say(error) };
  refresh(courseId);
  return {
    ok: true,
    message: state.hidden ? "Unit hidden from students" : state.showsAt && Date.parse(state.showsAt) > Date.now() ? "Unit shows on its date" : "Unit shown to students",
  };
}

/**
 * The unit ⋯ "Show the unit and everything in it": the unit now, and every
 * item in it to every live period, now. Periods that had an item before get
 * it back with their old dates; graded work never shown gets no Due (set it
 * on the item's page). Archived items stay as they are.
 */
export async function showUnitAndEverything(courseId: string, unitId: string, periodIds: string[]): Promise<VisibilityResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(unitId) || !Array.isArray(periodIds) || periodIds.length > 50 || !periodIds.every(isUuid)) return out;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_unit_visibility", { p_unit_id: unitId, p_hidden: false, p_shows_at: null });
  if (error) return { error: say(error) };
  const { data, error: listError } = await supabase.from("activities").select("id").eq("course_id", courseId).eq("unit_id", unitId).is("archived_at", null);
  if (listError) return { error: TRY_AGAIN };
  const ids = (data ?? []).map((a) => a.id as string);
  if (ids.length === 0) {
    refresh(courseId);
    return { ok: true, message: "Unit shown to students" };
  }
  const result = await showItems(courseId, ids, { periodIds, opensAt: null, dueAt: null });
  if (result.error) return { error: `The unit is shown. ${result.error}` };
  return { ok: true, message: `Unit and ${plural(ids.length, "item", "items")} shown to students` };
}
