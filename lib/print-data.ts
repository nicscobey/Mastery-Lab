import { io } from "next/cache";
import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { hasPictures } from "@/lib/question-pictures";
import { picturesFor } from "@/lib/question-pictures-data";
import { passagesFor } from "@/lib/passages";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";
import { rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { numberKeySummary, shownAnswerText, shownOf } from "@/lib/number-answer";
import { printOptionsOf, type PrintedQuestion, type PrintMode, type PrintOptions } from "@/lib/print";
import { isGraded, writtenAsk } from "@/lib/graded-answers";
import { isPlaced, placedAsk, type PlacedSpec } from "@/lib/placed-answers";
import { loadNumberSpecs } from "@/lib/question-bank";
import { BLANK_KEY_COLUMNS, blankKeyLine, shownAnswer, specFromKey, wordBank, type BlankKey } from "@/lib/blanks-answer";

// Reads for printing assessments (docs/one-page-builder-design.md §11): the
// saved print sets of an assessment, and one set with every version's
// questions, choices in print order and answers. Teacher-only (RLS: own
// rows).

export type PrintSetSummary = { id: string; createdAt: string; mode: PrintMode; count: number; options: PrintOptions };

export type PrintInfo = {
  sets: PrintSetSummary[];
  /** Random blocks make versions differ in questions, not just order. */
  hasRandomBlocks: boolean;
  questionCount: number;
  /** Draft questions on it: they print as they are, but stay drafts (not locked like printed ones). */
  draftCount: number;
};

export async function getPrintInfo(testId: string): Promise<PrintInfo> {
  await io();
  const supabase = await createClient();
  const [sets, items] = await Promise.all([
    supabase.from("print_sets").select("id, created_at, mode, count, options").eq("assessment_id", testId).order("created_at", { ascending: false }).limit(20),
    supabase.from("assessment_items").select("kind, draw_count, questions(status)").eq("assessment_id", testId),
  ]);
  if (sets.error || items.error) throw new Error("Could not load printing.");
  return {
    sets: (sets.data ?? []).map((s) => ({
      id: s.id,
      createdAt: s.created_at,
      mode: s.mode === "versions" ? "versions" : "same",
      count: s.count,
      options: printOptionsOf(s.options),
    })),
    hasRandomBlocks: (items.data ?? []).some((i) => i.kind === "random"),
    questionCount: (items.data ?? []).reduce((n, i) => n + (i.kind === "random" ? (i.draw_count ?? 0) : 1), 0),
    draftCount: (items.data ?? []).filter((i) => {
      const q = i.questions as { status?: string } | { status?: string }[] | null;
      return (Array.isArray(q) ? q[0]?.status : q?.status) === "draft";
    }).length,
  };
}

export type PrintSet = PrintSetSummary & {
  title: string;
  kind: "quiz" | "test";
  instructionsHtml: string | null;
  /** The stored files and pictures in the instructions (R2): pictures print; files print as their names. */
  instructionsFiles: FileMap;
  sheets: SheetId[];
  versions: { number: number; questions: PrintedQuestion[] }[];
};

type PaperEntry = { item_id: string; question_id: string; points: number | string; choices: string[] | null };

export async function getPrintSet(testId: string, setId: string): Promise<PrintSet | null> {
  await io();
  const supabase = await createClient();
  const [set, test, versions] = await Promise.all([
    supabase.from("print_sets").select("id, created_at, mode, count, options, assessment_id").eq("id", setId).maybeSingle(),
    supabase.from("assessments").select("title, kind, instructions_html, reference_sheet_ids").eq("id", testId).maybeSingle(),
    supabase.from("print_versions").select("number, paper").eq("set_id", setId).order("number"),
  ]);
  if (set.error || test.error || versions.error) throw new Error("Could not load this print set.");
  if (!set.data || !test.data || set.data.assessment_id !== testId) return null;

  const papers = (versions.data ?? []).map((v) => ({ number: v.number, paper: (v.paper ?? []) as PaperEntry[] }));
  const ids = [...new Set(papers.flatMap((p) => p.paper.map((e) => e.question_id)))];
  const [questions, choices, keys, choiceKeys, blankKeys, specs] = await Promise.all([
    rowsFor(ids, (some) => supabase.from("questions").select("id, prompt, prompt_html, answer_type").in("id", some).order("id")),
    rowsFor(ids, (some) => supabase.from("question_choices").select("id, question_id, body, body_html").in("question_id", some).order("id")),
    rowsFor(ids, (some) =>
      supabase.from("question_answer_keys").select("question_id, correct_choice_id, explanation, explanation_html").in("question_id", some).order("question_id"),
    ),
    rowsFor(ids, (some) => supabase.from("question_choice_keys").select("question_id, choice_id").in("question_id", some).order("question_id").order("choice_id")),
    rowsFor(ids, (some) =>
      supabase
        .from("question_blank_keys")
        .select(BLANK_KEY_COLUMNS)
        .in("question_id", some)
        .order("question_id")
        .order("position"),
    ),
    rowsFor(ids, (some) => supabase.from("question_specs").select("question_id, spec").in("question_id", some).order("question_id")),
  ]);
  if (questions.error || choices.error || keys.error || choiceKeys.error || blankKeys.error || specs.error) throw new Error("Could not load this print set's questions.");
  const numbers = await loadNumberSpecs(
    supabase,
    (questions.data ?? []).filter((q) => q.answer_type === "number").map((q) => q.id as string),
  );
  if (!numbers) throw new Error("Could not load this print set's questions.");
  const numberOf = (id: string) => {
    const spec = numbers.get(id);
    if (!spec) return null;
    const first = spec.answers[0];
    const short = first ? shownAnswerText(shownOf(first, spec.unit)) : "?";
    return { asksUnit: Boolean(spec.unit), short, full: numberKeySummary(spec) };
  };
  const question = new Map((questions.data ?? []).map((q) => [q.id, q]));
  // Fill in the blanks: menus print their options; the key has the answers.
  const blanksOf = (id: string) => {
    if (question.get(id)?.answer_type !== "blanks") return null;
    const rows = ((blankKeys.data ?? []) as (BlankKey & { question_id: string })[]).filter((k) => k.question_id === id);
    const specs = rows.map(specFromKey);
    return {
      options: specs.map((b) => (b.kind === "dropdown" ? b.options : null)),
      bank: wordBank(specs),
      answers: specs.map(shownAnswer),
      key: rows.map(blankKeyLine),
    };
  };
  const gradedOf = (id: string) => {
    const type = question.get(id)?.answer_type;
    if (!isGraded(type)) return null;
    const spec = (specs.data ?? []).find((x) => x.question_id === id)?.spec as Record<string, unknown> | undefined;
    return { type, minWords: writtenAsk(spec).min, looking: typeof spec?.looking === "string" ? spec.looking : null };
  };
  const placedOf = (id: string, version: number) => {
    const type = question.get(id)?.answer_type;
    const spec = (specs.data ?? []).find((x) => x.question_id === id)?.spec as PlacedSpec | undefined;
    // Mixed up the same way each time this version is printed.
    return isPlaced(type) && spec ? { type, spec, ask: placedAsk(type, spec, `${setId}.${version}.${id}`) } : null;
  };
  const rightIds = (id: string) => (choiceKeys.data ?? []).filter((k) => k.question_id === id).map((k) => k.choice_id as string);
  const choice = new Map((choices.data ?? []).map((c) => [c.id, c]));
  const key = new Map((keys.data ?? []).map((k) => [k.question_id, k.correct_choice_id as string | null]));
  const why = new Map((keys.data ?? []).map((k) => [k.question_id, k.explanation as string | null]));
  const whyHtml = new Map((keys.data ?? []).map((k) => [k.question_id, k.explanation_html as string | null]));
  const pictured = [
    ...(questions.data ?? []).filter((q) => hasPictures(q.prompt) || q.answer_type === "click").map((q) => q.id as string),
    ...(choices.data ?? []).filter((c) => hasPictures(c.body)).map((c) => c.question_id as string),
    ...(keys.data ?? []).filter((k) => hasPictures(k.explanation)).map((k) => k.question_id as string),
  ];
  const [pictures, passages] = await Promise.all([picturesFor(supabase, pictured, { explanations: true }), passagesFor(supabase, ids)]);

  return {
    id: set.data.id,
    createdAt: set.data.created_at,
    mode: set.data.mode === "versions" ? "versions" : "same",
    count: set.data.count,
    options: printOptionsOf(set.data.options),
    title: test.data.title,
    kind: test.data.kind === "test" ? "test" : "quiz",
    instructionsHtml: test.data.instructions_html ?? null,
    instructionsFiles: await filesFor(supabase, test.data.instructions_html as string | null),
    sheets: allowedSheets(test.data.reference_sheet_ids),
    versions: papers.map((p) => ({
      number: p.number,
      questions: p.paper.map((e) => {
        const order = (e.choices ?? []).filter((id) => choice.has(id));
        const right = key.get(e.question_id) ?? null;
        const at = right ? order.indexOf(right) : -1;
        return {
          questionId: e.question_id,
          prompt: question.get(e.question_id)?.prompt ?? "",
          promptHtml: (question.get(e.question_id)?.prompt_html as string | null | undefined) ?? null,
          points: Number(e.points),
          choices: order.map((id) => ({ id, body: choice.get(id)!.body, body_html: (choice.get(id)!.body_html as string | null) ?? null })),
          correct: at >= 0 ? at : null,
          rightSet:
            question.get(e.question_id)?.answer_type === "choices"
              ? order.flatMap((id, j) => (rightIds(e.question_id).includes(id) ? [j] : []))
              : null,
          explanation: why.get(e.question_id) ?? null,
          explanationHtml: whyHtml.get(e.question_id) ?? null,
          graded: gradedOf(e.question_id),
          placed: placedOf(e.question_id, p.number),
          number: numberOf(e.question_id),
          blanks: blanksOf(e.question_id),
          pictures: pictures[e.question_id] ?? {},
          ...(passages.has(e.question_id) ? { passage: passages.get(e.question_id) } : {}),
        };
      }),
    })),
  };
}
