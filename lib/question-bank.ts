import type { ChoiceFeedback } from "@/lib/choice-feedback";
import { BLANK_KEY_COLUMNS, type BlankKey } from "@/lib/blanks-answer";
import { isGraded, type GradedSpec } from "@/lib/graded-answers";
import { isPlaced, type PlacedSpec } from "@/lib/placed-answers";
import { toAnswerType, type AnswerType } from "@/lib/question-types";
import { hasPictures, type PictureMap } from "@/lib/question-pictures";
import { picturesFor } from "@/lib/question-pictures-data";
import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { numberAnswerOf, type NumberSpec } from "@/lib/number-answer";

// Read-only question bank queries for the signed-in teacher. RLS limits every
// table to the teacher's own rows (design §9). Call only after
// requireTeacher(), inside a <Suspense> boundary.

export { MIN_ACTIVE_QUESTIONS } from "@/lib/pool-rules";

export type QuestionStatus = "draft" | "active" | "archived";

export type ObjectiveSummary = {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  archived: boolean;
  counts: Record<QuestionStatus, number>;
};

export type BankQuestion = {
  id: string;
  prompt: string;
  /** The rich versions (R1b), when the teacher wrote them. */
  promptHtml: string | null;
  explanationHtml: string | null;
  status: QuestionStatus;
  /** Shown to a student at least once: frozen, can't be edited or deleted. */
  issued: boolean;
  /** Another question was duplicated from this one (blocks deletion). */
  hasRevisions: boolean;
  revisedFromId: string | null;
  /** Its shared passage (K5), in the same skill, or null. */
  passageId: string | null;
  /** False: students see the choices in the authored order. */
  shuffleChoices: boolean;
  /** "number": the student types a number; `number` holds its key. "choices": All that apply. */
  answerType: AnswerType;
  number: NumberSpec | null;
  /** A question the teacher grades, or one with things to place: its settings. */
  spec: GradedSpec | PlacedSpec | null;
  /** Fill in the blanks (K3): each blank's key, in order (empty for other questions). */
  blanks: BlankKey[];
  choices: { id: string; body: string; body_html?: string | null; position: number }[];
  correctChoiceId: string | null;
  /** All that apply: every right choice's id (empty for other questions). */
  correctChoiceIds: string[];
  explanation: string | null;
  /** False: on a test it's right or worth 0 (All that apply and Fill in the blanks). */
  partPoints: boolean;
  /** Feedback for each answer, when any is written. */
  feedback: ChoiceFeedback | null;
  /** Answers the teacher accepted after a test; blank is 0 for a number question. */
  accepted: { blank: number; text: string }[];
  /** Its pictures, every place (the teacher's own question), by picture id. */
  pictures: PictureMap;
};

export type ObjectiveDetail = ObjectiveSummary & { questions: BankQuestion[] };

type Supabase = Awaited<ReturnType<typeof createClient>>;

const emptyCounts = (): Record<QuestionStatus, number> => ({ draft: 0, active: 0, archived: 0 });

export async function getObjectives(teacherId: string): Promise<ObjectiveSummary[]> {
  await io();
  const supabase = await createClient();
  const [objectives, questions] = await Promise.all([
    allRows(() =>
      supabase
        .from("learning_objectives")
        .select("id, code, title, description, archived_at")
        .eq("teacher_id", teacherId)
        .order("title")
        .order("id"),
    ),
    allRows(() => supabase.from("questions").select("objective_id, status").eq("teacher_id", teacherId).order("id")),
  ]);
  if (objectives.error || questions.error) throw new Error("Could not load your question bank.");

  const counts = new Map<string, Record<QuestionStatus, number>>();
  for (const q of questions.data ?? []) {
    const c = counts.get(q.objective_id) ?? emptyCounts();
    c[q.status as QuestionStatus] += 1;
    counts.set(q.objective_id, c);
  }

  return (objectives.data ?? [])
    .map((o) => ({
      id: o.id,
      code: o.code,
      title: o.title,
      description: o.description,
      archived: o.archived_at !== null,
      counts: counts.get(o.id) ?? emptyCounts(),
    }))
    .sort((a, b) => Number(a.archived) - Number(b.archived));
}

/** One of the teacher's objectives with all its questions, or null. */
export async function getObjective(
  teacherId: string,
  objectiveId: string,
): Promise<ObjectiveDetail | null> {
  if (!isUuid(objectiveId)) return null;
  await io();
  const supabase = await createClient();

  const [objective, questions] = await Promise.all([
    supabase
      .from("learning_objectives")
      .select("id, code, title, description, archived_at")
      .eq("id", objectiveId)
      .eq("teacher_id", teacherId)
      .maybeSingle(),
    allRows(() =>
      supabase
        .from("questions")
        .select("id, prompt, prompt_html, status, first_issued_at, revised_from_id, shuffle_choices, answer_type, passage_id, created_at")
        .eq("objective_id", objectiveId)
        .eq("teacher_id", teacherId)
        .order("created_at")
        .order("id"),
    ),
  ]);
  if (objective.error || questions.error) throw new Error("Could not load this objective.");
  if (!objective.data) return null;

  const loaded = await loadQuestions(supabase, teacherId, questions.data ?? []);
  const counts = emptyCounts();
  for (const q of loaded) counts[q.status] += 1;

  const o = objective.data;
  return {
    id: o.id,
    code: o.code,
    title: o.title,
    description: o.description,
    archived: o.archived_at !== null,
    counts,
    questions: loaded,
  };
}

/** One of the teacher's questions, or null. */
export async function getQuestion(
  teacherId: string,
  questionId: string,
): Promise<(BankQuestion & { objectiveId: string }) | null> {
  if (!isUuid(questionId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("questions")
    .select("id, objective_id, prompt, prompt_html, status, first_issued_at, revised_from_id, shuffle_choices, answer_type, passage_id, created_at")
    .eq("id", questionId)
    .eq("teacher_id", teacherId)
    .maybeSingle();
  if (error) throw new Error("Could not load this question.");
  if (!data) return null;
  const [question] = await loadQuestions(supabase, teacherId, [data]);
  return { ...question, objectiveId: data.objective_id };
}

/** These of the teacher's questions, as `getQuestion` gives them. */
export async function getQuestions(teacherId: string, questionIds: string[]): Promise<BankQuestion[]> {
  if (questionIds.length === 0) return [];
  await io();
  const supabase = await createClient();
  const { data, error } = await rowsFor(questionIds, (ids) =>
    supabase
      .from("questions")
      .select("id, prompt, prompt_html, status, first_issued_at, revised_from_id, shuffle_choices, answer_type, passage_id")
      .eq("teacher_id", teacherId)
      .in("id", ids)
      .order("id"),
  );
  if (error) throw new Error("Could not load these questions.");
  return loadQuestions(supabase, teacherId, data ?? []);
}

type QuestionRow = {
  id: string;
  prompt: string;
  prompt_html?: string | null;
  status: string;
  first_issued_at: string | null;
  revised_from_id: string | null;
  shuffle_choices: boolean;
  answer_type?: string | null;
  passage_id?: string | null;
};

async function loadQuestions(
  supabase: Supabase,
  teacherId: string,
  rows: QuestionRow[],
): Promise<BankQuestion[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((q) => q.id);
  const numberIds = rows.filter((q) => q.answer_type === "number").map((q) => q.id);
  const multiIds = rows.filter((q) => q.answer_type === "choices").map((q) => q.id);
  const blankIds = rows.filter((q) => q.answer_type === "blanks").map((q) => q.id);
  const [choices, keys, revisions, numbers, choiceKeys, blankKeys, accepted, specs] = await Promise.all([
    rowsFor(ids, (some) =>
      supabase.from("question_choices").select("id, question_id, body, body_html, position").in("question_id", some).order("position").order("id"),
    ),
    rowsFor(ids, (some) =>
      supabase.from("question_answer_keys").select("question_id, correct_choice_id, explanation, explanation_html, part_points, choice_feedback, feedback_on").in("question_id", some).order("question_id"),
    ),
    rowsFor(ids, (some) =>
      supabase.from("questions").select("revised_from_id").eq("teacher_id", teacherId).in("revised_from_id", some).order("id"),
    ),
    loadNumberSpecs(supabase, numberIds),
    rowsFor(multiIds, (some) =>
      supabase.from("question_choice_keys").select("question_id, choice_id").in("question_id", some).order("question_id").order("choice_id"),
    ),
    rowsFor(blankIds, (some) =>
      supabase
        .from("question_blank_keys")
        .select(BLANK_KEY_COLUMNS)
        .in("question_id", some)
        .order("question_id")
        .order("position"),
    ),
    rowsFor([...numberIds, ...blankIds], (some) =>
      supabase.from("question_accepted_answers").select("question_id, position, answer, unit").in("question_id", some).order("question_id").order("id"),
    ),
    rowsFor(rows.filter((q) => isGraded(q.answer_type) || isPlaced(q.answer_type)).map((q) => q.id), (some) =>
      supabase.from("question_specs").select("question_id, spec").in("question_id", some).order("question_id"),
    ),
  ]);
  if (choices.error || keys.error || revisions.error || !numbers || choiceKeys.error || blankKeys.error || accepted.error || specs.error) throw new Error("Could not load questions.");
  const numberFor = (id: string): NumberSpec | null => numbers.get(id) ?? null;
  // Pictures only for the questions whose text points at one.
  const pictured = new Set([
    ...rows.filter((q) => hasPictures(q.prompt) || q.answer_type === "click").map((q) => q.id),
    ...(choices.data ?? []).filter((c) => hasPictures(c.body)).map((c) => c.question_id),
    ...(keys.data ?? []).filter((k) => hasPictures(k.explanation)).map((k) => k.question_id),
  ]);
  const pictures = await picturesFor(supabase, [...pictured], { explanations: true });

  const revised = new Set((revisions.data ?? []).map((r) => r.revised_from_id));
  const keyFor = new Map((keys.data ?? []).map((k) => [k.question_id, k]));

  return rows.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    promptHtml: q.prompt_html ?? null,
    explanationHtml: keyFor.get(q.id)?.explanation_html ?? null,
    status: q.status as QuestionStatus,
    issued: q.first_issued_at !== null,
    hasRevisions: revised.has(q.id),
    revisedFromId: q.revised_from_id,
    passageId: q.passage_id ?? null,
    shuffleChoices: q.shuffle_choices,
    answerType: toAnswerType(q.answer_type),
    number: q.answer_type === "number" ? numberFor(q.id) : null,
    spec: (specs.data ?? []).find((k) => k.question_id === q.id)?.spec ?? null,
    blanks: (blankKeys.data ?? []).filter((k) => k.question_id === q.id) as BlankKey[],
    choices: (choices.data ?? [])
      .filter((c) => c.question_id === q.id)
      .map((c) => ({ id: c.id, body: c.body, body_html: c.body_html ?? null, position: c.position })),
    correctChoiceId: keyFor.get(q.id)?.correct_choice_id ?? null,
    correctChoiceIds: (choiceKeys.data ?? []).filter((k) => k.question_id === q.id).map((k) => k.choice_id as string),
    explanation: keyFor.get(q.id)?.explanation ?? null,
    partPoints: keyFor.get(q.id)?.part_points !== false,
    feedback: keyFor.get(q.id)?.choice_feedback ? { on: keyFor.get(q.id)?.feedback_on === true, said: keyFor.get(q.id)?.choice_feedback as string[] } : null,
    accepted: (accepted.data ?? [])
      .filter((a) => a.question_id === q.id)
      .map((a) => ({ blank: a.position as number, text: a.unit ? `${a.answer} ${a.unit}` : (a.answer as string) })),
    pictures: pictures[q.id] ?? {},
  }));
}

/**
 * Number questions' keys (the teacher's own: RLS), by question id. Null if
 * they couldn't be read. Questions that aren't number questions have none.
 */
export async function loadNumberSpecs(supabase: Supabase, ids: string[]): Promise<Map<string, NumberSpec> | null> {
  const out = new Map<string, NumberSpec>();
  if (ids.length === 0) return out;
  const [numberKeys, numberRules] = await Promise.all([
    rowsFor(ids, (some) =>
      supabase
        .from("question_number_keys")
        .select("question_id, position, written, tolerance_kind, tolerance, low, high")
        .in("question_id", some)
        .order("question_id")
        .order("position"),
    ),
    rowsFor(ids, (some) =>
      supabase.from("question_number_rules").select("question_id, sig_figs, unit, unit_aliases, convert_units, part_percent").in("question_id", some).order("question_id"),
    ),
  ]);
  if (numberKeys.error || numberRules.error) return null;
  for (const rules of numberRules.data ?? []) {
    const id = rules.question_id as string;
    out.set(id, {
      answers: (numberKeys.data ?? []).filter((k) => k.question_id === id).map((k) => numberAnswerOf(k)),
      sig_figs: (rules.sig_figs as number | null) ?? null,
      unit: (rules.unit as string | null) ?? null,
      unit_aliases: (rules.unit_aliases as string[] | null) ?? [],
      convert_units: rules.convert_units === true,
      part_percent: Number(rules.part_percent ?? 0),
    });
  }
  return out;
}
