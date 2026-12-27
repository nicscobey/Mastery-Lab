import { paperAsk, previewRubric, writtenAsk } from "@/lib/graded-answers";
import { isPlaced, placedAsk, type PlacedSpec } from "@/lib/placed-answers";
import { passagesFor } from "@/lib/passages";
import { withPaperPictures } from "@/lib/question-pictures-data";
import { drawExactly, drawGroups } from "@/lib/passage-draw";
import { io } from "next/cache";
import { cache } from "react";
import { BLANK_KEY_COLUMNS, shuffledLayout, specFromKey, type BlankKey, type BlankSpec } from "@/lib/blanks-answer";
import { toAnswerType, type AnswerType } from "@/lib/question-types";
import { isUuid } from "@/lib/classes";
import type { ClassOutline, ClassTest } from "@/lib/class-content";
import { toAttemptCounts, type AttemptCounts } from "@/lib/gradebook";
import type { NumberSpec } from "@/lib/number-answer";
import { loadNumberSpecs } from "@/lib/question-bank";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";
import { stillTakingCount, type BuilderItem, type ReleaseRule, type TestKind, type TestStudentStatus } from "@/lib/test-rules";
import type { PaperQuestion } from "@/lib/test-sitting";

// Read-only queries for the test builder (docs/redesign-phase-8-plan.md, 8a).
// They run as the signed-in teacher, so RLS returns only their own rows. Call
// after requireTeacher() and getClassWork(), inside a <Suspense> boundary.

export type BuilderQuestion = {
  id: string;
  objectiveId: string;
  prompt: string;
  answerType: AnswerType;
  status: "draft" | "active" | "archived";
  /** Its shared passage's title (K5): students see the passage with it. */
  passage?: string | null;
  /** Its shared passage (K5): a random block draws a passage's questions together. */
  passageId?: string | null;
};

export type BuilderSkill = {
  id: string;
  title: string;
  unitId: string | null;
  /** Active questions, newest last, with how the class does on them in practice. */
  questions: (BuilderQuestion & {
    /** "Correct in practice" this school year (all periods). */
    answers: number;
    correct: number;
    topWrong: string | null;
    held: boolean;
  })[];
};

/** The test in one period: its dates, settings and how far students are. */
export type TestPeriod = {
  id: string;
  periodId: string;
  opensAt: string;
  /** null: no close time (open until "Close now"). */
  closesAt: string | null;
  graded: boolean;
  sheets: SheetId[];
  release: ReleaseRule;
  showAnswers: boolean;
  releasedAt: string | null;
  /** The teacher hid the scores (Grades, "Hide scores"): nobody sees one until they're shared again. */
  hidden: boolean;
  archived: boolean;
  /** A student, or the Test student, has started it. */
  started: boolean;
  counts: { notStarted: number; inProgress: number; submitted: number; missing: number };
  /** Students who can still take it (working, or before their own close with an attempt left). */
  stillTaking: number;
};

export type TestBuilder = {
  test: {
    id: string;
    title: string;
    kind: TestKind;
    instructions: string | null;
    status: "draft" | "published";
    timeLimitMinutes: number;
    shuffleQuestions: boolean;
    shuffleChoices: boolean;
    /** With another attempt, which counts. */
    attemptCounts: AttemptCounts;
    /** Students add photos of paper answers for this long after they submit; null: they hand in the paper. */
    paperUploadMinutes: number | null;
    archived: boolean;
    /** The hidden skill: "Only on this assessment". */
    ownSkillId: string;
  };
  placed: ClassTest;
  items: BuilderItem[];
  /** Every question the items name, and the test's own questions. */
  questions: BuilderQuestion[];
  /** The class's skills (home and shared), not archived. */
  skills: BuilderSkill[];
  /** Questions this test holds out of practice. */
  heldHere: string[];
  /** A student has started: the questions are locked. */
  started: boolean;
  /** One per period it's assigned to (archived ones included). */
  periods: TestPeriod[];
};

const QUESTION_COLUMNS = "id, objective_id, prompt, answer_type, status, passage_id";
type QuestionRow = { id: string; objective_id: string; prompt: string; answer_type: string; status: string; passage_id: string | null };

/** An assessment with everything kept on it, in one read: its items and their questions, its periods, access code and print sets. */
export const readAssessment = cache(async (testId: string) => {
  if (!isUuid(testId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assessments")
    .select(
      `id, title, kind, instructions, instructions_html, status, time_limit_minutes, shuffle_questions, shuffle_choices, attempt_counts, archived_at,
       test_only_objective_id, paper_upload_minutes, one_at_a_time, allow_back, calculator, reference_sheet_ids, results_release, show_answers,
       practice_missed, points_back, points_back_days, code_lock_after, attempts_allowed, attempt_wait, show_questions_after_close, updated_at,
       items:assessment_items(kind, question_id, objective_id, draw_count, points, question:questions(${QUESTION_COLUMNS})),
       periods:assessment_assignments(id, class_id, opens_at, closes_at, graded, reference_sheet_ids, results_release, show_answers, results_released_at,
         results_hidden_at, archived_at, due_at, grade_locks_at, after_lock, due_day, due_rule, calculator),
       code:assessment_access_codes(code), activity:activities(id, category_id), sets:print_sets(id, created_at, mode, count, options)`,
    )
    .eq("id", testId)
    .order("position", { referencedTable: "items" })
    .order("created_at", { referencedTable: "sets", ascending: false })
    .limit(20, { referencedTable: "sets" })
    .maybeSingle();
  if (error) throw new Error("Could not load this test.");
  if (!data) return null;
  // One row or a list of one, as the link between the tables allows.
  const one = <T,>(x: unknown) => ((Array.isArray(x) ? x[0] : x) ?? null) as T | null;
  return {
    ...data,
    items: data.items.map((i) => ({ ...i, question: one<QuestionRow>(i.question) })),
    code: one<{ code: string }>(data.code)?.code ?? null,
    activity: one<{ id: string; category_id: string | null }>(data.activity),
  };
});

/** The builder for a test in this class, or null if it isn't one. */
export async function getTestBuilder(content: ClassOutline, testId: string): Promise<TestBuilder | null> {
  if (!isUuid(testId)) return null;
  const placed = content.tests.find((t) => t.testId === testId);
  if (!placed) return null;
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });

  const skills = content.skills.filter((s) => !s.archived);
  const test = await readAssessment(testId);
  if (!test) return null;
  const ownSkillId = test.test_only_objective_id as string;
  const picked = test.items.flatMap((i) => (i.kind === "question" && i.question ? [i.question] : []));
  const skillIds = skills.map((s) => s.id);
  const assignmentIds = placed.assignments.map((a) => a.id);
  const [bank, own, stats, held, attempts, cells] = await Promise.all([
    rowsFor(skillIds, (ids) =>
      supabase
        .from("questions")
        .select("id, objective_id, prompt, answer_type, status, passage_id, created_at")
        .in("objective_id", ids)
        .eq("status", "active")
        .order("created_at")
        .order("id"),
    ),
    allRows(() => supabase.from("questions").select(QUESTION_COLUMNS).eq("objective_id", ownSkillId).order("id")),
    allRows(() =>
      supabase
        .from("skill_question_stats")
        .select("question_id, answers, correct, top_wrong_choice_id")
        .eq("course_id", content.course.id)
        .is("class_id", null)
        .order("question_id"),
    ),
    allRows(() => supabase.from("held_questions").select("question_id, assessment_id").order("question_id").order("assessment_id")),
    assignmentIds.length
      ? // One attempt of each period, if there is any.
        everyone.from("assessment_assignments").select("id, attempts:assessment_attempts(id)").eq("assessment_id", testId).limit(1, { referencedTable: "attempts" })
      : empty(),
    rowsFor(assignmentIds, (ids) =>
      supabase
        .from("test_gradebook_cells")
        .select("assessment_assignment_id, student_id, status, past_close, attempts_used, attempts_allowed")
        .in("assessment_assignment_id", ids)
        .eq("enrollment_status", "active")
        .order("assessment_assignment_id")
        .order("student_id"),
    ),
  ]);
  if (
    bank.error ||
    own.error ||
    stats.error ||
    held.error ||
    attempts.error ||
    cells.error
  ) {
    throw new Error("Could not load this test.");
  }

  const wrongIds = [...new Set((stats.data ?? []).map((r) => r.top_wrong_choice_id as string | null).filter(Boolean))] as string[];
  const choices = await rowsFor(wrongIds, (ids) => supabase.from("question_choices").select("id, body").in("id", ids).order("id"));
  if (choices.error) throw new Error("Could not load this test.");
  const choiceBody = new Map((choices.data ?? []).map((c) => [c.id as string, c.body as string]));
  const statFor = new Map((stats.data ?? []).map((r) => [r.question_id as string, r]));
  const heldIds = new Set((held.data ?? []).map((h) => h.question_id as string));

  const passageIds = [
    ...new Set([...(bank.data ?? []), ...(own.data ?? []), ...picked].map((q) => q.passage_id as string | null).filter(Boolean)),
  ] as string[];
  const passageRows = await rowsFor(passageIds, (ids) => supabase.from("question_passages").select("id, title").in("id", ids).order("id"));
  const passageTitle = new Map((passageRows.data ?? []).map((p) => [p.id as string, p.title as string]));
  const toQuestion = (q: { id: string; objective_id: string; prompt: string; answer_type: string; status: string; passage_id?: string | null }): BuilderQuestion => ({
    id: q.id,
    objectiveId: q.objective_id,
    prompt: q.prompt,
    answerType: toAnswerType(q.answer_type),
    status: q.status as BuilderQuestion["status"],
    passage: q.passage_id ? (passageTitle.get(q.passage_id) ?? null) : null,
    passageId: q.passage_id ?? null,
  });
  const questions = new Map<string, BuilderQuestion>();
  const started = new Set((attempts.data ?? []).filter((a) => a.attempts.length > 0).map((a) => a.id as string));
  for (const q of [...(own.data ?? []), ...picked]) questions.set(q.id, toQuestion(q));

  return {
    test: {
      id: test.id as string,
      title: test.title as string,
      kind: test.kind as TestKind,
      instructions: test.instructions as string | null,
      status: test.status as "draft" | "published",
      timeLimitMinutes: test.time_limit_minutes as number,
      shuffleQuestions: Boolean(test.shuffle_questions),
      shuffleChoices: Boolean(test.shuffle_choices),
      attemptCounts: toAttemptCounts(test.attempt_counts),
      paperUploadMinutes: (test.paper_upload_minutes as number | null) ?? null,
      archived: test.archived_at !== null,
      ownSkillId,
    },
    placed,
    items: test.items.map((i) =>
      i.kind === "question"
        ? { kind: "question" as const, questionId: i.question_id as string, points: Number(i.points) }
        : { kind: "random" as const, objectiveId: i.objective_id as string, count: i.draw_count as number, points: Number(i.points) },
    ),
    questions: [...questions.values()],
    skills: skills.map((s) => ({
      id: s.id,
      title: s.title,
      unitId: s.unitId,
      questions: (bank.data ?? [])
        .filter((q) => q.objective_id === s.id)
        .map((q) => {
          const stat = statFor.get(q.id);
          return {
            ...toQuestion(q),
            answers: Number(stat?.answers ?? 0),
            correct: Number(stat?.correct ?? 0),
            topWrong: stat?.top_wrong_choice_id ? (choiceBody.get(stat.top_wrong_choice_id) ?? null) : null,
            held: heldIds.has(q.id),
          };
        }),
    })),
    heldHere: (held.data ?? []).filter((h) => h.assessment_id === testId).map((h) => h.question_id as string),
    started: started.size > 0,
    periods: test.periods.map((p) => {
      const mine = (cells.data ?? []).filter((c) => c.assessment_assignment_id === p.id);
      const n = (status: string) => mine.filter((c) => c.status === status).length;
      return {
        id: p.id as string,
        periodId: p.class_id as string,
        opensAt: p.opens_at as string,
        closesAt: (p.closes_at as string | null) ?? null,
        graded: Boolean(p.graded),
        sheets: allowedSheets(p.reference_sheet_ids),
        release: p.results_release as ReleaseRule,
        showAnswers: Boolean(p.show_answers),
        releasedAt: p.results_hidden_at ? null : (p.results_released_at as string | null),
        hidden: p.results_hidden_at !== null,
        archived: p.archived_at !== null,
        started: started.has(p.id),
        counts: { notStarted: n("not_started"), inProgress: n("in_progress"), submitted: n("submitted"), missing: n("missing") },
        stillTaking: stillTakingCount(
          mine.map((c) => ({
            removed: false,
            status: c.status as TestStudentStatus,
            pastClose: Boolean(c.past_close),
            attemptsUsed: Number(c.attempts_used ?? 0),
            // The period's attempts, or more for this student (8c); null = unlimited.
            attemptsAllowed: c.attempts_allowed === null ? null : Number(c.attempts_allowed ?? 1),
          })),
        ),
      };
    }),
  };
}

const empty = () => Promise.resolve({ data: [] as never[], error: null });

/**
 * The teacher's "Preview as student": a paper as one student might get it
 * (random blocks drawn now, shuffles applied), with the keys so the preview
 * can score itself. Nothing is written.
 */
export async function getTestPreview(builder: TestBuilder): Promise<{
  paper: PaperQuestion[];
  /** The right choice's id, All that apply's right ids, or a number question's key. */
  keys: Record<string, string | string[] | NumberSpec | BlankSpec[] | PlacedSpec>;
}> {
  await io();
  const picked: { questionId: string; points: number }[] = [];
  const used = new Set(builder.items.flatMap((i) => (i.kind === "question" ? [i.questionId] : [])));
  for (const item of builder.items) {
    if (item.kind === "question") {
      picked.push({ questionId: item.questionId, points: item.points });
      continue;
    }
    // As on a real paper (private.random_draw): a passage's questions come
    // together, in the skill's order, and count as that many of the N.
    const pool = (builder.skills.find((s) => s.id === item.objectiveId)?.questions ?? []).filter((q) => !q.held && !used.has(q.id));
    const groups = drawGroups(pool, (q) => q.passageId ?? null);
    // N that can't be made exactly (the builder says so): whole groups while they fit.
    const drawn = drawExactly(groups, item.count) ?? fitWhole(shuffle(groups), item.count);
    for (const q of drawn) {
      used.add(q.id);
      picked.push({ questionId: q.id, points: item.points });
    }
  }
  if (picked.length === 0) return { paper: [], keys: {} };
  const supabase = await createClient();
  // Shared passages (K5): a passage's questions shuffle as one group, in their own order, as on a real paper.
  const passages = await passagesFor(supabase, picked.map((p) => p.questionId));
  const order = builder.test.shuffleQuestions ? shuffleInGroups(picked, (p) => passages.get(p.questionId)?.id ?? null) : picked;
  const ids = order.map((p) => p.questionId);
  const [questions, choices, keys, choiceKeys, blankKeys, specs] = await Promise.all([
    supabase.from("questions").select("id, prompt, prompt_html, answer_type").in("id", ids),
    supabase.from("question_choices").select("id, question_id, body, body_html, position").in("question_id", ids).order("position"),
    supabase.from("question_answer_keys").select("question_id, correct_choice_id, part_points").in("question_id", ids),
    supabase.from("question_choice_keys").select("question_id, choice_id").in("question_id", ids),
    supabase
      .from("question_blank_keys")
      .select(BLANK_KEY_COLUMNS)
      .in("question_id", ids)
      .order("position"),
    supabase.from("question_specs").select("question_id, spec").in("question_id", ids),
  ]);
  if (questions.error || choices.error || keys.error || choiceKeys.error || blankKeys.error || specs.error) throw new Error("Could not build the preview.");
  const numberIds = (questions.data ?? []).filter((q) => q.answer_type === "number").map((q) => q.id as string);
  const numbers = await loadNumberSpecs(supabase, numberIds);
  if (!numbers) throw new Error("Could not build the preview.");
  const prompt = new Map((questions.data ?? []).map((q) => [q.id as string, q.prompt as string]));
  const promptHtml = new Map((questions.data ?? []).map((q) => [q.id as string, (q.prompt_html as string | null) ?? null]));
  const typeOf = new Map((questions.data ?? []).map((q) => [q.id as string, toAnswerType(q.answer_type)]));
  // A question the teacher grades: what the student is told (not what the teacher looks for).
  // Things to place come mixed up.
  const asks = new Map<string, PaperQuestion["ask"]>(
    (specs.data ?? []).map((s): [string, PaperQuestion["ask"]] => {
      const type = typeOf.get(s.question_id as string);
      if (isPlaced(type)) return [s.question_id as string, placedAsk(type, s.spec as PlacedSpec, String(Math.random()))];
      const ask = type === "paper" ? paperAsk({ ...(s.spec as object), upload: builder.test.paperUploadMinutes !== null }) : writtenAsk(s.spec);
      return [s.question_id as string, { ...ask, ...previewRubric(s.spec) }];
    }),
  );
  const allOrNothing = new Set((keys.data ?? []).filter((k) => k.part_points === false).map((k) => k.question_id as string));
  // Fill in the blanks: each question's blanks, as the teacher wrote them.
  const blanksOf = new Map<string, BlankSpec[]>();
  for (const q of questions.data ?? []) {
    if (q.answer_type !== "blanks") continue;
    blanksOf.set(q.id as string, ((blankKeys.data ?? []) as (BlankKey & { question_id: string })[]).filter((k) => k.question_id === q.id).map(specFromKey));
  }
  const paper = order.map((p, i) => {
    const own = (choices.data ?? []).filter((c) => c.question_id === p.questionId).map((c) => ({ id: c.id as string, body: c.body as string, body_html: (c.body_html as string | null) ?? null }));
    return {
      position: i + 1,
      question_id: p.questionId,
      prompt: prompt.get(p.questionId) ?? "",
      prompt_html: promptHtml.get(p.questionId) ?? null,
      points: p.points,
      choices: builder.test.shuffleChoices ? shuffle(own) : own,
      choice_id: null,
      flagged: false,
      answer_type: typeOf.get(p.questionId) ?? "choice",
      ask: asks.get(p.questionId) ?? null,
      given: null,
      blanks: blanksOf.has(p.questionId)
        ? shuffledLayout(blanksOf.get(p.questionId)!, shuffle)
        : null,
      blank_answers: null,
      choice_ids: null,
      asks_unit: Boolean(numbers.get(p.questionId)?.unit),
      typed_answer: null,
      typed_unit: null,
      part_points: !allOrNothing.has(p.questionId),
      ...(passages.has(p.questionId) ? { passage: passages.get(p.questionId) } : {}),
    };
  });
  const keyOf: Record<string, string | string[] | NumberSpec | BlankSpec[] | PlacedSpec> = {};
  for (const s of specs.data ?? []) if (isPlaced(typeOf.get(s.question_id as string))) keyOf[s.question_id as string] = s.spec as PlacedSpec;
  for (const k of keys.data ?? []) if (k.correct_choice_id) keyOf[k.question_id as string] = k.correct_choice_id as string;
  for (const k of choiceKeys.data ?? []) {
    const id = k.question_id as string;
    const list = Array.isArray(keyOf[id]) ? (keyOf[id] as string[]) : [];
    keyOf[id] = [...list, k.choice_id as string];
  }
  for (const [id, spec] of numbers) keyOf[id] = spec;
  for (const [id, specs] of blanksOf) keyOf[id] = specs;
  // Pictures, with links made for the teacher, as a student's paper gets them.
  await withPaperPictures(supabase, paper as PaperQuestion[]);
  return { paper, keys: keyOf };
}

/** Whole groups, in the given order, while they fit in `count`. */
function fitWhole<T>(groups: T[][], count: number): T[] {
  const out: T[] = [];
  for (const g of groups) if (out.length + g.length <= count) out.push(...g);
  return out;
}

/** Shuffles groups (items sharing a key) as one, keeping each group's own order; items without a key are groups of one. */
function shuffleInGroups<T>(list: T[], keyOf: (item: T) => string | null): T[] {
  const groups = new Map<string, T[]>();
  list.forEach((item, i) => {
    const key = keyOf(item) ?? `#${i}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  return shuffle([...groups.values()]).flat();
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The live view's first state (get_assessment_live), or null if it isn't the teacher's test. */
export async function getLiveState(testId: string): Promise<Record<string, unknown> | null> {
  if (!isUuid(testId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_live", { p_assessment_id: testId });
  if (error) return null;
  return (data as Record<string, unknown>) ?? null;
}
