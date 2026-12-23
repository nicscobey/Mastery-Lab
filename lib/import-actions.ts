"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { MAX_BLANK_NEVER, MAX_BLANKS } from "@/lib/blanks-answer";
import type { BlankPayload } from "@/lib/canvas-blanks";
import { isUuid } from "@/lib/classes";
import { RELOAD } from "@/lib/db-errors";
import { feedbackArgs, MAX_CHOICE_FEEDBACK } from "@/lib/choice-feedback";
import { IMPORT_BATCH_SIZE, LIMITS } from "@/lib/import-limits";
import { type GradedSpec, type GradedType, isGraded, readGradedSpec } from "@/lib/graded-answers";
import { decOf, decText, type NumberAnswer, type NumberSpec } from "@/lib/number-answer";
import { type ClickSpec, isPlaced, type PlacedSpec, type PlacedType, readPlacedSpec } from "@/lib/placed-answers";
import { loadNumberSpecs } from "@/lib/question-bank";
import { plainText, questionPictureIds } from "@/lib/question-pictures";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Saves questions parsed in the browser from a Canvas export. The browser's
// parse is never trusted: every field is re-validated here, and every write
// goes through the same RPCs as the question editor (create_question, then
// activate_question), which check ownership and content again.

export type ImportTarget =
  | { kind: "existing"; objectiveId: string }
  | { kind: "new"; title: string; code: string; courseId: string; unitId: string | null };

export type ImportItem = {
  prompt: string;
  choices: string[];
  correctIndex: number;
  explanation: string;
  /** A number question: its key (sig figs and units off). It then has no choices, and correctIndex is 0. */
  number?: NumberSpec;
  /** All that apply: every right choice, 1-based (correctIndex is the first). */
  correctSet?: number[];
  /** Feedback for each answer: one entry per choice, in order. */
  feedback?: string[];
  /** Fill in the blanks (K4): each blank's key, as create_blanks_question takes it. No choices; correctIndex is 0. */
  blanks?: BlankPayload[];
  /** Matching, order, sort, click the picture, typed, and paper or file, as create_spec_question takes them. No choices; correctIndex is 0. */
  spec?: { type: PlacedType | GradedType; settings: PlacedSpec | GradedSpec };
  /** False: points only for a wholly right answer. */
  partPoints?: false;
  /**
   * Its pictures, already uploaded by the browser (lib/canvas-course/import-pictures.ts),
   * as set_question_pictures takes them: one for each [[picture:<id>]] line in its texts.
   */
  pictures?: ImportItemPicture[];
};

export type ImportItemPicture = { id: string; path: string; width: number; height: number; alt: string };

export type ImportBatchResult =
  | {
      ok: true;
      objectiveId: string;
      imported: number;
      duplicates: string[];
      failed: { prompt: string; reason: string }[];
    }
  | { ok: false; error: string };

const isText = (v: unknown, max: number, allowEmpty = false): v is string =>
  typeof v === "string" && v.length <= max && (allowEmpty || v.trim().length > 0);

/** A number key's shape. The database checks the numbers themselves (create_number_question). */
function validNumber(n: unknown): n is NumberSpec {
  if (typeof n !== "object" || n === null) return false;
  const s = n as Record<string, unknown>;
  const short = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 60;
  return (
    Array.isArray(s.answers) &&
    s.answers.length >= 1 &&
    s.answers.length <= 10 &&
    s.answers.every((a) => {
      if (typeof a !== "object" || a === null) return false;
      const x = a as Record<string, unknown>;
      if (x.kind === "range") return short(x.low) && short(x.high);
      if (x.kind === "exact") return short(x.written);
      return (x.kind === "absolute" || x.kind === "percent") && short(x.written) && short(x.tolerance);
    }) &&
    s.sig_figs === null &&
    s.unit === null &&
    Array.isArray(s.unit_aliases) &&
    s.unit_aliases.length === 0
  );
}

/** A blanks key's shape. The database checks every blank itself (create_blanks_question). */
function validBlanks(b: unknown): b is BlankPayload[] {
  const short = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  return (
    Array.isArray(b) &&
    b.length >= 1 &&
    b.length <= MAX_BLANKS &&
    b.every((x) => {
      if (typeof x !== "object" || x === null) return false;
      const k = x as Record<string, unknown>;
      if (k.kind === "dropdown") {
        return Array.isArray(k.options) && k.options.length >= 2 && k.options.length <= 20 && k.options.every(short) && Number.isInteger(k.correct);
      }
      return k.kind === "typed" && Array.isArray(k.answers) && k.answers.length >= 1 && k.answers.length <= 10 && k.answers.every(short) &&
        (k.never === undefined || (Array.isArray(k.never) && k.never.length <= MAX_BLANK_NEVER && k.never.every(short)));
    })
  );
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Its pictures: each a file in the teacher's own folder, and exactly one for
 * each picture line in its texts. The database checks the files again
 * (set_question_pictures).
 */
function validPictures(q: Record<string, unknown>, teacherId: string): boolean {
  const texts = [q.prompt, ...(Array.isArray(q.choices) ? q.choices : []), q.explanation].map((t) => (typeof t === "string" ? t : ""));
  // The picture students click has no line in the text: its settings name it.
  const clicked = clickedPicture(q.spec);
  const lines = [...questionPictureIds(texts), ...(clicked ? [clicked] : [])];
  const list = q.pictures ?? [];
  if (!Array.isArray(list) || list.length > 20 || list.length !== lines.length || new Set(lines).size !== lines.length) return false;
  const path = new RegExp(`^${teacherId}/${UUID}\\.(webp|jpg)$`);
  const size = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 4000;
  return list.every((p) => {
    if (typeof p !== "object" || p === null) return false;
    const x = p as Record<string, unknown>;
    return (
      typeof x.id === "string" &&
      lines.includes(x.id) &&
      typeof x.path === "string" &&
      path.test(x.path) &&
      size(x.width) &&
      size(x.height) &&
      typeof x.alt === "string" &&
      x.alt.length <= 300
    );
  });
}

/** The settings of one of the newer question types, read as the editor's are; null when they can't be. */
function readSpec(spec: unknown): PlacedSpec | GradedSpec | null {
  const { type, settings } = (spec ?? {}) as { type?: unknown; settings?: unknown };
  if (typeof type !== "string") return null;
  const raw = JSON.stringify(settings ?? null);
  const read = isPlaced(type) ? readPlacedSpec(type, raw) : isGraded(type) ? readGradedSpec(type, raw) : "";
  return typeof read === "string" ? null : read;
}
const clickedPicture = (spec: unknown): string | null =>
  (spec as { type?: unknown } | undefined)?.type === "click" ? ((readSpec(spec) as ClickSpec | null)?.picture ?? null) : null;

function validItem(item: unknown, teacherId: string): item is ImportItem {
  if (typeof item !== "object" || item === null) return false;
  const q = item as Record<string, unknown>;
  if (!validPictures(q, teacherId)) return false;
  if (q.partPoints !== undefined && q.partPoints !== false) return false;
  if (q.spec !== undefined) {
    return (
      isText(q.prompt, LIMITS.prompt) &&
      Array.isArray(q.choices) &&
      q.choices.length === 0 &&
      q.correctIndex === 0 &&
      readSpec(q.spec) !== null &&
      isText(q.explanation, LIMITS.explanation, true)
    );
  }
  if (q.blanks !== undefined) {
    return (
      isText(q.prompt, LIMITS.prompt) &&
      Array.isArray(q.choices) &&
      q.choices.length === 0 &&
      q.correctIndex === 0 &&
      validBlanks(q.blanks) &&
      isText(q.explanation, LIMITS.explanation, true)
    );
  }
  if (q.number !== undefined) {
    return (
      isText(q.prompt, LIMITS.prompt) &&
      Array.isArray(q.choices) &&
      q.choices.length === 0 &&
      q.correctIndex === 0 &&
      validNumber(q.number) &&
      isText(q.explanation, LIMITS.explanation, true)
    );
  }
  return (
    isText(q.prompt, LIMITS.prompt) &&
    Array.isArray(q.choices) &&
    q.choices.length >= LIMITS.minChoices &&
    q.choices.length <= LIMITS.maxChoices &&
    q.choices.every((c) => isText(c, LIMITS.choice)) &&
    Number.isInteger(q.correctIndex) &&
    (q.correctIndex as number) >= 1 &&
    (q.correctIndex as number) <= q.choices.length &&
    isText(q.explanation, LIMITS.explanation, true) &&
    (q.correctSet === undefined || validSet(q.correctSet, q.choices.length)) &&
    (q.feedback === undefined ||
      (Array.isArray(q.feedback) && q.feedback.length === q.choices.length && q.feedback.every((f) => isText(f, MAX_CHOICE_FEEDBACK, true))))
  );
}

/** All that apply: distinct 1-based positions among the choices, at least one. */
function validSet(set: unknown, n: number): set is number[] {
  return (
    Array.isArray(set) &&
    set.length >= 1 &&
    set.every((x) => Number.isInteger(x) && x >= 1 && x <= n) &&
    new Set(set).size === set.length
  );
}

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** Same prompt, same choices in the same order, same correct answer (or, All that apply, the same right set). */
function fingerprint(prompt: string, choices: string[], correctIndex: number, correctSet?: number[] | null) {
  return correctSet
    ? JSON.stringify([norm(prompt), choices.map(norm), "set", [...correctSet].sort((a, b) => a - b)])
    : JSON.stringify([norm(prompt), choices.map(norm), correctIndex]);
}

/** Fill in the blanks: same prompt, same answers (or options and right option) in each blank. */
function blanksFingerprint(prompt: string, blanks: { kind: string; answers: string[]; correct: number | null }[]) {
  return JSON.stringify([
    norm(prompt),
    "blanks",
    blanks.map((b) => (b.kind === "dropdown" ? ["dropdown", b.answers.map(norm), b.correct] : ["typed", b.answers.map(norm)])),
  ]);
}
const payloadFingerprint = (prompt: string, blanks: BlankPayload[]) =>
  blanksFingerprint(
    prompt,
    blanks.map((b) => (b.kind === "dropdown" ? { kind: "dropdown", answers: b.options, correct: b.correct } : { kind: "typed", answers: b.answers, correct: null })),
  );

/** The newer types: same prompt, same settings. */
const specFingerprint = (prompt: string, type: string, settings: unknown) => JSON.stringify([norm(prompt), type, readSpec({ type, settings })]);

/** A number question: same prompt, same accepted answers (by value: "0.50" is "0.5"). */
function numberFingerprint(prompt: string, spec: NumberSpec) {
  const v = (t: string) => {
    const d = decOf(t);
    return d ? decText(d) : t;
  };
  const answer = (a: NumberAnswer) =>
    a.kind === "range" ? ["range", v(a.low), v(a.high)] : a.kind === "exact" ? ["exact", v(a.written)] : [a.kind, v(a.written), v(a.tolerance)];
  return JSON.stringify([norm(prompt), "number", spec.answers.map(answer), spec.sig_figs, spec.unit]);
}

export async function importQuestionBatch(
  target: ImportTarget,
  activate: boolean,
  items: ImportItem[],
): Promise<ImportBatchResult> {
  const user = await requireTeacher();
  if (!Array.isArray(items) || items.length === 0 || items.length > IMPORT_BATCH_SIZE) {
    return { ok: false, error: RELOAD };
  }
  if (!items.every((item) => validItem(item, user.id))) {
    return { ok: false, error: "Some questions in this file couldn't be read. Try exporting it again." };
  }

  const supabase = await createClient();

  let objectiveId: string;
  if (target?.kind === "existing" && isUuid(target.objectiveId)) {
    objectiveId = target.objectiveId;
  } else if (target?.kind === "new") {
    const title = String(target.title ?? "").trim();
    const code = String(target.code ?? "").trim();
    if (!title || title.length > 200 || code.length > 40) {
      return { ok: false, error: "Enter a skill title (up to 200 characters) and an optional code (up to 40)." };
    }
    const unitId = target.unitId ?? null;
    if (!isUuid(String(target.courseId ?? "")) || (unitId !== null && !isUuid(String(unitId)))) {
      return { ok: false, error: RELOAD };
    }
    const { data, error } = await supabase.rpc("create_objective", {
      p_course_id: target.courseId,
      p_unit_id: unitId,
      p_code: code,
      p_title: title,
      p_description: "",
    });
    if (error || typeof data !== "string") {
      return { ok: false, error: "The skill couldn't be created. Please try again." };
    }
    objectiveId = data;
  } else {
    return { ok: false, error: "Choose where to put the questions." };
  }

  // Existing questions in the objective (RLS: the teacher's own only), so
  // importing the same file twice doesn't create copies.
  const known = new Set<string>();
  const existing = await allRows(() =>
    supabase.from("questions").select("id, prompt, answer_type").eq("objective_id", objectiveId).order("id"),
  );
  const ids = (existing.data ?? []).map((q) => q.id);
  const numberIds = (existing.data ?? []).filter((q) => q.answer_type === "number").map((q) => q.id);
  const multiIds = (existing.data ?? []).filter((q) => q.answer_type === "choices").map((q) => q.id);
  const blankIds = (existing.data ?? []).filter((q) => q.answer_type === "blanks").map((q) => q.id);
  const blankRows = blankIds.length
    ? await rowsFor(blankIds, (some) =>
        supabase.from("question_blank_keys").select("question_id, position, kind, answers, correct_option").in("question_id", some).order("question_id").order("position"),
      )
    : { data: [] as { question_id: string; position: number; kind: string; answers: string[]; correct_option: number | null }[], error: null };
  const specIds = (existing.data ?? []).filter((q) => isPlaced(q.answer_type) || isGraded(q.answer_type)).map((q) => q.id);
  const specRows = specIds.length
    ? await rowsFor(specIds, (some) => supabase.from("question_specs").select("question_id, spec").in("question_id", some).order("question_id"))
    : { data: [] as { question_id: string; spec: unknown }[], error: null };
  const setRows = multiIds.length
    ? await rowsFor(multiIds, (some) => supabase.from("question_choice_keys").select("question_id, choice_id").in("question_id", some).order("question_id"))
    : { data: [] as { question_id: string; choice_id: string }[], error: null };
  const [choiceRows, keyRows, numberSpecs] = ids.length
    ? await Promise.all([
        rowsFor(ids, (some) =>
          supabase.from("question_choices").select("id, question_id, body, position").in("question_id", some).order("id"),
        ),
        rowsFor(ids, (some) =>
          supabase.from("question_answer_keys").select("question_id, correct_choice_id").in("question_id", some).order("question_id"),
        ),
        loadNumberSpecs(supabase, numberIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, new Map<string, NumberSpec>()];
  if (existing.error || choiceRows.error || keyRows.error || !numberSpecs || setRows.error || blankRows.error || specRows.error) {
    return { ok: false, error: "The skill's existing questions couldn't be checked. Please try again." };
  }
  const correctFor = new Map((keyRows.data ?? []).map((k) => [k.question_id, k.correct_choice_id]));
  const specFor = new Map((specRows.data ?? []).map((r) => [r.question_id, r.spec]));
  for (const q of existing.data ?? []) {
    if (specFor.has(q.id)) {
      known.add(specFingerprint(q.prompt, q.answer_type, specFor.get(q.id)));
      continue;
    }
    if (q.answer_type === "blanks") {
      const keys = (blankRows.data ?? []).filter((k) => k.question_id === q.id).sort((a, b) => a.position - b.position);
      known.add(blanksFingerprint(q.prompt, keys.map((k) => ({ kind: k.kind, answers: k.answers, correct: k.correct_option }))));
      continue;
    }
    const spec = numberSpecs.get(q.id);
    if (spec) {
      known.add(numberFingerprint(q.prompt, spec));
      continue;
    }
    const choices = (choiceRows.data ?? [])
      .filter((c) => c.question_id === q.id)
      .sort((a, b) => a.position - b.position);
    const correct = choices.findIndex((c) => c.id === correctFor.get(q.id));
    const set =
      q.answer_type === "choices"
        ? choices.flatMap((c, i) => ((setRows.data ?? []).some((k) => k.question_id === q.id && k.choice_id === c.id) ? [i + 1] : []))
        : null;
    known.add(fingerprint(q.prompt, choices.map((c) => c.body), correct + 1, set));
  }

  let imported = 0;
  const duplicates: string[] = [];
  const failed: { prompt: string; reason: string }[] = [];

  for (const item of items) {
    const prompt = item.prompt.trim();
    const choices = item.choices.map((c) => c.trim());
    const settings = item.spec ? readSpec(item.spec) : null;
    const key = item.spec
      ? specFingerprint(prompt, item.spec.type, settings)
      : item.blanks
      ? payloadFingerprint(prompt, item.blanks)
      : item.number
        ? numberFingerprint(prompt, item.number)
        : fingerprint(prompt, choices, item.correctIndex, item.correctSet);
    if (known.has(key)) {
      duplicates.push(plainText(prompt).slice(0, 140));
      continue;
    }

    const { data: id, error } = item.spec
      ? await supabase.rpc("create_spec_question", {
          p_objective_id: objectiveId,
          p_type: item.spec.type,
          p_prompt: prompt,
          p_spec: settings,
          p_explanation: item.explanation.trim(),
        })
      : item.blanks
      ? await supabase.rpc("create_blanks_question", {
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_blanks: item.blanks,
          p_explanation: item.explanation.trim(),
        })
      : item.number
      ? await supabase.rpc("create_number_question", {
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_number: item.number,
          p_explanation: item.explanation.trim(),
        })
      : item.correctSet
        ? await supabase.rpc("create_choices_question", {
            p_objective_id: objectiveId,
            p_prompt: prompt,
            p_choices: choices,
            p_correct: item.correctSet,
            p_explanation: item.explanation.trim(),
            p_shuffle_choices: true,
          })
        : await supabase.rpc("create_question", {
          p_objective_id: objectiveId,
          p_prompt: prompt,
          p_choices: choices,
          p_correct_index: item.correctIndex,
          p_explanation: item.explanation.trim(),
          p_shuffle_choices: true,
        });
    if (error || typeof id !== "string") {
      failed.push({
        prompt: plainText(prompt).slice(0, 140),
        reason: error?.message.includes("objective is archived")
          ? "The skill is archived"
          : error?.code === "42501"
            ? "Not permitted"
            : item.spec && error?.code === "22023"
              ? "Its answers couldn't be read"
            : (item.number || item.correctSet || item.blanks) && error?.code === "22023"
              ? item.blanks
                ? "Its blanks couldn't be read"
                : item.correctSet
                ? "Its right answers couldn't be read"
                : "Its right answer couldn't be read"
              : "The database rejected it",
      });
      if (error?.code === "42501" || error?.message.includes("objective is archived")) break;
      continue;
    }

    // As in Canvas: points only when every part is right. Partial points start on, so a miss here is a setting to change, not a lost question.
    if (item.partPoints === false) await supabase.rpc("set_question_part_points", { p_question_id: id, p_on: false });

    if (item.feedback) await supabase.rpc("set_question_feedback", feedbackArgs(id, { on: true, said: item.feedback }));

    // Its pictures, while it's still a draft. If they can't be attached, the
    // question isn't kept: it would show picture lines with nothing in them.
    if (item.pictures?.length) {
      const { error: pictureError } = await supabase.rpc("set_question_pictures", {
        p_question_id: id,
        p_pictures: item.pictures.map(({ id, path, width, height, alt }) => ({ id, path, width, height, alt })),
      });
      if (pictureError) {
        const { error: undoError } = await supabase.rpc("delete_question", { p_question_id: id });
        failed.push({
          prompt: plainText(prompt).slice(0, 140),
          reason: undoError
            ? "Imported as a draft without its pictures; open it and add them"
            : pictureError.message.includes("objective is archived")
              ? "The skill is archived"
              : "Its picture couldn't be used",
        });
        if (undoError) {
          known.add(key);
          imported += 1;
        }
        continue;
      }
    }
    known.add(key);
    imported += 1;

    if (activate) {
      const { error: activateError } = await supabase.rpc("activate_question", { p_question_id: id });
      if (activateError) {
        failed.push({ prompt: plainText(prompt).slice(0, 140), reason: "Imported as a draft; it couldn't be activated" });
      }
    }
  }

  revalidatePath("/classes", "layout");
  return { ok: true, objectiveId, imported, duplicates, failed };
}
