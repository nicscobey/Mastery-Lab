import type { BlankLayout } from "@/lib/blanks-answer";
import type { PictureMap } from "@/lib/question-pictures";
import { cardPassages, type ShownPassage } from "@/lib/passages";
import { cardPictures } from "@/lib/question-pictures-data";
import { io } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";
import { plainToRichText } from "@/lib/rich-text";
import { parseRace, parseStarsInfo, type QuestInfo } from "@/lib/quest";
import { createClient } from "@/lib/supabase/server";
import { filesFor } from "@/lib/content-files-data";
import { resourcesBeside, type LinkedResource } from "@/lib/resources-data";
import type { FileMap } from "@/lib/rich-render";
import { getCompletedTutorials } from "@/lib/tutorials";
import type { OffPart, ShownAnswer } from "@/lib/number-answer";
import type { PlacedAsk, PlacedGiven, PlacedMarks } from "@/lib/placed-answers";
import { toPracticeType, type PracticeAnswerType } from "@/lib/question-types";

// Student-side reads. RLS limits everything to the signed-in student's own
// rows (design §9); question content and answers only ever come from the
// get_attempt RPC, which never returns the answer to an unanswered item.

export type MyAssignment = {
  id: string;
  classId: string;
  className: string;
  classSection: string | null;
  reviewTitle: string;
  mode: "formative" | "graded";
  opensAt: string;
  dueAt: string | null;
  objectiveCount: number;
  currentPct: number;
  bestPctBeforeDue: number | null;
  finalized: boolean;
  effectivePct: number | null;
  /** The late policy's grade once past Due (null: no policy, or not past Due). */
  policyGradePct: number | null;
  /** When this student's grade locks (the period's Grade locks, or their own later Due); null: never. */
  gradeLocksAt: string | null;
  afterLock: "practice" | "closed";
  gradeLocked: boolean;
  /** Their teacher excused them: they can still practice, and nothing counts. */
  excused: boolean;
  /** Their teacher requires full screen (docs/practice-integrity-design.md, rule 8). */
  fullScreen: boolean;
  inProgressAttemptId: string | null;
};

export type ObjectiveProgress = {
  id: string;
  code: string | null;
  title: string;
  distinctAnswered: number;
  windowCorrect: number;
  recent5Correct: number;
  mastered: boolean;
  fluent: boolean;
  qualifyingRepeats: number;
};

export type AttemptSummary = {
  id: string;
  status: "in_progress" | "completed" | "abandoned";
  endedReason: string | null;
  startedAt: string;
  answered: number;
  items: number;
};

export type PracticeOverview = MyAssignment & {
  objectives: ObjectiveProgress[];
  attempts: AttemptSummary[];
  /** The period their progress here came with them from; null when they didn't move. */
  carriedFrom: string | null;
  /** Finalized grade details (graded assignments), from my_grade_history. */
  grade: { finalPct: number; adjustedPct: number | null; note: string | null } | null;
  /** The teacher's instructions (rich text, sanitized when shown); "" for none. */
  instructionsHtml: string;
  /** Links to the files and pictures in the instructions (R2). */
  instructionsFiles: FileMap;
  /** Visible resources the teacher shows with this practice (R3): "Stuck? Review: …". */
  resources: LinkedResource[];
};

/** A dealt card. Content is absent for voided cards. */
export type AttemptItem = {
  itemId: string;
  position: number;
  objectiveId: string;
  prompt: string | null;
  /** The rich version (R1b), when the teacher wrote one. */
  promptHtml?: string | null;
  choices: { id: string; body: string; body_html?: string | null }[];
  /** "number": the student types a number (no choices). "choices": All that apply (tick boxes). */
  answerType: PracticeAnswerType;
  /** A number question that asks for units. */
  asksUnit: boolean;
  /** Fill in the blanks: how to draw each blank; once answered, what was written, each blank right or wrong, the answers. */
  blanks?: BlankLayout[] | null;
  blankAnswers?: string[] | null;
  blankResults?: boolean[] | null;
  blanksShown?: string[] | null;
  /** Matching, order, sort, click the picture: what's asked; once answered, what was given and the marks. */
  ask?: PlacedAsk | null;
  given?: PlacedGiven | null;
  placed?: PlacedMarks | null;
  answered: boolean;
  voided: boolean;
  selectedChoiceId?: string;
  isCorrect?: boolean;
  correctChoiceId?: string;
  /** All that apply, answered: the boxes ticked and the right ones. */
  selectedChoiceIds?: string[] | null;
  correctChoiceIds?: string[] | null;
  /** Answered: what the choices they picked say, by choice. */
  choiceFeedback?: Record<string, string> | null;
  explanation?: string | null;
  explanationHtml?: string | null;
  responseMs?: number | null;
  /** A number answer: what was typed (plain form), its unit, the part that was off, and the answer shown. */
  typedAnswer?: string | null;
  typedUnit?: string | null;
  offPart?: OffPart | null;
  numberAnswer?: ShownAnswer | null;
  /** The card's pictures, by picture id (explanation pictures once answered). */
  pictures?: PictureMap;
  /** Its shared passage (K5), shown above the question. */
  passage?: ShownPassage;
};

export type AttemptView = {
  attemptId: string;
  assignmentId: string;
  status: "in_progress" | "completed" | "abandoned";
  readOnly: boolean;
  answeredCount: number;
  correctCount: number;
  voidedCount: number;
  /** The card on screen (dealt, not answered, not voided), if any. */
  currentItemId: string | null;
  items: AttemptItem[];
  objectives: { id: string; title: string }[];
  /** Each skill's newest answers here, newest first (my_recent_answers); null if they couldn't be read. */
  marks: Record<string, boolean[]> | null;
  reviewTitle: string;
  /** Reference sheets the teacher allows on this assignment (registry order). */
  referenceSheets: SheetId[];
  /** The practice's calculator (docs/one-page-builder-design.md §10.1). */
  calculator: "off" | "basic" | "scientific";
  /** The teacher requires full screen. If not, leaving the tab only swaps the question. */
  fullScreen: boolean;
  /** The Quest look (docs/game-mode-design.md, GQ1); null if it couldn't be read, and the page is plain. */
  quest: QuestInfo | null;
};

const calculatorOf = (v: unknown): "off" | "basic" | "scientific" => (v === "basic" || v === "scientific" ? v : "off");
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

type MyAssignmentRow = {
  assignment_id: string;
  class_id: string;
  class_name: string;
  class_section: string | null;
  review_title: string;
  mode: "formative" | "graded";
  opens_at: string;
  due_at: string | null;
  objective_count: number;
  current_pct: number | string | null;
  best_pct_before_due: number | string | null;
  finalized: boolean;
  effective_pct: number | string | null;
  policy_grade_pct?: number | string | null;
  grade_locks_at?: string | null;
  after_lock?: string | null;
  grade_locked?: boolean | null;
  excused?: boolean | null;
  full_screen?: boolean | null;
};

function toMyAssignment(row: MyAssignmentRow, inProgress: Map<string, string>): MyAssignment {
  return {
    id: row.assignment_id,
    classId: row.class_id,
    className: row.class_name,
    classSection: row.class_section,
    reviewTitle: row.review_title,
    mode: row.mode,
    opensAt: row.opens_at,
    dueAt: row.due_at,
    objectiveCount: Number(row.objective_count),
    currentPct: num(row.current_pct) ?? 0,
    bestPctBeforeDue: num(row.best_pct_before_due),
    finalized: row.finalized,
    effectivePct: num(row.effective_pct),
    policyGradePct: num(row.policy_grade_pct ?? null),
    gradeLocksAt: row.grade_locks_at ?? null,
    afterLock: row.after_lock === "closed" ? "closed" : "practice",
    gradeLocked: Boolean(row.grade_locked),
    excused: row.excused === true,
    fullScreen: row.full_screen === true,
    inProgressAttemptId: inProgress.get(row.assignment_id) ?? null,
  };
}

async function inProgressAttempts(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase
    .from("my_attempt_history")
    .select("attempt_id, assignment_id")
    .eq("status", "in_progress");
  if (error) throw new Error("Could not load your practice.");
  return new Map((data ?? []).map((r) => [r.assignment_id as string, r.attempt_id as string]));
}

/** Assignments the student can practice now (open, active enrollment). */
export async function getMyAssignments(): Promise<MyAssignment[]> {
  await io();
  const supabase = await createClient();
  const [rows, inProgress] = await Promise.all([
    supabase.from("my_assignments").select("*").order("due_at", { ascending: true, nullsFirst: false }),
    inProgressAttempts(supabase),
  ]);
  if (rows.error) throw new Error("Could not load your assignments.");
  return ((rows.data ?? []) as MyAssignmentRow[]).map((r) => toMyAssignment(r, inProgress));
}

/** One open assignment with objective progress and attempt history, or null. */
export async function getPracticeOverview(studentId: string, assignmentId: string): Promise<PracticeOverview | null> {
  if (!isUuid(assignmentId)) return null;
  await io();
  const supabase = await createClient();
  const [row, inProgress, links, progress, attempts, grade, fluency, carried] = await Promise.all([
    supabase.from("my_assignments").select("*").eq("assignment_id", assignmentId).maybeSingle(),
    inProgressAttempts(supabase),
    supabase.from("assignment_objectives").select("objective_id, position").eq("assignment_id", assignmentId).order("position"),
    supabase
      .from("student_objective_progress")
      .select("objective_id, distinct_answered, window_correct, recent5_correct, is_mastered")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId),
    supabase
      .from("my_attempt_history")
      .select("attempt_id, status, ended_reason, started_at, answered_count, item_count")
      .eq("assignment_id", assignmentId)
      .order("started_at", { ascending: false }),
    supabase
      .from("my_grade_history")
      .select("final_pct, adjusted_pct, student_explanation")
      .eq("assignment_id", assignmentId)
      .maybeSingle(),
    supabase
      .from("student_objective_fluency")
      .select("objective_id, is_fluent, qualifying_repeats")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId),
    // The newest work that came with them, if any (docs/carry-progress-design.md).
    supabase
      .from("carried_progress")
      .select("from_assignment_id")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId)
      .order("through_response_id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (row.error || links.error || progress.error || attempts.error || grade.error || fluency.error) throw new Error("Could not load this assignment.");
  if (!row.data) return null;

  const ids = (links.data ?? []).map((l) => l.objective_id);
  const { data: titles, error } = ids.length
    ? await supabase.from("learning_objectives").select("id, code, title").in("id", ids)
    : { data: [], error: null };
  if (error) throw new Error("Could not load this assignment.");
  const titleFor = new Map((titles ?? []).map((t) => [t.id, t]));
  // The practice's instructions (RLS: a student reads the practice they're assigned).
  const { data: place } = await supabase.from("assignments").select("review_id").eq("id", assignmentId).maybeSingle();
  const { data: review } = place
    ? await supabase.from("reviews").select("instructions_html, description").eq("id", place.review_id).maybeSingle()
    : { data: null };
  // Only a note: if it can't be read, the page goes on without it.
  const { data: from } = carried.data
    ? await supabase.from("assignments").select("classes!assignments_class_fk(name, section)").eq("id", carried.data.from_assignment_id).maybeSingle()
    : { data: null };
  const [instructionsFiles, resources] = await Promise.all([
    filesFor(supabase, review?.instructions_html as string | null),
    place ? resourcesBeside(supabase, "review_id", place.review_id as string) : Promise.resolve([]),
  ]);
  const oldPeriod = from?.classes as unknown as { name: string; section: string | null } | null | undefined;
  const progressFor = new Map((progress.data ?? []).map((p) => [p.objective_id, p]));
  const fluencyFor = new Map((fluency.data ?? []).map((f) => [f.objective_id, f]));

  return {
    ...toMyAssignment(row.data as MyAssignmentRow, inProgress),
    objectives: ids.map((id) => {
      const p = progressFor.get(id);
      const t = titleFor.get(id);
      return {
        id,
        code: t?.code ?? null,
        title: t?.title ?? "Objective",
        distinctAnswered: p?.distinct_answered ?? 0,
        windowCorrect: p?.window_correct ?? 0,
        recent5Correct: p?.recent5_correct ?? 0,
        mastered: p?.is_mastered ?? false,
        fluent: fluencyFor.get(id)?.is_fluent ?? false,
        qualifyingRepeats: fluencyFor.get(id)?.qualifying_repeats ?? 0,
      };
    }),
    grade: grade.data
      ? {
          finalPct: Number(grade.data.final_pct),
          adjustedPct: num(grade.data.adjusted_pct),
          note: grade.data.student_explanation,
        }
      : null,
    attempts: (attempts.data ?? []).map((a) => ({
      id: a.attempt_id,
      status: a.status,
      endedReason: a.ended_reason,
      startedAt: a.started_at,
      answered: Number(a.answered_count),
      items: Number(a.item_count),
    })),
    carriedFrom: oldPeriod ? (oldPeriod.section ?? oldPeriod.name) : null,
    instructionsHtml: (review?.instructions_html as string | null) ?? plainToRichText(review?.description as string | null),
    instructionsFiles,
    resources,
  };
}

type PayloadItem = {
  item_id: string;
  position: number;
  objective_id: string;
  answered: boolean;
  voided: boolean;
  prompt?: string;
  choices?: { id: string; body: string; body_html?: string | null }[] | null;
  answer_type?: string;
  ask?: PlacedAsk | null;
  given?: PlacedGiven | null;
  placed?: PlacedMarks | null;
  asks_unit?: boolean;
  blanks?: BlankLayout[] | null;
  blank_answers?: string[] | null;
  blank_results?: boolean[] | null;
  blanks_shown?: string[] | null;
  selected_choice_ids?: string[] | null;
  correct_choice_ids?: string[] | null;
  typed_answer?: string | null;
  typed_unit?: string | null;
  off_part?: OffPart | null;
  number_answer?: ShownAnswer | null;
  selected_choice_id?: string;
  is_correct?: boolean;
  correct_choice_id?: string;
  choice_feedback?: Record<string, string> | null;
  explanation?: string | null;
  explanation_html?: string | null;
  prompt_html?: string | null;
  response_ms?: number | null;
};

type AttemptPayload = {
  attempt_id: string;
  assignment_id: string;
  status: "in_progress" | "completed" | "abandoned";
  read_only: boolean;
  answered_count: number;
  correct_count: number;
  voided_count: number;
  current_item_id: string | null;
  items: PayloadItem[];
};

export function toAttemptItem(i: PayloadItem): AttemptItem {
  return {
    itemId: i.item_id,
    position: i.position,
    objectiveId: i.objective_id,
    prompt: i.prompt ?? null,
    promptHtml: i.prompt_html ?? null,
    choices: i.choices ?? [],
    answerType: toPracticeType(i.answer_type),
    asksUnit: i.asks_unit === true,
    blanks: i.blanks ?? null,
    blankAnswers: i.blank_answers ?? null,
    blankResults: i.blank_results ?? null,
    blanksShown: i.blanks_shown ?? null,
    ask: i.ask ?? null,
    given: i.given ?? null,
    placed: i.placed ?? null,
    answered: i.answered,
    voided: i.voided,
    selectedChoiceId: i.selected_choice_id,
    isCorrect: i.is_correct,
    correctChoiceId: i.correct_choice_id,
    selectedChoiceIds: i.selected_choice_ids ?? null,
    correctChoiceIds: i.correct_choice_ids ?? null,
    choiceFeedback: i.choice_feedback ?? null,
    explanation: i.explanation,
    explanationHtml: i.explanation_html ?? null,
    responseMs: i.response_ms ?? null,
    typedAnswer: i.typed_answer ?? null,
    typedUnit: i.typed_unit ?? null,
    offPart: i.off_part ?? null,
    numberAnswer: i.number_answer ?? null,
  };
}

/** The student's own attempt (get_attempt RPC), or null. */
export async function getAttempt(attemptId: string): Promise<AttemptView | null> {
  if (!isUuid(attemptId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_attempt", { p_attempt_id: attemptId });
  if (error) {
    if (error.code === "42501") return null;
    throw new Error("Could not load this practice.");
  }
  const p = data as AttemptPayload;

  const [links, history, sheets, recent] = await Promise.all([
    supabase.from("assignment_objectives").select("objective_id, position").eq("assignment_id", p.assignment_id).order("position"),
    supabase.from("my_attempt_history").select("review_title").eq("attempt_id", attemptId).maybeSingle(),
    supabase.from("assignments").select("reference_sheet_ids, reviews(calculator, full_screen)").eq("id", p.assignment_id).maybeSingle(),
    supabase
      .from("my_recent_answers")
      .select("objective_id, is_correct")
      .eq("assignment_id", p.assignment_id)
      .order("recency", { ascending: true }),
  ]);
  const ids = (links.data ?? []).map((l) => l.objective_id);
  const marks: Record<string, boolean[]> = Object.fromEntries(ids.map((id) => [id, []]));
  for (const r of recent.data ?? []) marks[r.objective_id as string]?.push(Boolean(r.is_correct));
  const { data: titles } = ids.length
    ? await supabase.from("learning_objectives").select("id, title").in("id", ids)
    : { data: [] };
  const titleFor = new Map((titles ?? []).map((t) => [t.id, t.title]));
  const items = p.items.map(toAttemptItem);
  const pictures = await cardPictures(
    supabase,
    items.map((i) => ({ itemId: i.itemId, ask: i.ask, texts: [i.prompt, ...i.choices.map((c) => c.body), i.explanation] })),
  );
  for (const i of items) if (pictures[i.itemId]) i.pictures = pictures[i.itemId];
  const passages = await cardPassages(supabase, items.map((i) => i.itemId));
  for (const i of items) if (passages[i.itemId]) i.passage = passages[i.itemId];

  return {
    attemptId: p.attempt_id,
    assignmentId: p.assignment_id,
    status: p.status,
    readOnly: p.read_only,
    answeredCount: Number(p.answered_count),
    correctCount: Number(p.correct_count),
    voidedCount: Number(p.voided_count),
    currentItemId: p.current_item_id,
    reviewTitle: history.data?.review_title ?? "Practice",
    objectives: ids.map((id) => ({ id, title: titleFor.get(id) ?? "Objective" })),
    items,
    // Optional extras: if they can't be read, practice goes on without them.
    marks: recent.error ? null : marks,
    referenceSheets: allowedSheets(sheets.data?.reference_sheet_ids),
    calculator: calculatorOf((sheets.data?.reviews as { calculator?: unknown } | null)?.calculator),
    fullScreen: (sheets.data?.reviews as { full_screen?: unknown } | null)?.full_screen === true,
    quest: await questFor(supabase, p.assignment_id, p.attempt_id, ids.map((id) => ({ id, title: titleFor.get(id) ?? "Objective" })), recent.error ? null : marks),
  };
}

/**
 * The class's Quest look switch, the student's own Plain look and each
 * skill's status in the class. Only how the page looks: if any of it can't be
 * read, the page is plain and practice goes on.
 */
async function questFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  assignmentId: string,
  attemptId: string,
  skills: { id: string; title: string }[],
  marks: Record<string, boolean[]> | null,
): Promise<QuestInfo | null> {
  const [user, cls] = await Promise.all([
    getCurrentUser(),
    supabase.from("assignments").select("classes(course_id, courses(game_quest))").eq("id", assignmentId).maybeSingle(),
  ]);
  const uid = user?.id;
  const klass = cls.data?.classes as { course_id?: string; courses?: { game_quest?: boolean } | null } | null | undefined;
  if (!uid || cls.error || !klass?.course_id || typeof klass.courses?.game_quest !== "boolean") return null;
  const [profile, status, stars, tours, race] = await Promise.all([
    supabase.from("profiles").select("practice_plain_look").eq("id", uid).maybeSingle(),
    skills.length
      ? supabase
          .from("student_skill_status")
          .select("objective_id, status")
          .eq("course_id", klass.course_id)
          .eq("student_id", uid)
          .in("objective_id", skills.map((s) => s.id))
      : Promise.resolve({ data: [], error: null }),
    // Stars are optional: if they can't be read, the page shows none.
    klass.courses.game_quest
      ? supabase.rpc("my_stars", { p_assignment_id: assignmentId, p_attempt_id: attemptId })
      : Promise.resolve({ data: null, error: null }),
    getCompletedTutorials(),
    klass.courses.game_quest
      ? supabase.rpc("period_race", { p_assignment_id: assignmentId })
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (profile.error || status.error) return null;
  const statusOf = new Map((status.data ?? []).map((r) => [r.objective_id as string, r.status as string]));
  return {
    classOn: klass.courses.game_quest,
    plain: Boolean(profile.data?.practice_plain_look),
    skills: skills.map((s) => ({
      ...s,
      status: statusOf.get(s.id) === "proficient" ? "proficient" : statusOf.has(s.id) ? "developing" : "not_started",
      marks: marks ? (marks[s.id] ?? []) : null,
    })),
    stars: stars.error ? null : parseStarsInfo(stars.data),
    starsIntro: !tours.has("stars_intro"),
    race: race.error ? null : parseRace(race.data),
  };
}
