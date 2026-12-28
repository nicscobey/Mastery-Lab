import { isPlaced, type PlacedSpec, type PlacedType } from "@/lib/placed-answers";
import { GRADED_TYPES } from "@/lib/graded-answers";
import { io } from "next/cache";
import { specFromKey, type BlankSpec } from "@/lib/blanks-answer";
import type { PictureMap } from "@/lib/question-pictures";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import type { NumberSpec } from "@/lib/number-answer";
import { MIN_ACTIVE_QUESTIONS, getObjective } from "@/lib/question-bank";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";

// Read-only review and assignment queries for the signed-in teacher (RLS:
// own rows only). Call after requireTeacher(), inside <Suspense>.

export type ReviewStatus = "draft" | "published";

export type ReviewSummary = {
  id: string;
  title: string;
  status: ReviewStatus;
  archived: boolean;
  objectiveCount: number;
  assignmentCount: number;
};

export type ReviewObjective = {
  id: string;
  code: string | null;
  title: string;
  archived: boolean;
  activeQuestions: number;
  ready: boolean;
};

export type AssignmentSummary = {
  id: string;
  classId: string;
  className: string;
  classSection: string | null;
  reviewId: string;
  reviewTitle: string;
  mode: "formative" | "graded";
  live: boolean;
  archived: boolean;
  opensAt: string;
  originalDueAt: string | null;
  dueAt: string | null;
  objectiveCount: number;
  activePoolSize: number;
  classExtensionCount: number;
  individualExtensionCount: number;
  pctFullyMastered: number | null;
};

export type ReviewDetail = {
  id: string;
  /** Its class, its place there (the `activities` row) and its unit (null: No unit). */
  courseId: string | null;
  activityId: string | null;
  unitId: string | null;
  title: string;
  description: string | null;
  status: ReviewStatus;
  archived: boolean;
  objectives: ReviewObjective[];
  /** Non-archived objectives that could be added. */
  available: ReviewObjective[];
  assignments: AssignmentSummary[];
  /**
   * Per assignment: review objectives it doesn't have. An assignment keeps the
   * objectives it was assigned with; later review edits don't change it.
   */
  missingFromAssignment: Record<string, { id: string; title: string }[]>;
  /** Live classes this review isn't assigned to yet. */
  assignableClasses: { id: string; label: string }[];
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function getReviews(teacherId: string): Promise<ReviewSummary[]> {
  await io();
  const supabase = await createClient();
  const [reviews, links, assignments] = await Promise.all([
    allRows(() => supabase.from("reviews").select("id, title, status, archived_at").eq("teacher_id", teacherId).order("title").order("id")),
    allRows(() => supabase.from("review_objectives").select("review_id").eq("teacher_id", teacherId).order("review_id").order("objective_id")),
    allRows(() => supabase.from("assignments").select("review_id").eq("teacher_id", teacherId).order("id")),
  ]);
  if (reviews.error || links.error || assignments.error) throw new Error("Could not load your reviews.");
  const count = (rows: { review_id: string }[] | null, id: string) =>
    (rows ?? []).filter((r) => r.review_id === id).length;

  return (reviews.data ?? [])
    .map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status as ReviewStatus,
      archived: r.archived_at !== null,
      objectiveCount: count(links.data, r.id),
      assignmentCount: count(assignments.data, r.id),
    }))
    .sort((a, b) => Number(a.archived) - Number(b.archived));
}

export async function getReview(teacherId: string, reviewId: string): Promise<ReviewDetail | null> {
  if (!isUuid(reviewId)) return null;
  await io();
  const supabase = await createClient();
  const [review, links, objectives, assignments, classes, place, shares] = await Promise.all([
    supabase
      .from("reviews")
      .select("id, title, description, status, archived_at")
      .eq("id", reviewId)
      .eq("teacher_id", teacherId)
      .maybeSingle(),
    supabase.from("review_objectives").select("objective_id, position").eq("review_id", reviewId).order("position"),
    allRows(() =>
      supabase
        .from("learning_objectives")
        .select("id, code, title, archived_at, course_id")
        .eq("teacher_id", teacherId)
        .order("title")
        .order("id"),
    ),
    loadAssignments(supabase, teacherId, { reviewId }),
    supabase.from("classes").select("id, name, section, archived_at, course_id").eq("teacher_id", teacherId).order("name"),
    // The practice's class: only its skills (own or shared in) and its periods can be used.
    supabase.from("activities").select("id, course_id, unit_id").eq("review_id", reviewId).maybeSingle(),
    allRows(() => supabase.from("course_shared_skills").select("course_id, objective_id").order("course_id").order("objective_id")),
  ]);
  if (review.error || links.error || objectives.error || classes.error || place.error || shares.error) {
    throw new Error("Could not load this review.");
  }
  if (!review.data) return null;
  const courseId = place.data?.course_id ?? null;
  const inClass = new Set([
    ...(objectives.data ?? []).filter((o) => o.course_id === courseId).map((o) => o.id),
    ...(shares.data ?? []).filter((x) => x.course_id === courseId).map((x) => x.objective_id),
  ]);

  // Only these skills are shown, so only their questions are counted: a teacher can have thousands.
  const linked = new Set((links.data ?? []).map((l) => l.objective_id));
  const shown = (objectives.data ?? []).filter((o) => linked.has(o.id) || (!o.archived_at && inClass.has(o.id))).map((o) => o.id);
  const [questions, held] = await Promise.all([
    rowsFor(shown, (some) =>
      supabase.from("questions").select("id, objective_id").eq("teacher_id", teacherId).in("objective_id", some).eq("status", "active").not("answer_type", "in", GRADED_TYPES).order("id"),
    ),
    // Held out of practice for a test (phase 8): not counted.
    rowsFor(shown, (some) => supabase.from("held_questions").select("question_id").in("objective_id", some).order("question_id").order("assessment_id")),
  ]);
  if (questions.error || held.error) throw new Error("Could not load this review.");
  const active = new Map<string, number>();
  const heldIds = new Set((held.data ?? []).map((h) => h.question_id as string));
  for (const q of questions.data ?? []) {
    if (!heldIds.has(q.id as string)) active.set(q.objective_id, (active.get(q.objective_id) ?? 0) + 1);
  }
  const toObjective = (o: { id: string; code: string | null; title: string; archived_at: string | null }) => {
    const n = active.get(o.id) ?? 0;
    return {
      id: o.id,
      code: o.code,
      title: o.title,
      archived: o.archived_at !== null,
      activeQuestions: n,
      ready: o.archived_at === null && n >= MIN_ACTIVE_QUESTIONS,
    };
  };
  const byId = new Map((objectives.data ?? []).map((o) => [o.id, o]));
  const chosen = (links.data ?? []).map((l) => byId.get(l.objective_id)).filter((o) => o !== undefined);
  const chosenIds = new Set(chosen.map((o) => o.id));
  const assignedClassIds = new Set(assignments.map((a) => a.classId));
  const { data: assignedObjectives, error: aoError } = assignments.length
    ? await supabase
        .from("assignment_objectives")
        .select("assignment_id, objective_id")
        .in("assignment_id", assignments.map((a) => a.id))
    : { data: [], error: null };
  if (aoError) throw new Error("Could not load this review.");
  const missingFromAssignment: Record<string, { id: string; title: string }[]> = {};
  for (const a of assignments) {
    const has = new Set((assignedObjectives ?? []).filter((x) => x.assignment_id === a.id).map((x) => x.objective_id));
    const missing = chosen.filter((o) => !has.has(o.id)).map((o) => ({ id: o.id, title: o.title }));
    if (missing.length) missingFromAssignment[a.id] = missing;
  }

  return {
    id: review.data.id,
    courseId,
    activityId: place.data?.id ?? null,
    unitId: place.data?.unit_id ?? null,
    title: review.data.title,
    description: review.data.description,
    status: review.data.status as ReviewStatus,
    archived: review.data.archived_at !== null,
    objectives: chosen.map(toObjective),
    available: (objectives.data ?? [])
      .filter((o) => !o.archived_at && !chosenIds.has(o.id) && inClass.has(o.id))
      .map(toObjective),
    assignments,
    missingFromAssignment,
    assignableClasses: (classes.data ?? [])
      .filter((c) => !c.archived_at && !assignedClassIds.has(c.id) && c.course_id === courseId)
      .map((c) => ({ id: c.id, label: c.section ? `${c.name} · ${c.section}` : c.name })),
  };
}

/** Assignments for a review or a class (teacher's own). */
export async function getAssignments(
  teacherId: string,
  filter: { reviewId?: string; classId?: string },
): Promise<AssignmentSummary[]> {
  await io();
  return loadAssignments(await createClient(), teacherId, filter);
}

async function loadAssignments(
  supabase: Supabase,
  teacherId: string,
  filter: { reviewId?: string; classId?: string },
): Promise<AssignmentSummary[]> {
  let query = supabase
    .from("assignment_summary")
    .select(
      "assignment_id, class_id, class_name, class_section, review_id, review_title, mode, live, archived_at, opens_at, original_due_at, class_due_at, objective_count, active_pool_size, class_extension_count, individual_extension_count, pct_students_fully_mastered",
    )
    .eq("teacher_id", teacherId)
    .order("opens_at", { ascending: false });
  if (filter.reviewId) query = query.eq("review_id", filter.reviewId);
  if (filter.classId) query = query.eq("class_id", filter.classId);
  const { data, error } = await query;
  if (error) throw new Error("Could not load assignments.");
  return (data ?? []).map(toAssignment);
}

type SummaryRow = {
  assignment_id: string;
  class_id: string;
  class_name: string;
  class_section: string | null;
  review_id: string;
  review_title: string;
  mode: "formative" | "graded";
  live: boolean;
  archived_at: string | null;
  opens_at: string;
  original_due_at: string | null;
  class_due_at: string | null;
  objective_count: number;
  active_pool_size: number;
  class_extension_count: number;
  individual_extension_count: number;
  pct_students_fully_mastered: number | string | null;
};

function toAssignment(row: SummaryRow): AssignmentSummary {
  return {
    id: row.assignment_id,
    classId: row.class_id,
    className: row.class_name,
    classSection: row.class_section,
    reviewId: row.review_id,
    reviewTitle: row.review_title,
    mode: row.mode,
    live: row.live,
    archived: row.archived_at !== null,
    opensAt: row.opens_at,
    originalDueAt: row.original_due_at,
    dueAt: row.class_due_at,
    objectiveCount: Number(row.objective_count),
    activePoolSize: Number(row.active_pool_size),
    classExtensionCount: Number(row.class_extension_count),
    individualExtensionCount: Number(row.individual_extension_count),
    pctFullyMastered: row.pct_students_fully_mastered === null ? null : Number(row.pct_students_fully_mastered),
  };
}

export type AssignmentDetail = AssignmentSummary & {
  /** Objectives now in the review that this assignment doesn't have. */
  reviewObjectivesNotAssigned: { id: string; code: string | null; title: string }[];
  questionsPerAttempt: number;
  /** Reference sheets students may open while practicing (registry order). */
  referenceSheets: SheetId[];
  hasAttempts: boolean;
  /** No history of any kind, so delete_assignment will accept it (design §5.5). */
  deletable: boolean;
  objectives: { id: string; code: string | null; title: string; addedAt: string | null }[];
  /** The class's other ready skills (own or shared; not archived, 10+ active questions), practice ones first. */
  addableObjectives: { id: string; code: string | null; title: string; inReview: boolean }[];
  /** Students with a progress row (their mastery recalculates when objectives are added). */
  studentsWithProgress: number;
  classExtensions: { previousDueAt: string; newDueAt: string; reason: string; changedAt: string }[];
};

export async function getAssignment(teacherId: string, assignmentId: string): Promise<AssignmentDetail | null> {
  if (!isUuid(assignmentId)) return null;
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const count = (table: string) =>
    supabase.from(table).select("assignment_id", { count: "exact", head: true }).eq("assignment_id", assignmentId);
  const [summary, settings, objectives, attempts, changes, progress, results, studentDeadlines, allChanges] = await Promise.all([
    supabase
      .from("assignment_summary")
      .select(
        "assignment_id, class_id, class_name, class_section, review_id, review_title, mode, live, archived_at, opens_at, original_due_at, class_due_at, objective_count, active_pool_size, class_extension_count, individual_extension_count, pct_students_fully_mastered",
      )
      .eq("assignment_id", assignmentId)
      .eq("teacher_id", teacherId)
      .maybeSingle(),
    supabase
      .from("assignments")
      .select("questions_per_attempt, first_finalized_at, reference_sheet_ids")
      .eq("id", assignmentId)
      .maybeSingle(),
    supabase
      .from("assignment_objectives")
      .select("objective_id, position, added_at")
      .eq("assignment_id", assignmentId)
      .order("position"),
    everyone.from("practice_attempts").select("id", { count: "exact", head: true }).eq("assignment_id", assignmentId),
    supabase
      .from("assignment_deadline_changes")
      .select("previous_due_at, new_due_at, reason, changed_at")
      .eq("assignment_id", assignmentId)
      .is("student_id", null)
      .order("changed_at"),
    count("assignment_progress"),
    count("assignment_results"),
    count("assignment_student_deadlines"),
    count("assignment_deadline_changes"),
  ]);
  const counts = [progress, results, studentDeadlines, allChanges];
  if (summary.error || settings.error || objectives.error || attempts.error || changes.error || counts.some((c) => c.error)) {
    throw new Error("Could not load this assignment.");
  }
  if (!summary.data || !settings.data) return null;

  const ids = (objectives.data ?? []).map((o) => o.objective_id);
  const { data: reviewLinks, error: reviewLinksError } = await supabase
    .from("review_objectives")
    .select("objective_id, position")
    .eq("review_id", summary.data.review_id)
    .order("position");
  if (reviewLinksError) throw new Error("Could not load this assignment.");
  const notAssigned = (reviewLinks ?? []).map((r) => r.objective_id).filter((id) => !ids.includes(id));
  // All the teacher's skills (for titles), and the period's class: only its
  // skills (own or shared in) can be added (the database refuses others).
  const [{ data: titles, error: titlesError }, period, shares] = await Promise.all([
    allRows(() =>
      supabase.from("learning_objectives").select("id, code, title, archived_at, course_id").eq("teacher_id", teacherId).order("id"),
    ),
    supabase.from("classes").select("course_id").eq("id", summary.data.class_id).maybeSingle(),
    allRows(() => supabase.from("course_shared_skills").select("course_id, objective_id").order("course_id").order("objective_id")),
  ]);
  if (titlesError || period.error || shares.error) throw new Error("Could not load this assignment.");
  const courseId = period.data?.course_id ?? null;
  const sharedHere = new Set((shares.data ?? []).filter((x) => x.course_id === courseId).map((x) => x.objective_id));
  const inClass = (t: { id: string; course_id: string }) => t.course_id === courseId || sharedHere.has(t.id);
  const couldAdd = (titles ?? []).filter((t) => inClass(t) && !t.archived_at && !ids.includes(t.id));
  const { data: active, error: activeError } = await rowsFor(
    couldAdd.map((t) => t.id),
    (some) => supabase.from("questions").select("objective_id").eq("teacher_id", teacherId).in("objective_id", some).eq("status", "active").not("answer_type", "in", GRADED_TYPES).order("id"),
  );
  if (activeError) throw new Error("Could not load this assignment.");
  const titleFor = new Map((titles ?? []).map((t) => [t.id, { id: t.id, code: t.code, title: t.title }]));
  const activeCount = new Map<string, number>();
  for (const q of active ?? []) activeCount.set(q.objective_id, (activeCount.get(q.objective_id) ?? 0) + 1);
  const addedAtFor = new Map((objectives.data ?? []).map((o) => [o.objective_id, o.added_at as string | null]));
  const addableObjectives = couldAdd
    .filter((t) => (activeCount.get(t.id) ?? 0) >= MIN_ACTIVE_QUESTIONS)
    .map((t) => ({ id: t.id, code: t.code, title: t.title, inReview: notAssigned.includes(t.id) }))
    .sort((a, b) => Number(b.inReview) - Number(a.inReview) || a.title.localeCompare(b.title));

  return {
    ...toAssignment(summary.data as SummaryRow),
    questionsPerAttempt: settings.data.questions_per_attempt,
    referenceSheets: allowedSheets(settings.data.reference_sheet_ids),
    hasAttempts: (attempts.count ?? 0) > 0,
    deletable:
      (attempts.count ?? 0) === 0 &&
      counts.every((c) => (c.count ?? 0) === 0) &&
      settings.data.first_finalized_at === null,
    objectives: ids
      .map((id) => titleFor.get(id))
      .filter((o) => o !== undefined)
      .map((o) => ({ ...o, addedAt: addedAtFor.get(o.id) ?? null })),
    addableObjectives,
    studentsWithProgress: progress.count ?? 0,
    reviewObjectivesNotAssigned: notAssigned.map((id) => titleFor.get(id)).filter((o) => o !== undefined),
    classExtensions: (changes.data ?? []).map((c) => ({
      previousDueAt: c.previous_due_at,
      newDueAt: c.new_due_at,
      reason: c.reason,
      changedAt: c.changed_at,
    })),
  };
}

/**
 * The teacher's assignment of a review in a class (at most one: the database
 * keeps review and class unique together). Null if there isn't one or it
 * isn't theirs.
 */
export async function findClassAssignment(teacherId: string, reviewId: string, classId: string): Promise<string | null> {
  if (!isUuid(reviewId) || !isUuid(classId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assignments")
    .select("id")
    .eq("teacher_id", teacherId)
    .eq("review_id", reviewId)
    .eq("class_id", classId)
    .maybeSingle();
  if (error) throw new Error("Could not load this class.");
  return data?.id ?? null;
}

/** Where a teacher's old /assignments/[id] link goes now (null: not theirs). */
export async function teacherPathForAssignment(
  assignmentId: string,
): Promise<{ courseId: string; reviewId: string; classId: string } | null> {
  if (!isUuid(assignmentId)) return null;
  await io();
  const supabase = await createClient();
  const { data } = await supabase
    .from("assignments")
    .select("review_id, class_id")
    .eq("id", assignmentId)
    .maybeSingle();
  if (!data) return null;
  const courseId = await practiceClassOf(data.review_id);
  return courseId ? { courseId, reviewId: data.review_id, classId: data.class_id } : null;
}

/** The class a practice is in (for old /reviews/… links), or null if it isn't in one of the signed-in teacher's classes. */
export async function practiceClassOf(reviewId: string): Promise<string | null> {
  if (!isUuid(reviewId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("activities")
    .select("course_id")
    .eq("review_id", reviewId)
    .maybeSingle();
  if (error) throw new Error("Could not load this practice.");
  return data && (await getClassAccess(data.course_id)) ? data.course_id : null;
}

/**
 * For a preview opened from an assignment: that assignment's reference sheets.
 * Only the owning teacher's assignment of this review; otherwise none.
 */
export async function getPreviewReferenceSheets(
  teacherId: string,
  reviewId: string,
  assignmentId: string | undefined,
): Promise<{ assignmentId: string; classId: string; sheets: SheetId[] } | null> {
  if (!assignmentId || !isUuid(assignmentId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assignments")
    .select("id, class_id, reference_sheet_ids")
    .eq("id", assignmentId)
    .eq("teacher_id", teacherId)
    .eq("review_id", reviewId)
    .maybeSingle();
  if (error) throw new Error("Could not load this assignment.");
  return data ? { assignmentId: data.id, classId: data.class_id, sheets: allowedSheets(data.reference_sheet_ids) } : null;
}

export type PreviewQuestion = {
  /** Matching, order, sort, click the picture: its settings. */
  placed: { type: PlacedType; spec: PlacedSpec } | null;
  id: string;
  prompt: string;
  promptHtml: string | null;
  explanationHtml: string | null;
  shuffleChoices: boolean;
  choices: { id: string; body: string; body_html?: string | null }[];
  /** Null for a number question (`number` holds its key). */
  correctChoiceId: string | null;
  /** All that apply: every right choice (null for other questions). */
  correctChoiceIds: string[] | null;
  number: NumberSpec | null;
  /** Fill in the blanks: each blank's key (null for other questions). */
  blanks: BlankSpec[] | null;
  explanation: string | null;
  /** Feedback for each answer: what each choice says, by choice; null when none is shown. */
  feedback: Record<string, string> | null;
  /** Its pictures (the teacher's own question), by picture id. */
  pictures: PictureMap;
};

export type ReviewPreview = {
  id: string;
  title: string;
  status: ReviewStatus;
  objectives: { id: string; title: string; questions: PreviewQuestion[] }[];
  /** The practice's own tools (a period's sheets win when previewing from a period). */
  calculator: "off" | "basic" | "scientific";
  sheets: SheetId[];
};

/**
 * Everything the teacher's "Try it" preview needs: the review's objectives
 * and their active questions with answers. Teacher-only (RLS: own rows).
 * Nothing is written; the preview checks answers in the browser.
 */
export async function getReviewPreview(teacherId: string, reviewId: string): Promise<ReviewPreview | null> {
  const review = await getReview(teacherId, reviewId);
  if (!review) return null;
  const supabase = await createClient();
  const [details, tools] = await Promise.all([
    Promise.all(review.objectives.map((o) => getObjective(teacherId, o.id))),
    supabase.from("reviews").select("calculator, reference_sheet_ids").eq("id", reviewId).maybeSingle(),
  ]);
  const calculator = tools.data?.calculator;
  return {
    id: review.id,
    title: review.title,
    status: review.status,
    calculator: calculator === "basic" || calculator === "scientific" ? calculator : "off",
    sheets: allowedSheets(tools.data?.reference_sheet_ids),
    objectives: review.objectives.map((o, i) => ({
      id: o.id,
      title: o.title,
      questions: (details[i]?.questions ?? [])
        .filter((q) => q.status === "active" && (q.correctChoiceId || q.number || q.correctChoiceIds.length || q.blanks.length || (isPlaced(q.answerType) && q.spec)))
        .map((q) => ({
          id: q.id,
          prompt: q.prompt,
          promptHtml: q.promptHtml,
          explanationHtml: q.explanationHtml,
          shuffleChoices: q.shuffleChoices,
          choices: [...q.choices].sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, body: c.body, body_html: c.body_html ?? null })),
          correctChoiceId: q.correctChoiceId,
          correctChoiceIds: q.answerType === "choices" ? q.correctChoiceIds : null,
          number: q.answerType === "number" ? q.number : null,
          blanks: q.answerType === "blanks" ? q.blanks.map(specFromKey) : null,
          placed: isPlaced(q.answerType) ? { type: q.answerType, spec: q.spec as PlacedSpec } : null,
          explanation: q.explanation,
          feedback: q.feedback?.on ? Object.fromEntries(q.choices.map((c) => [c.id, q.feedback?.said[c.position - 1] ?? ""]).filter(([, said]) => said)) : null,
          pictures: q.pictures,
        })),
    })),
  };
}
