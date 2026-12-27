"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { TITLE_MOST, type ShowsFor } from "@/lib/class-news";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import type { DismissResult } from "@/lib/home-actions";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { getStudentEmails } from "@/lib/student-emails";
import { madeSince, madeWith } from "@/lib/sent-before";
import { createClient } from "@/lib/supabase/server";

// Class news (docs/home-news-design.md §4). Every write is an RPC that checks
// the post is the teacher's, its periods are theirs, or, for a student, that
// the post was sent to them.

const BODY_MOST = 500_000;

/** Every page a post shows on: Home, class pages, the lists and the News count. */
const refresh = () => revalidatePath("/", "layout");

export type PostInput = {
  id: string | null;
  title: string;
  html: string;
  classIds: string[];
  /** "keep": a post that has already appeared keeps its time. */
  when: "draft" | "now" | "later" | "keep";
  appearsAt: string | null;
  showsFor: ShowsFor;
  /** A new post sent before whose answers got lost, `ago` ms back: if one is there, it's changed instead of posted twice. */
  sentBefore?: { title: string; html: string; classIds: string[]; ago: number }[];
};

/** The message as it's stored. Nothing but empty lines is no message. */
function cleanMessage(html: string): string {
  const clean = sanitizeRich(html, "full");
  const empty = richToPlain(clean, "full").trim() === "" && !/<(img|iframe|figure|div data-|span data-)/.test(clean) && !/data-file/.test(clean);
  return empty ? "" : clean;
}

/** The post an earlier try made, with only its answer lost: the same words, to the same periods. */
async function postedBefore(supabase: Awaited<ReturnType<typeof createClient>>, teacherId: string, sent: NonNullable<PostInput["sentBefore"]>[number]): Promise<string | null> {
  const since = madeSince(sent?.ago);
  if (!since || typeof sent.title !== "string" || typeof sent.html !== "string" || !Array.isArray(sent.classIds)) return null;
  const ids = await madeWith(supabase, "class_posts", { teacher_id: teacherId, title: sent.title.trim(), body_html: cleanMessage(sent.html) }, since);
  if (!ids.length) return null;
  const { data } = await supabase.from("class_post_periods").select("post_id, class_id").in("post_id", ids);
  const to = (id: string) => (data ?? []).filter((r) => r.post_id === id).map((r) => r.class_id as string);
  const periods = [...new Set(sent.classIds)].sort().join();
  return ids.find((id) => to(id).sort().join() === periods) ?? null;
}

export async function saveClassPost(input: PostInput): Promise<{ id?: string; error?: string }> {
  const me = await requireTeacher();
  if (!input || typeof input !== "object" || (input.id !== null && !isUuid(input.id))) return { error: RELOAD };
  const { title, html, classIds, when, appearsAt, showsFor, sentBefore } = input;
  if (typeof title !== "string" || typeof html !== "string" || !Array.isArray(classIds) || classIds.length > 100 || !classIds.every(isUuid)) return { error: RELOAD };
  if (!["draft", "now", "later", "keep"].includes(when) || !["1", "7", "14", "unit"].includes(showsFor)) return { error: RELOAD };
  const at = when === "later" ? Date.parse(appearsAt ?? "") : null;
  if (at !== null && Number.isNaN(at)) return { error: "Choose the day and time it appears." };
  const t = title.trim();
  if (!t && when !== "draft") return { error: "Add a title." };
  if (t.length > TITLE_MOST) return { error: `Keep the title to ${TITLE_MOST} letters or fewer.` };
  const clean = cleanMessage(html);
  if (clean.length > BODY_MOST) return { error: "This message is too long. Put some of it in a resource and link to it." };
  const supabase = await createClient();
  let before: string | null = null;
  if (input.id === null && Array.isArray(sentBefore)) for (const sent of sentBefore.slice(0, 5)) before ??= await postedBefore(supabase, me.id, sent);
  const id = input.id ?? before;
  // "Post" pressed again on one that did get posted: it keeps its time.
  const { data: there } = before && when === "now" ? await supabase.from("class_posts").select("appears_at").eq("id", before).maybeSingle() : { data: null };
  const showing = there?.appears_at != null && Date.parse(there.appears_at) <= Date.now();
  const { data, error } = await supabase.rpc("save_class_post", {
    p_id: id,
    p_title: t,
    p_body_html: clean,
    p_class_ids: classIds,
    p_when: showing ? "keep" : when,
    p_appears_at: at === null ? null : new Date(at).toISOString(),
    p_shows_for: showsFor,
  });
  if (error || typeof data !== "string") return { error: error ? explain(error) : RELOAD };
  refresh();
  return { id: data };
}

/** "Stop showing", and its Undo. */
export async function stopClassPost(id: string, stop: boolean): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(id) || typeof stop !== "boolean") return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stop_class_post", { p_id: id, p_stop: stop });
  if (error) return { error: explain(error) };
  refresh();
  return {};
}

export async function deleteClassPost(id: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_class_post", { p_id: id });
  if (error) return { error: explain(error) };
  refresh();
  return {};
}

export async function setShowSeen(on: boolean): Promise<{ error?: string }> {
  await requireTeacher();
  if (typeof on !== "boolean") return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_show_seen", { p_on: on });
  if (error) return { error: explain(error) };
  refresh();
  return {};
}

export type UnseenPeriod = { classId: string; course: string; period: string; students: { id: string; name: string; email: string | null }[] };

/** "Who hasn't seen it", by period, with the emails for "Message". */
export async function whoHasntSeen(id: string): Promise<{ periods?: UnseenPeriod[]; error?: string }> {
  await requireTeacher();
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_post_unseen", { p_id: id });
  if (error) return { error: explain(error) };
  const rows = (data ?? []) as { class_id: string; course: string; period: string; students: { id: string; name: string }[] }[];
  const emails = await getStudentEmails(supabase, rows.flatMap((r) => r.students.map((s) => s.id)));
  return { periods: rows.map((r) => ({ classId: r.class_id, course: r.course, period: r.period, students: r.students.map((s) => ({ ...s, email: emails.get(s.id) ?? null })) })) };
}

/** A student dismisses a post: it leaves Home and stays in All class news. */
export async function dismissPost(id: string): Promise<DismissResult> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("see_class_posts", { p_ids: [id] });
  if (error) return { error: explain(error) };
  refresh();
  return { id };
}

/** A student opened the list of class news: its posts are seen. The page they're on isn't redrawn, so "New" stays while they read. */
export async function markPostsSeen(ids: string[]): Promise<void> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every(isUuid)) return;
  const supabase = await createClient();
  await supabase.rpc("see_class_posts", { p_ids: ids });
}

/** Undo of a student's Dismiss. */
export async function undismissPost(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("unsee_class_post", { p_id: id });
  if (error) return { error: explain(error) };
  refresh();
  return {};
}
