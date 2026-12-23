"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { planChange, type ClassChange, type PlanClass } from "@/lib/apply-to-classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { classLabel } from "@/lib/paths";
import { practiceHome } from "@/lib/practice-home";
import { allowedSheets } from "@/lib/reference-sheets/registry";
import { createClient } from "@/lib/supabase/server";

// Times arrive as ISO strings: the browser converts the teacher's local
// date-time inputs before submitting. Every rule (published review, pool
// size, graded deadlines only move later, settings locked after the first
// attempt) is enforced by the database RPCs.

export type FormState = { error?: string; saved?: boolean } | undefined;

/** What happened in each class when one change went to several (design §2, §3). */
export type ClassResult = { label: string; outcome: "saved" | "same" | "skipped" | "failed"; reason?: string };
export type ClassResults = { results: ClassResult[] } | { error: string };

type Supabase = Awaited<ReturnType<typeof createClient>>;

const isIso = (v: string) => v !== "" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

/**
 * Every page that shows a period's settings: the practice page and its period
 * page (all under the class), Home, and the students' assignment page.
 */
function refresh(assignmentId: string) {
  revalidatePath("/");
  revalidatePath("/classes", "layout");
  revalidatePath(`/assignments/${assignmentId}`);
}

/** The checked "Reference sheets allowed" boxes; ids not in the registry are dropped. */
function readReferenceSheets(formData: FormData) {
  return allowedSheets(formData.getAll("referenceSheets"));
}

function readQuestionsPerAttempt(formData: FormData): number | null {
  const n = Number(formData.get("questionsPerAttempt"));
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
}

type NewAssignment = {
  classIds: string[];
  mode: "formative" | "graded";
  opensAt: string;
  dueAt: string | null;
  perAttempt: number;
  sheets: string[];
};

/** The assign form's fields, checked; every period gets the same settings. */
function readAssignment(formData: FormData): NewAssignment | { error: string } {
  const classIds = [...new Set(formData.getAll("classId").map(String))];
  const mode = String(formData.get("mode") ?? "");
  const opensAt = String(formData.get("opensAt") ?? "");
  const dueAt = String(formData.get("dueAt") ?? "");
  const perAttempt = readQuestionsPerAttempt(formData);
  if (classIds.length === 0 || !classIds.every(isUuid)) return { error: "Choose at least one period." };
  if (mode !== "formative" && mode !== "graded") return { error: "Choose practice or graded." };
  if (opensAt !== "" && !isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  if (mode === "graded" && dueAt === "") return { error: "Graded practice needs a due date." };
  if (perAttempt === null) return { error: "Questions per attempt must be a whole number from 1 to 50." };
  const opens = opensAt || new Date().toISOString();
  if (dueAt !== "" && Date.parse(dueAt) <= Date.parse(opens)) {
    return { error: "The due date must be after the opening time." };
  }
  return { classIds, mode, opensAt: opens, dueAt: dueAt || null, perAttempt, sheets: readReferenceSheets(formData) };
}

/**
 * One create_assignment per period (design §1.3). If one fails, the others
 * are still added; returns what to tell the teacher (which didn't and why),
 * or null when every period has it.
 */
async function assignPractice(reviewId: string, input: NewAssignment): Promise<string | null> {
  const supabase = await createClient();
  const { data: classes } = await supabase.from("classes").select("id, name, section").in("id", input.classIds);
  const labelFor = new Map((classes ?? []).map((c) => [c.id, classLabel(c.name, c.section)]));
  const notAdded: string[] = [];
  const notes: string[] = [];
  for (const classId of input.classIds) {
    const { data, error } = await supabase.rpc("create_assignment", {
      p_review_id: reviewId,
      p_class_id: classId,
      p_mode: input.mode,
      p_opens_at: input.opensAt,
      p_due_at: input.dueAt,
      p_questions_per_attempt: input.perAttempt,
    });
    const label = labelFor.get(classId) ?? "A period";
    if (error || typeof data !== "string") {
      notAdded.push(`${label}: ${error ? explain(error) : TRY_AGAIN}`);
      continue;
    }
    if (input.sheets.length > 0) {
      // A second call (create_assignment is unchanged). If it fails, the class
      // is still added with no sheets, which its row shows.
      const r = await supabase.rpc("set_assignment_reference_sheets", { p_assignment_id: data, p_sheet_ids: input.sheets });
      if (r.error) notes.push(`${label} was assigned, but its reference sheets weren't saved: set them in its row.`);
    }
    refresh(data);
  }
  if (notAdded.length === 0 && notes.length === 0) return null;
  const added = input.classIds.length - notAdded.length;
  const lead = notAdded.length ? `Assigned to ${added} of ${input.classIds.length} periods.` : "";
  return [lead, ...notAdded.map((n) => `Not assigned: ${n}`), ...notes].filter(Boolean).join(" ");
}

export async function createAssignment(
  reviewId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isUuid(reviewId)) return { error: RELOAD };
  const input = readAssignment(formData);
  if ("error" in input) return input;
  const problem = await assignPractice(reviewId, input);
  if (problem) return { error: problem };
  redirect(await practiceHome(reviewId));
}

/**
 * The Publish card: publish, and with "Assign now" (assign=1) assign it to
 * the ticked periods with one set of dates. The form is checked before
 * publishing; a period that can't have it is named, and the practice stays
 * published in its unit.
 */
export async function publishPractice(reviewId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  if (!isUuid(reviewId)) return { error: RELOAD };
  const assignNow = formData.get("assign") === "1";
  const input = assignNow ? readAssignment(formData) : null;
  if (input && "error" in input) return input;
  const supabase = await createClient();
  const { error } = await supabase.rpc("publish_review", { p_review_id: reviewId });
  if (error) return { error: explain(error) };
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  if (!input) return { saved: true };
  const problem = await assignPractice(reviewId, input);
  if (problem) return { error: `Published. ${problem}` };
  redirect(await practiceHome(reviewId));
}

export async function updateAssignment(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const opensAt = String(formData.get("opensAt") ?? "");
  const perAttempt = readQuestionsPerAttempt(formData);
  if (!isUuid(assignmentId)) return { error: RELOAD };
  if (!isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (perAttempt === null) return { error: "Questions per attempt must be a whole number from 1 to 50." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_assignment", {
    p_assignment_id: assignmentId,
    p_opens_at: opensAt,
    p_questions_per_attempt: perAttempt,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

/** Which reference sheets students may open while practicing (any time while live). */
export async function setReferenceSheets(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isUuid(assignmentId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_assignment_reference_sheets", {
    p_assignment_id: assignmentId,
    p_sheet_ids: readReferenceSheets(formData),
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

/** Practice assignments only: the due date is a guide and can move either way or be cleared. */
export async function setPracticeDueDate(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const dueAt = String(formData.get("dueAt") ?? "");
  if (!isUuid(assignmentId)) return { error: RELOAD };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_formative_due_date", {
    p_assignment_id: assignmentId,
    p_due_at: dueAt || null,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

/** Graded assignments: move the class deadline later, with a reason (audited). */
export async function extendDeadline(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const dueAt = String(formData.get("dueAt") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!isUuid(assignmentId)) return { error: RELOAD };
  if (!isIso(dueAt)) return { error: "Enter the new deadline." };
  if (!reason) return { error: "Enter a reason. Only you can see it." };
  if (reason.length > 1000) return { error: "Keep the reason to 1,000 characters or fewer." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("extend_deadline", {
    p_assignment_id: assignmentId,
    p_new_due_at: dueAt,
    p_reason: reason,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

/** Adds objectives to an assignment (rules: docs/assignment-objectives-design.md). */
export async function addAssignmentObjectives(assignmentId: string, objectiveIds: string[]): Promise<FormState> {
  if (!isUuid(assignmentId) || !Array.isArray(objectiveIds) || objectiveIds.length === 0 || !objectiveIds.every(isUuid)) {
    return { error: "Choose at least one skill." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_assignment_objectives", {
    p_assignment_id: assignmentId,
    p_objective_ids: objectiveIds,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

export async function removeAssignmentObjective(assignmentId: string, objectiveId: string): Promise<FormState> {
  if (!isUuid(assignmentId) || !isUuid(objectiveId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_assignment_objective", {
    p_assignment_id: assignmentId,
    p_objective_id: objectiveId,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return undefined;
}

type AssignmentOp = "archive" | "unarchive" | "delete";

const rpcFor: Record<AssignmentOp, string> = {
  archive: "archive_assignment",
  unarchive: "unarchive_assignment",
  delete: "delete_assignment",
};

export async function assignmentAction(
  op: AssignmentOp,
  assignmentId: string,
  classId: string,
  reviewId: string,
): Promise<FormState> {
  if (!(op in rpcFor) || !isUuid(assignmentId) || !isUuid(classId) || !isUuid(reviewId)) {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc(rpcFor[op], { p_assignment_id: assignmentId });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  if (op === "delete") redirect(await practiceHome(reviewId));
  return undefined;
}

// ---------------------------------------------------------------------------
// Several classes at once (docs/review-classes-design.md §2, §3). Each class
// is its own call to the same RPC as one class: not all-or-nothing, and the
// result says what happened in each.

/** The review's classes, as the planner sees them, read fresh. */
async function planClasses(supabase: Supabase, reviewId: string): Promise<(PlanClass & { questionsPerAttempt: number })[] | null> {
  const { data, error } = await supabase
    .from("assignment_summary")
    .select("assignment_id, class_name, class_section, mode, live, opens_at, class_due_at, first_finalized_at")
    .eq("review_id", reviewId);
  if (error) return null;
  const ids = (data ?? []).map((r) => r.assignment_id);
  if (ids.length === 0) return [];
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const [settings, ...attempts] = await Promise.all([
    supabase.from("assignments").select("id, reference_sheet_ids, questions_per_attempt").in("id", ids),
    ...ids.map((id) => everyone.from("practice_attempts").select("id", { count: "exact", head: true }).eq("assignment_id", id)),
  ]);
  if (settings.error || attempts.some((a) => a.error)) return null;
  const settingsFor = new Map((settings.data ?? []).map((s) => [s.id, s]));
  return (data ?? [])
    .map((r, i) => ({
      assignmentId: r.assignment_id,
      label: classLabel(r.class_name, r.class_section),
      mode: r.mode as "formative" | "graded",
      live: r.live,
      opensAt: r.opens_at,
      dueAt: r.class_due_at,
      hasAttempts: (attempts[i].count ?? 0) > 0,
      gradesFinalized: r.first_finalized_at !== null,
      referenceSheets: allowedSheets(settingsFor.get(r.assignment_id)?.reference_sheet_ids),
      questionsPerAttempt: Number(settingsFor.get(r.assignment_id)?.questions_per_attempt ?? 10),
    }))
    .sort((x, y) => x.label.localeCompare(y.label));
}

function readChange(input: unknown): ClassChange | null {
  if (typeof input !== "object" || input === null) return null;
  const c = input as Record<string, unknown>;
  if (c.kind === "opens" && typeof c.opensAt === "string" && isIso(c.opensAt)) return { kind: "opens", opensAt: c.opensAt };
  if (c.kind === "due" && (c.dueAt === null || (typeof c.dueAt === "string" && isIso(c.dueAt)))) {
    return { kind: "due", dueAt: c.dueAt as string | null };
  }
  if (c.kind === "sheets" && Array.isArray(c.sheets)) return { kind: "sheets", sheets: allowedSheets(c.sheets) };
  if (c.kind === "extend" && typeof c.dueAt === "string" && isIso(c.dueAt) && typeof c.reason === "string") {
    const reason = c.reason.trim();
    if (!reason || reason.length > 1000) return null;
    return { kind: "extend", dueAt: c.dueAt, reason };
  }
  return null;
}

/** Applies one setting to every open class of a review that it fits ("Apply to all classes"). */
export async function applyToClasses(reviewId: string, input: unknown): Promise<ClassResults> {
  const change = readChange(input);
  if (!isUuid(reviewId)) return { error: RELOAD };
  if (!change) {
    const kind = (input as { kind?: unknown } | null)?.kind;
    return { error: kind === "extend" ? "Enter a later deadline and a reason (up to 1,000 characters)." : "Enter a valid date." };
  }
  const supabase = await createClient();
  const classes = await planClasses(supabase, reviewId);
  if (!classes) return { error: "Couldn't load this practice's periods. Reload the page, then try again." };
  const perAttempt = new Map(classes.map((c) => [c.assignmentId, c.questionsPerAttempt]));

  const results: ClassResult[] = [];
  for (const step of planChange(classes, change)) {
    if (step.action === "same") {
      results.push({ label: step.label, outcome: "same" });
      continue;
    }
    if (step.action === "skip") {
      results.push({ label: step.label, outcome: "skipped", reason: step.reason });
      continue;
    }
    const id = step.assignmentId;
    const { error } =
      change.kind === "opens"
        ? await supabase.rpc("update_assignment", {
            p_assignment_id: id,
            p_opens_at: change.opensAt,
            p_questions_per_attempt: perAttempt.get(id) ?? 10,
          })
        : change.kind === "due"
          ? await supabase.rpc("set_formative_due_date", { p_assignment_id: id, p_due_at: change.dueAt })
          : change.kind === "sheets"
            ? await supabase.rpc("set_assignment_reference_sheets", { p_assignment_id: id, p_sheet_ids: change.sheets })
            : await supabase.rpc("extend_deadline", { p_assignment_id: id, p_new_due_at: change.dueAt, p_reason: change.reason });
    results.push(error ? { label: step.label, outcome: "failed", reason: explain(error) } : { label: step.label, outcome: "saved" });
    refresh(id);
  }
  return { results };
}

/**
 * After a review's objectives change: adds or removes them in the classes the
 * teacher ticked (rules: docs/assignment-objectives-design.md §2, enforced by
 * the same RPCs as on a class's page).
 */
export async function syncObjectivesToClasses(
  reviewId: string,
  changes: { assignmentId: string; add: string[]; remove: string[] }[],
): Promise<ClassResults> {
  const valid =
    isUuid(reviewId) &&
    Array.isArray(changes) &&
    changes.every(
      (c) =>
        typeof c === "object" && c !== null && isUuid(c.assignmentId) && Array.isArray(c.add) && Array.isArray(c.remove) &&
        [...c.add, ...c.remove].every((id) => typeof id === "string" && isUuid(id)),
    );
  if (!valid) return { error: RELOAD };
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("assignment_summary")
    .select("assignment_id, class_id, class_name, class_section")
    .eq("review_id", reviewId);
  if (error) return { error: "Couldn't load this practice's periods. Reload the page, then try again." };
  const byId = new Map((rows ?? []).map((r) => [r.assignment_id, r]));

  const results: ClassResult[] = [];
  for (const c of changes) {
    const row = byId.get(c.assignmentId);
    if (!row) continue; // not one of this review's classes
    const label = classLabel(row.class_name, row.class_section);
    let failure: string | null = null;
    if (c.add.length > 0) {
      const r = await supabase.rpc("add_assignment_objectives", { p_assignment_id: c.assignmentId, p_objective_ids: c.add });
      if (r.error) failure = explain(r.error);
    }
    for (const objectiveId of c.remove) {
      if (failure) break;
      const r = await supabase.rpc("remove_assignment_objective", { p_assignment_id: c.assignmentId, p_objective_id: objectiveId });
      if (r.error) failure = explain(r.error);
    }
    results.push(failure ? { label, outcome: "failed", reason: failure } : { label, outcome: "saved" });
    refresh(c.assignmentId);
  }
  return { results };
}
