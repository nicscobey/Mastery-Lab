"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD } from "@/lib/db-errors";
import { IMPORT_BATCH_SIZE, LIMITS } from "@/lib/import-limits";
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
};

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

function validItem(item: unknown): item is ImportItem {
  if (typeof item !== "object" || item === null) return false;
  const q = item as Record<string, unknown>;
  return (
    isText(q.prompt, LIMITS.prompt) &&
    Array.isArray(q.choices) &&
    q.choices.length >= LIMITS.minChoices &&
    q.choices.length <= LIMITS.maxChoices &&
    q.choices.every((c) => isText(c, LIMITS.choice)) &&
    Number.isInteger(q.correctIndex) &&
    (q.correctIndex as number) >= 1 &&
    (q.correctIndex as number) <= q.choices.length &&
    isText(q.explanation, LIMITS.explanation, true)
  );
}

/** Same prompt, same choices in the same order, same correct answer. */
function fingerprint(prompt: string, choices: string[], correctIndex: number) {
  const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
  return JSON.stringify([norm(prompt), choices.map(norm), correctIndex]);
}

export async function importQuestionBatch(
  target: ImportTarget,
  activate: boolean,
  items: ImportItem[],
): Promise<ImportBatchResult> {
  await requireTeacher();
  if (!Array.isArray(items) || items.length === 0 || items.length > IMPORT_BATCH_SIZE) {
    return { ok: false, error: RELOAD };
  }
  if (!items.every(validItem)) {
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
    supabase.from("questions").select("id, prompt").eq("objective_id", objectiveId).order("id"),
  );
  const ids = (existing.data ?? []).map((q) => q.id);
  const [choiceRows, keyRows] = ids.length
    ? await Promise.all([
        rowsFor(ids, (some) =>
          supabase.from("question_choices").select("id, question_id, body, position").in("question_id", some).order("id"),
        ),
        rowsFor(ids, (some) =>
          supabase.from("question_answer_keys").select("question_id, correct_choice_id").in("question_id", some).order("question_id"),
        ),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (existing.error || choiceRows.error || keyRows.error) {
    return { ok: false, error: "The skill's existing questions couldn't be checked. Please try again." };
  }
  const correctFor = new Map((keyRows.data ?? []).map((k) => [k.question_id, k.correct_choice_id]));
  for (const q of existing.data ?? []) {
    const choices = (choiceRows.data ?? [])
      .filter((c) => c.question_id === q.id)
      .sort((a, b) => a.position - b.position);
    const correct = choices.findIndex((c) => c.id === correctFor.get(q.id));
    known.add(fingerprint(q.prompt, choices.map((c) => c.body), correct + 1));
  }

  let imported = 0;
  const duplicates: string[] = [];
  const failed: { prompt: string; reason: string }[] = [];

  for (const item of items) {
    const prompt = item.prompt.trim();
    const choices = item.choices.map((c) => c.trim());
    const key = fingerprint(prompt, choices, item.correctIndex);
    if (known.has(key)) {
      duplicates.push(prompt.slice(0, 140));
      continue;
    }

    const { data: id, error } = await supabase.rpc("create_question", {
      p_objective_id: objectiveId,
      p_prompt: prompt,
      p_choices: choices,
      p_correct_index: item.correctIndex,
      p_explanation: item.explanation.trim(),
      p_shuffle_choices: true,
    });
    if (error || typeof id !== "string") {
      failed.push({
        prompt: prompt.slice(0, 140),
        reason: error?.message.includes("objective is archived")
          ? "The skill is archived"
          : error?.code === "42501"
            ? "Not permitted"
            : "The database rejected it",
      });
      if (error?.code === "42501" || error?.message.includes("objective is archived")) break;
      continue;
    }
    known.add(key);
    imported += 1;

    if (activate) {
      const { error: activateError } = await supabase.rpc("activate_question", { p_question_id: id });
      if (activateError) {
        failed.push({ prompt: prompt.slice(0, 140), reason: "Imported as a draft; it couldn't be activated" });
      }
    }
  }

  revalidatePath("/classes", "layout");
  return { ok: true, objectiveId, imported, duplicates, failed };
}
