"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { listNow, pickFirstList } from "@/lib/labs/dissection/class-list";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { getLibraryItem } from "@/lib/library/items";
import { createClient } from "@/lib/supabase/server";

// Adding from the library to classes (docs/library-design.md §4). It arrives
// as a lab or lesson added in the class would: at the end of the unit, hidden
// until it's assigned. Every rule (a class of the teacher's own, open, a unit
// that's in it) is the database's; these check the input's shape and turn
// errors into sentences.

export type Place = { courseId: string; /** Null: No unit. */ unitId: string | null; /** Makes this unit first, and puts it there. */ newUnit?: string; /** A library test's questions go in this draft of the teacher's own. */ into?: string; /** A bone lab in a class with no bone list yet: this becomes the class's (lib/labs/dissection/bones.ts). */ boneList?: unknown };
type Extra = { activityId: string; id: string };
/** What a lesson can bring with it. */
export type Bring = "notes" | "practice" | "check";
/** What was added, for the message and Undo. */
export type Added = { courseId: string; /** The lab or lesson. */ activityId: string | null; /** The notes, the practice, the check and the test: each one's place in the class, and itself. */ notes: Extra | null; practice: Extra | null; check: Extra | null; test: Extra | null; /** The library's test, to undo it by. */ testId: string | null; /** The unit made for it. */ madeUnitId: string | null; /** A bone lab: the class's bone list it uses, in words (null: it couldn't be read). */ boneList?: string | null };
export type AddResult = { added: Added[]; /** Classes it couldn't go in, and why. */ problems: { courseId: string; error: string }[]; error?: string };

const MOST = 40;

function refresh(courseIds: string[]) {
  for (const id of new Set(courseIds)) revalidatePath(`/classes/${id}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/library", "layout");
}

/** `bring`: what goes in after a lesson, of what goes with it. */
export async function addFromLibrary(itemId: string, places: Place[], bring: Bring[] = []): Promise<AddResult> {
  await requireTeacher();
  const item = getLibraryItem(itemId);
  const ok = (p: Place) => p && isUuid(p.courseId) && (p.unitId === null || isUuid(p.unitId)) && (p.newUnit === undefined || typeof p.newUnit === "string") && (p.into === undefined || (isUuid(p.into) && p.newUnit === undefined && item?.kind === "test"));
  if (!item || !Array.isArray(places) || places.length === 0 || places.length > MOST || !places.every(ok) || !Array.isArray(bring)) return { added: [], problems: [], error: RELOAD };
  if (!item.ready) return { added: [], problems: [], error: `${item.name} is only a preview so far, so it can’t be added yet.` };
  const supabase = await createClient();
  const addExtra = async (kind: Bring | "test", id: string, courseId: string, unitId: string | null, into?: string): Promise<{ extra: Extra | null; error: string | null }> => {
    const place = { p_course_id: courseId, p_unit_id: unitId };
    const { data, error } =
      kind === "notes"
        ? await supabase.rpc("add_library_notes", { ...place, p_notes_id: id })
        : kind === "practice"
        ? await supabase.rpc("add_library_practice", { ...place, p_practice_id: id })
        : kind === "check"
          ? await supabase.rpc("add_library_check", { ...place, p_check_id: id })
          : await supabase.rpc("add_library_test", { ...place, p_test_id: id, p_into: into ?? null });
    if (error || typeof data !== "string") return { extra: null, error: error ? explain(error) : null };
    const row = await supabase.from("activities").select("note_id, review_id, assessment_id").eq("id", data).maybeSingle();
    return { extra: { activityId: data, id: ((row.data?.note_id ?? row.data?.review_id ?? row.data?.assessment_id) as string | undefined) ?? "" }, error: null };
  };
  // Notes, practice, checks and tests look for themselves, in the database.
  const there = await supabase.from("activities").select("course_id").eq("kind", "lab").eq("lab_id", itemId).is("archived_at", null).in("course_id", places.map((p) => p.courseId));
  if (there.error) return { added: [], problems: [], error: explain(there.error) };
  const has = new Set(there.data.map((r) => r.course_id as string));

  const result: AddResult = { added: [], problems: [] };
  for (const p of places) {
    const problem = (error: string) => result.problems.push({ courseId: p.courseId, error });
    // Pressed twice, or added just before from another page.
    if (has.has(p.courseId)) {
      problem("It’s in this class already.");
      continue;
    }
    has.add(p.courseId);
    // Saved before the lab is there, so nobody starts it with another list.
    if (p.boneList !== undefined && usesBoneList(itemId)) {
      const picked = await pickFirstList(p.courseId, p.boneList);
      if (picked.error) {
        problem(picked.error);
        continue;
      }
    }
    let unitId = p.unitId;
    let madeUnitId: string | null = null;
    if (p.newUnit !== undefined) {
      const title = p.newUnit.trim();
      if (!title || title.length > 120) {
        problem(title ? "Keep the unit name to 120 characters or fewer." : "Enter a name for the new unit.");
        continue;
      }
      const made = await supabase.rpc("create_unit", { p_course_id: p.courseId, p_title: title });
      if (made.error || typeof made.data !== "string") {
        problem(made.error ? explain(made.error) : TRY_AGAIN);
        continue;
      }
      unitId = madeUnitId = made.data;
    }
    let activityId: string | null = null;
    const extras: Pick<Added, Bring | "test"> = { notes: null, practice: null, check: null, test: null };
    let failed: string | null = null;
    if (item.kind === "notes" || item.kind === "practice" || item.kind === "check" || item.kind === "test") {
      const r = await addExtra(item.kind, itemId, p.courseId, unitId, p.into);
      extras[item.kind] = r.extra;
      failed = r.error;
    } else {
      const { data, error } = await supabase.rpc("add_library_activity", { p_course_id: p.courseId, p_unit_id: unitId, p_lab_id: itemId });
      if (typeof data === "string") activityId = data;
      failed = error ? explain(error) : null;
    }
    if (!activityId && !extras.notes && !extras.practice && !extras.check && !extras.test) {
      // The new unit would be left with nothing in it.
      if (madeUnitId) await supabase.rpc("delete_unit_into", { p_unit_id: madeUnitId, p_into_unit_id: null });
      // No error and no id: another page added it in the same moment.
      problem(failed ?? "It’s in this class already.");
      continue;
    }
    for (const [kind, id] of activityId ? ([["notes", item.notes], ["practice", item.goesWith], ["check", item.check]] as const) : []) {
      if (!id || !bring.includes(kind)) continue;
      const r = await addExtra(kind, id, p.courseId, unitId);
      extras[kind] = r.extra;
      if (r.error) problem(`The lesson was added, but not its ${kind}: ${r.error}`);
    }
    result.added.push({ courseId: p.courseId, activityId, ...extras, testId: extras.test ? itemId : null, madeUnitId, ...(usesBoneList(itemId) && { boneList: await listNow(p.courseId) }) });
  }
  refresh(places.map((p) => p.courseId));
  return result;
}

type DbError = { code?: string; message: string } | null;

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);

/** Some can go and the others stay: says which. What an earlier try took out counts as gone. */
function undoProblem(parts: { word: string; error: DbError }[]): string {
  const gone = parts.filter((p) => !p.error).map((p) => p.word);
  const stay = parts.filter((p) => p.error);
  const staying = stay.map((p) => p.word);
  const words = list(staying);
  const many = (some: string[]) => some.length > 1 || some[0] === "notes";
  if (gone.length === 0) return explain(stay[0].error!);
  const out = `The ${list(gone)} ${many(gone) ? "were" : "was"} taken out`;
  if (stay.every((p) => p.word !== "lesson" && p.error!.code === "55000"))
    return `${out}. The ${words} ${many(staying) ? "stay, because they’ve" : "stays, because it’s"} been changed, assigned or used since you added ${many(staying) ? "them" : "it"}.`;
  return `${out}, but not the ${words}: ${explain(stay[0].error!)}`;
}

/** Undo: takes out what was just added, and a unit made for it. Not once a student has started it: the database refuses. Safe to ask twice: what's gone is done. */
export async function undoFromLibrary(added: Added[]): Promise<{ error?: string }> {
  await requireTeacher();
  if (!Array.isArray(added) || added.length === 0 || added.length > MOST || !added.every((a) => a && isUuid(a.courseId) && (a.activityId === null || isUuid(a.activityId)) && [a.notes, a.practice, a.check, a.test].every((x) => x === null || isUuid(x?.activityId)) && (a.test === null || typeof a.testId === "string") && (a.madeUnitId === null || isUuid(a.madeUnitId)))) return { error: RELOAD };
  const supabase = await createClient();
  const [there, units] = await Promise.all([
    supabase.from("activities").select("id").in("id", added.flatMap((a) => [a.activityId ?? [], a.notes?.activityId ?? [], a.practice?.activityId ?? [], a.check?.activityId ?? [], a.test?.activityId ?? []].flat())),
    supabase.from("units").select("id").in("id", added.flatMap((a) => a.madeUnitId ?? [])),
  ]);
  const failed = there.error ?? units.error;
  if (failed) return { error: explain(failed) };
  const left = new Set([...there.data!, ...units.data!].map((r) => r.id as string));
  let problem: { courseId: string; error: string } | null = null;
  for (const a of added) {
    const parts: { word: string; error: DbError }[] = [];
    const take = async (word: string, id: string | undefined | null, undo: "undo_library_notes" | "undo_library_practice" | "undo_library_check" | "remove_lab_activity") => {
      if (id) parts.push({ word, error: left.has(id) ? (await supabase.rpc(undo, { p_activity_id: id })).error : null });
    };
    if (a.test) parts.push({ word: "test", error: left.has(a.test.activityId) ? (await supabase.rpc("undo_library_test", { p_activity_id: a.test.activityId, p_test_id: a.testId })).error : null });
    await take("check", a.check?.activityId, "undo_library_check");
    await take("practice", a.practice?.activityId, "undo_library_practice");
    await take("notes", a.notes?.activityId, "undo_library_notes");
    await take("lesson", a.activityId, "remove_lab_activity");
    if (parts.some((p) => p.error)) {
      problem ??= { courseId: a.courseId, error: undoProblem(parts.reverse()) };
      continue;
    }
    if (!a.madeUnitId || !left.has(a.madeUnitId)) continue;
    // Anything put in the unit since then moves to No unit.
    const unit = await supabase.rpc("delete_unit_into", { p_unit_id: a.madeUnitId, p_into_unit_id: null });
    if (unit.error) problem ??= { courseId: a.courseId, error: explain(unit.error) };
  }
  refresh(added.map((a) => a.courseId));
  if (!problem) return {};
  // Added to several classes at once: which one it's about.
  const { data: course } = added.length > 1 ? await supabase.from("courses").select("name").eq("id", problem.courseId).maybeSingle() : { data: null };
  return { error: course ? `${course.name}: ${problem.error}` : problem.error };
}
