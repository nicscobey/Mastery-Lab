"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { classUnitsPath, resourcePath } from "@/lib/paths";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { createClient } from "@/lib/supabase/server";

// Resources in units (docs/resources-design.md §4, R3): a new one, its title
// and text (saved as the teacher types), Show to students, the items it shows
// beside, Duplicate and Remove. Every write is an RPC that checks the
// resource is the teacher's (migration 20270125120000).

export type ResourceResult = { error?: string; retry?: boolean; ok?: boolean; savedAt?: string };

const OUT_OF_DATE = "Something on this page is out of date. Reload the page and try again.";
const RESOURCE_MAX_LENGTH = 500_000;

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/resources", "layout");
  revalidatePath("/");
}

/** "+ New → Resource": a draft, then its page. */
export async function newResource(courseId: string, unitId: string | null, title: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || typeof title !== "string") return { error: OUT_OF_DATE };
  const t = title.trim();
  if (!t) return { error: "Give the resource a title." };
  if (t.length > 200) return { error: "Keep the title to 200 letters or fewer." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_resource", { p_course_id: courseId, p_unit_id: unitId, p_position: null, p_title: t });
  if (error || typeof data !== "string") return { error: error ? plain(error).error : "Couldn't add it. Try again." };
  refresh(courseId);
  redirect(`${resourcePath(courseId, data)}?new=1`);
}

/** Saves the title and/or the text (sanitized here for the Full level; its words kept for search). */
export async function saveResource(courseId: string, resourceId: string, change: { title?: string; html?: string }): Promise<ResourceResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId) || !change || typeof change !== "object") return { error: OUT_OF_DATE, retry: false };
  let title: string | null = null;
  if (change.title !== undefined) {
    if (typeof change.title !== "string") return { error: OUT_OF_DATE, retry: false };
    title = change.title.trim();
    if (!title) return { error: "Give the resource a title.", retry: false };
    if (title.length > 200) return { error: "Keep the title to 200 letters or fewer.", retry: false };
  }
  let html: string | null = null;
  let text: string | null = null;
  if (change.html !== undefined) {
    if (typeof change.html !== "string") return { error: OUT_OF_DATE, retry: false };
    html = sanitizeRich(change.html, "full");
    if (html.length > RESOURCE_MAX_LENGTH) return { error: "This resource is too long to save. Split it into two resources.", retry: false };
    text = richToPlain(html, "full").slice(0, 200_000);
  }
  if (title === null && html === null) return { ok: true };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_resource", { p_resource_id: resourceId, p_title: title, p_body_html: html, p_body_text: text });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, savedAt: String(data) };
}

/** "Show to students" / "Back to draft". */
export async function setResourceVisible(courseId: string, resourceId: string, visible: boolean): Promise<ResourceResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId) || typeof visible !== "boolean") return { error: OUT_OF_DATE, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_resource_visible", { p_resource_id: resourceId, p_visible: visible });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** "Pin to the top of the class page" (R4). */
export async function setResourcePinned(courseId: string, resourceId: string, pinned: boolean): Promise<ResourceResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId) || typeof pinned !== "boolean") return { error: OUT_OF_DATE, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_resource_pinned", { p_resource_id: resourceId, p_pinned: pinned });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** "Show it with": the items (activity ids) it shows beside, in order. */
export async function setResourceLinks(courseId: string, resourceId: string, activityIds: string[]): Promise<ResourceResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId) || !Array.isArray(activityIds) || activityIds.length > 200 || !activityIds.every(isUuid)) {
    return { error: OUT_OF_DATE, retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_resource_links", { p_resource_id: resourceId, p_activity_ids: activityIds });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** "Duplicate": opens the copy (a draft). */
export async function duplicateResource(courseId: string, resourceId: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId)) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_resource", { p_resource_id: resourceId });
  if (error || typeof data !== "string") return { error: error ? plain(error).error : "Couldn't duplicate it. Try again." };
  refresh(courseId);
  redirect(resourcePath(courseId, data));
}

/** "Remove": takes it off every item it showed beside, then back to Units. */
export async function removeResource(courseId: string, resourceId: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(resourceId)) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_resource", { p_resource_id: resourceId });
  if (error) return { error: plain(error).error };
  refresh(courseId);
  redirect(classUnitsPath(courseId));
}
