"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { getLibraryItem } from "@/lib/library/items";
import { createClient } from "@/lib/supabase/server";

// Adding from the library to classes (docs/library-design.md §4). It arrives
// as a lab or lesson added in the class would: at the end of the unit, hidden
// until it's assigned. Every rule (a class of the teacher's own, open, a unit
// that's in it) is the database's; these check the input's shape and turn
// errors into sentences.

export type Place = { courseId: string; /** Null: No unit. */ unitId: string | null; /** Makes this unit first, and puts it there. */ newUnit?: string };
/** What was added, for the message and Undo. */
export type Added = { courseId: string; /** The lab or lesson. */ activityId: string | null; /** The practice: its place in the class, and itself. */ practice: { activityId: string; reviewId: string } | null; /** The unit made for it. */ madeUnitId: string | null };
export type AddResult = { added: Added[]; /** Classes it couldn't go in, and why. */ problems: { courseId: string; error: string }[]; error?: string };

const MOST = 40;

function refresh(courseIds: string[]) {
  for (const id of new Set(courseIds)) revalidatePath(`/classes/${id}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/library", "layout");
}

/** `withPractice`: a lesson's practice goes in after it. */
export async function addFromLibrary(itemId: string, places: Place[], withPractice = false): Promise<AddResult> {
  await requireTeacher();
  const item = getLibraryItem(itemId);
  const ok = (p: Place) => p && isUuid(p.courseId) && (p.unitId === null || isUuid(p.unitId)) && (p.newUnit === undefined || typeof p.newUnit === "string");
  if (!item || !Array.isArray(places) || places.length === 0 || places.length > MOST || !places.every(ok)) return { added: [], problems: [], error: RELOAD };
  if (!item.ready) return { added: [], problems: [], error: `${item.name} is only a preview so far, so it can’t be added yet.` };
  const supabase = await createClient();
  const addPractice = async (id: string, courseId: string, unitId: string | null): Promise<{ practice: Added["practice"]; error: string | null }> => {
    const { data, error } = await supabase.rpc("add_library_practice", { p_course_id: courseId, p_unit_id: unitId, p_practice_id: id });
    if (error || typeof data !== "string") return { practice: null, error: error ? explain(error) : null };
    const row = await supabase.from("activities").select("review_id").eq("id", data).maybeSingle();
    return { practice: { activityId: data, reviewId: (row.data?.review_id as string | undefined) ?? "" }, error: null };
  };
  // Practice looks for itself, in add_library_practice.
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
    let practice: Added["practice"] = null;
    let failed: string | null = null;
    if (item.kind === "practice") {
      const r = await addPractice(itemId, p.courseId, unitId);
      practice = r.practice;
      failed = r.error;
    } else {
      const { data, error } = await supabase.rpc("add_library_activity", { p_course_id: p.courseId, p_unit_id: unitId, p_lab_id: itemId });
      if (typeof data === "string") activityId = data;
      failed = error ? explain(error) : null;
    }
    if (!activityId && !practice) {
      // The new unit would be left with nothing in it.
      if (madeUnitId) await supabase.rpc("delete_unit_into", { p_unit_id: madeUnitId, p_into_unit_id: null });
      // No error and no id: another page added it in the same moment.
      problem(failed ?? "It’s in this class already.");
      continue;
    }
    if (activityId && withPractice && item.goesWith) {
      const r = await addPractice(item.goesWith, p.courseId, unitId);
      practice = r.practice;
      if (r.error) problem(`The lesson was added, but not its practice: ${r.error}`);
    }
    result.added.push({ courseId: p.courseId, activityId, practice, madeUnitId });
  }
  refresh(places.map((p) => p.courseId));
  return result;
}

type DbError = { code?: string; message: string } | null;

/** One can go and the other stay: says which. What an earlier try took out counts as gone. */
function undoProblem(a: Added, practice: DbError, lesson: DbError): string {
  if (practice && a.activityId && !lesson)
    return practice.code === "55000"
      ? "The lesson was taken out. The practice stays, because it’s been changed, assigned or used since you added it."
      : `The lesson was taken out, but not its practice: ${explain(practice)}`;
  if (lesson && a.practice && !practice) return `The practice was taken out, but not the lesson: ${explain(lesson)}`;
  return explain((practice ?? lesson)!);
}

/** Undo: takes out what was just added, and a unit made for it. Not once a student has started it: the database refuses. Safe to ask twice: what's gone is done. */
export async function undoFromLibrary(added: Added[]): Promise<{ error?: string }> {
  await requireTeacher();
  if (!Array.isArray(added) || added.length === 0 || added.length > MOST || !added.every((a) => a && isUuid(a.courseId) && (a.activityId === null || isUuid(a.activityId)) && (a.practice === null || isUuid(a.practice?.activityId)) && (a.madeUnitId === null || isUuid(a.madeUnitId)))) return { error: RELOAD };
  const supabase = await createClient();
  const [there, units] = await Promise.all([
    supabase.from("activities").select("id").in("id", added.flatMap((a) => [a.activityId ?? [], a.practice?.activityId ?? []].flat())),
    supabase.from("units").select("id").in("id", added.flatMap((a) => a.madeUnitId ?? [])),
  ]);
  const failed = there.error ?? units.error;
  if (failed) return { error: explain(failed) };
  const left = new Set([...there.data!, ...units.data!].map((r) => r.id as string));
  let problem: { courseId: string; error: string } | null = null;
  for (const a of added) {
    const practice = a.practice && left.has(a.practice.activityId) ? await supabase.rpc("undo_library_practice", { p_activity_id: a.practice.activityId }) : { error: null };
    const lab = a.activityId && left.has(a.activityId) ? await supabase.rpc("remove_lab_activity", { p_activity_id: a.activityId }) : { error: null };
    if (practice.error || lab.error) {
      problem ??= { courseId: a.courseId, error: undoProblem(a, practice.error, lab.error) };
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
