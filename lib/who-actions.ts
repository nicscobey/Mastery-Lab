"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { WorkKind } from "@/lib/unassign-actions";
import { cleanOtherDates, cleanWho, type OtherDates, type Started, type Who } from "@/lib/who";

// Changing who gets work that's already assigned, and different dates for some
// of them (docs/some-students-design.md §3). When a student who would lose it
// has started, nothing is saved: the answer lists them, and the teacher
// confirms (`take`).

const KINDS: readonly WorkKind[] = ["practice", "test", "lab", "video", "handin"];
export type WhoResult = { error?: string; saved?: boolean; started?: Started[] };

const known = (courseId: string, kind: WorkKind, assignmentId: string) => isUuid(courseId) && KINDS.includes(kind) && isUuid(assignmentId);

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  revalidatePath("/labs", "layout");
}

function answer(courseId: string, data: unknown): WhoResult {
  const r = data as { saved: boolean; started?: Started[] } | null;
  if (!r) return { error: RELOAD };
  if (r.saved) refresh(courseId);
  return r.saved ? { saved: true } : { saved: false, started: r.started ?? [] };
}

/** Everyone, everyone except some, or only some. */
export async function setWho(courseId: string, kind: WorkKind, assignmentId: string, who: Who, take = false): Promise<WhoResult> {
  await requireTeacher();
  const clean = cleanWho(who, isUuid);
  if (!known(courseId, kind, assignmentId) || !clean) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_who_gets_it", {
    p_kind: kind,
    p_assignment_id: assignmentId,
    p_mode: clean.mode,
    p_students: clean.ids,
    p_group_id: clean.groupId,
    p_take: take === true,
  });
  return error ? { error: explain(error) } : answer(courseId, data);
}

/** Gives it to these students, or takes it away from them; everyone else stays as they are. */
export async function giveWork(courseId: string, kind: WorkKind, assignmentId: string, studentIds: string[], give: boolean, take = false): Promise<WhoResult> {
  await requireTeacher();
  if (!known(courseId, kind, assignmentId) || !Array.isArray(studentIds) || studentIds.length === 0 || studentIds.length > 200 || !studentIds.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("change_who_gets_it", { p_kind: kind, p_assignment_id: assignmentId, p_students: studentIds, p_give: give === true, p_take: take === true });
  return error ? { error: explain(error) } : answer(courseId, data);
}

/** Dates of their own for some students; `drop`: students who go back to the period's. */
export async function saveOtherDates(courseId: string, kind: WorkKind, assignmentId: string, dates: OtherDates, drop: string[] = []): Promise<{ error?: string; kept?: number }> {
  await requireTeacher();
  const clean = cleanOtherDates(dates, isUuid);
  if (!known(courseId, kind, assignmentId) || !clean || !Array.isArray(drop) || !drop.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_dates_for_students", {
    p_kind: kind,
    p_assignment_id: assignmentId,
    p_students: clean.ids,
    p_opens_at: clean.opensAt,
    p_due_at: clean.dueAt,
    p_locks_at: clean.locksAt,
  });
  if (error) return { error: explain(error) };
  if (drop.length > 0) return dropOtherDates(courseId, kind, assignmentId, drop);
  refresh(courseId);
  return {};
}

/** Back to the period's dates. `kept`: how many keep a later due time, because practice due times only move later. */
export async function dropOtherDates(courseId: string, kind: WorkKind, assignmentId: string, studentIds: string[]): Promise<{ error?: string; kept?: number }> {
  await requireTeacher();
  if (!known(courseId, kind, assignmentId) || !Array.isArray(studentIds) || studentIds.length === 0 || !studentIds.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_dates_for_students", { p_kind: kind, p_assignment_id: assignmentId, p_students: studentIds });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return { kept: Number(data ?? 0) };
}
