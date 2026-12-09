import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import type { ClassContent, ClassTest } from "@/lib/class-content";
import { createClient } from "@/lib/supabase/server";
import type { BuilderItem, TestKind } from "@/lib/test-rules";

// Read-only queries for the test builder (docs/redesign-phase-8-plan.md, 8a).
// They run as the signed-in teacher, so RLS returns only their own rows. Call
// after requireTeacher() and getClassContent(), inside a <Suspense> boundary.

export type BuilderQuestion = {
  id: string;
  objectiveId: string;
  prompt: string;
  status: "draft" | "active" | "archived";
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
    archived: boolean;
    /** The hidden skill: "Only on this test". */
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
};

/** The builder for a test in this class, or null if it isn't one. */
export async function getTestBuilder(content: ClassContent, testId: string): Promise<TestBuilder | null> {
  if (!isUuid(testId)) return null;
  const placed = content.tests.find((t) => t.testId === testId);
  if (!placed) return null;
  await io();
  const supabase = await createClient();

  const skills = content.skills.filter((s) => !s.archived);
  const [test, items] = await Promise.all([
    supabase
      .from("assessments")
      .select("id, title, kind, instructions, status, time_limit_minutes, shuffle_questions, shuffle_choices, archived_at, test_only_objective_id")
      .eq("id", testId)
      .maybeSingle(),
    supabase
      .from("assessment_items")
      .select("kind, question_id, objective_id, draw_count, points")
      .eq("assessment_id", testId)
      .order("position"),
  ]);
  if (test.error || items.error) throw new Error("Could not load this test.");
  if (!test.data) return null;
  const ownSkillId = test.data.test_only_objective_id as string;

  const pickedIds = (items.data ?? []).filter((i) => i.kind === "question").map((i) => i.question_id as string);
  const skillIds = skills.map((s) => s.id);
  const assignmentIds = placed.assignments.map((a) => a.id);
  const [bank, own, picked, stats, held, attempts] = await Promise.all([
    skillIds.length
      ? supabase
          .from("questions")
          .select("id, objective_id, prompt, status, created_at")
          .in("objective_id", skillIds)
          .eq("status", "active")
          .order("created_at")
          .limit(5000)
      : empty(),
    supabase.from("questions").select("id, objective_id, prompt, status").eq("objective_id", ownSkillId),
    pickedIds.length ? supabase.from("questions").select("id, objective_id, prompt, status").in("id", pickedIds) : empty(),
    supabase
      .from("skill_question_stats")
      .select("question_id, answers, correct, top_wrong_choice_id")
      .eq("course_id", content.course.id)
      .is("class_id", null),
    supabase.from("held_questions").select("question_id, assessment_id"),
    assignmentIds.length
      ? supabase.from("assessment_attempts").select("id").in("assignment_id", assignmentIds).limit(1)
      : empty(),
  ]);
  if (bank.error || own.error || picked.error || stats.error || held.error || attempts.error) {
    throw new Error("Could not load this test.");
  }

  const wrongIds = [...new Set((stats.data ?? []).map((r) => r.top_wrong_choice_id as string | null).filter(Boolean))] as string[];
  const choices = wrongIds.length
    ? await supabase.from("question_choices").select("id, body").in("id", wrongIds)
    : { data: [] as { id: string; body: string }[], error: null };
  if (choices.error) throw new Error("Could not load this test.");
  const choiceBody = new Map((choices.data ?? []).map((c) => [c.id as string, c.body as string]));
  const statFor = new Map((stats.data ?? []).map((r) => [r.question_id as string, r]));
  const heldIds = new Set((held.data ?? []).map((h) => h.question_id as string));

  const toQuestion = (q: { id: string; objective_id: string; prompt: string; status: string }): BuilderQuestion => ({
    id: q.id,
    objectiveId: q.objective_id,
    prompt: q.prompt,
    status: q.status as BuilderQuestion["status"],
  });
  const questions = new Map<string, BuilderQuestion>();
  for (const q of [...(own.data ?? []), ...(picked.data ?? [])]) questions.set(q.id, toQuestion(q));

  return {
    test: {
      id: test.data.id as string,
      title: test.data.title as string,
      kind: test.data.kind as TestKind,
      instructions: test.data.instructions as string | null,
      status: test.data.status as "draft" | "published",
      timeLimitMinutes: test.data.time_limit_minutes as number,
      shuffleQuestions: Boolean(test.data.shuffle_questions),
      shuffleChoices: Boolean(test.data.shuffle_choices),
      archived: test.data.archived_at !== null,
      ownSkillId,
    },
    placed,
    items: (items.data ?? []).map((i) =>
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
    started: (attempts.data ?? []).length > 0,
  };
}

const empty = () => Promise.resolve({ data: [] as never[], error: null });
