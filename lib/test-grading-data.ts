import { io } from "next/cache";
import type { ClassWork, ClassTest } from "@/lib/class-content";
import { answerPagesOf } from "@/lib/answer-files-data";
import { isUuid } from "@/lib/classes";
import { isGraded, paperAsk, questionRubric, writtenAsk, type Given } from "@/lib/graded-answers";
import { passagesFor } from "@/lib/passages";
import { hasPictures } from "@/lib/question-pictures";
import { picturesFor } from "@/lib/question-pictures-data";
import { rowComments, rowPoints } from "@/lib/rubric";
import { rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import type { GradingPaper, GradingQuestion } from "@/lib/test-grading";

export type Grading = { test: ClassTest; periodLabel: string; questions: GradingQuestion[]; papers: GradingPaper[]; /** The server's clock before the points were read: ones saved after it may not be in them. */ readAt: number };

/**
 * One assessment's typed and paper answers in one period, for the teacher
 * (RLS: their own). The same students as "Needs grading" (work_to_grade): in
 * the period now, not excused, and not the Test student. Null when it isn't
 * in this class.
 */
export async function getGrading(content: ClassWork, testId: string, periodId: string): Promise<Grading | null> {
  if (!isUuid(testId) || !isUuid(periodId)) return null;
  const readAt = Date.now();
  const test = content.tests.find((t) => t.testId === testId);
  const placed = test?.assignments.find((a) => a.periodId === periodId);
  const period = content.periods.find((p) => p.id === periodId);
  if (!test || !placed || !period) return null;
  await io();
  const supabase = await createClient();
  const [cells, attempts, items] = await Promise.all([
    supabase.from("test_gradebook_cells").select("student_id, status").eq("assessment_assignment_id", placed.id).eq("enrollment_status", "active"),
    supabase.from("assessment_attempts").select("id, student_id, attempt_number, status, practice, paper").eq("assignment_id", placed.id).order("attempt_number"),
    supabase.from("assessment_items").select("question_id, position").eq("assessment_id", testId).order("position"),
  ]);
  if (cells.error || attempts.error || items.error) throw new Error("Could not load the answers to grade.");
  const here = new Set((cells.data ?? []).filter((c) => c.status !== "excused").map((c) => c.student_id as string));
  const done = (attempts.data ?? []).filter((a) => here.has(a.student_id as string) && a.status !== "in_progress" && !a.practice && !a.paper);
  const ids = done.map((a) => a.id as string);
  const given = await rowsFor(ids, (some) =>
    supabase.from("assessment_attempt_items").select("attempt_id, question_id, position, points").in("attempt_id", some).order("attempt_id").order("position"),
  );
  if (given.error) throw new Error("Could not load the answers to grade.");
  const asked = [...new Set((given.data ?? []).map((i) => i.question_id as string))];
  const rows = await rowsFor(asked, (some) => supabase.from("questions").select("id, prompt, prompt_html, answer_type").in("id", some).in("answer_type", ["written", "paper"]).order("id"));
  if (rows.error) throw new Error("Could not load the answers to grade.");
  const mine = rows.data ?? [];
  const questionIds = mine.map((q) => q.id as string);
  const inIt = new Set(questionIds);
  const [specs, answers, grades, overrides, names, pictures, passages, pages] = await Promise.all([
    rowsFor(questionIds, (some) => supabase.from("question_specs").select("question_id, spec").in("question_id", some).order("question_id")),
    rowsFor(ids, (some) =>
      supabase.from("assessment_answers").select("attempt_id, question_id, given").in("attempt_id", some).not("given", "is", null).order("attempt_id").order("question_id"),
    ),
    rowsFor(ids, (some) => supabase.from("assessment_answer_grades").select("attempt_id, question_id, points, comment, rubric_points, rubric_comments, own_points, done_by, teacher_id").in("attempt_id", some).order("attempt_id").order("question_id")),
    rowsFor(ids, (some) => supabase.from("assessment_score_overrides").select("attempt_id, score_percent, id, done_by, teacher_id").in("attempt_id", some).order("id")),
    rowsFor([...here], (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id")),
    picturesFor(supabase, mine.filter((q) => hasPictures(q.prompt as string)).map((q) => q.id as string)),
    passagesFor(supabase, questionIds),
    // A long grading session: six hours.
    answerPagesOf(supabase, ids, 6 * 3600),
  ]);
  if (specs.error || answers.error || grades.error || overrides.error || names.error) throw new Error("Could not load the answers to grade.");

  // A question's number in the assessment, up to the first random block (after it, numbers differ).
  const picked = items.data ?? [];
  const firstRandom = picked.findIndex((i) => !i.question_id);
  const numbers = new Map(picked.slice(0, firstRandom < 0 ? undefined : firstRandom).map((i, n) => [i.question_id as string, n + 1]));
  const place = new Map(picked.map((i, n) => [i.question_id as string, n]));
  const specOf = new Map((specs.data ?? []).map((s) => [s.question_id as string, s.spec as Record<string, unknown>]));
  const questions: GradingQuestion[] = mine
    .flatMap((q) => {
      const id = q.id as string;
      const type = q.answer_type as string;
      const spec = specOf.get(id);
      if (!isGraded(type)) return [];
      return [
        {
          id,
          number: numbers.get(id) ?? null,
          type,
          ask: type === "written" ? writtenAsk(spec) : paperAsk(spec),
          rubric: questionRubric(spec)?.rubric ?? null,
          looking: typeof spec?.looking === "string" ? spec.looking : null,
          prompt: q.prompt as string,
          promptHtml: (q.prompt_html as string | null) ?? null,
          pictures: pictures[id] ?? {},
          passage: passages.get(id) ?? null,
        },
      ];
    })
    .sort((a, b) => (place.get(a.id) ?? 1e6) - (place.get(b.id) ?? 1e6) || a.id.localeCompare(b.id));

  const rubricOf = new Map(questions.map((q) => [q.id, q.rubric]));
  const key = (a: { attempt_id: unknown; question_id: unknown }) => `${a.attempt_id as string}.${a.question_id as string}`;
  const answerOf = new Map((answers.data ?? []).map((a) => [key(a), a.given as Given]));
  const gradeOf = new Map((grades.data ?? []).map((g) => [key(g), g]));
  // The newest score for a whole paper wins; an empty one means "back to the graded score".
  const settled = new Map((overrides.data ?? []).map((o) => [o.attempt_id as string, o.score_percent !== null]));
  const settledBy = new Map((overrides.data ?? []).map((o) => [o.attempt_id as string, ((o.done_by ?? o.teacher_id) as string | null) ?? null]));
  const nameOf = new Map((names.data ?? []).map((n) => [n.id as string, n.display_name as string]));
  const tries = new Map<string, number>();
  for (const a of done) tries.set(a.student_id as string, (tries.get(a.student_id as string) ?? 0) + 1);
  const papers: GradingPaper[] = done
    .map((a) => ({
      attemptId: a.id as string,
      studentId: a.student_id as string,
      name: nameOf.get(a.student_id as string) ?? "Unknown student",
      attempt: tries.get(a.student_id as string)! > 1 ? `attempt ${a.attempt_number as number}` : null,
      settled: settled.get(a.id as string) === true,
      settledBy: settledBy.get(a.id as string) ?? null,
      pages: pages.get(a.id as string) ?? [],
      answers: (given.data ?? [])
        .filter((i) => i.attempt_id === a.id && inIt.has(i.question_id as string))
        .map((i) => {
          const g = gradeOf.get(key(i));
          const rubric = rubricOf.get(i.question_id as string) ?? null;
          return {
            questionId: i.question_id as string,
            position: i.position as number,
            max: Number(i.points),
            given: answerOf.get(key(i)) ?? null,
            points: g && g.points !== null ? Number(g.points) : null,
            by: ((g?.done_by ?? g?.teacher_id) as string | null | undefined) ?? null,
            comment: (g?.comment as string | null | undefined) ?? "",
            rows: rubric ? rowPoints(rubric, g?.rubric_points) : [],
            rowComments: rubric ? rowComments(rubric, g?.rubric_comments) : [],
            own: rubric && g && g.own_points !== null ? Number(g.own_points) : null,
          };
        }),
    }))
    .filter((p) => p.answers.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { test, periodLabel: period.label, questions, papers, readAt };
}

/**
 * Every period of an assessment, to grade together ("Grade" on Home): the
 * same questions, with each period's papers after the last one's.
 */
export async function getGradingAll(content: ClassWork, testId: string): Promise<Grading | null> {
  const test = content.tests.find((t) => t.testId === testId);
  if (!test) return null;
  const open = content.periods
    .filter((p) => !p.archived && test.assignments.some((a) => a.periodId === p.id))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const each = (await Promise.all(open.map((p) => getGrading(content, testId, p.id)))).filter((g) => g !== null);
  if (each.length === 0) return null;
  // Periods can be dealt different questions from a random block.
  const questions = new Map(each.flatMap((g) => g.questions).map((q) => [q.id, q]));
  return {
    test,
    periodLabel: "All periods",
    questions: [...questions.values()].sort((a, b) => (a.number ?? 1e6) - (b.number ?? 1e6)),
    papers: each.flatMap((g) => g.papers.map((p) => ({ ...p, period: g.periodLabel }))),
    readAt: Math.min(...each.map((g) => g.readAt)),
  };
}
