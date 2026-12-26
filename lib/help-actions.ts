"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { isHelpKind, isHelpStatus, type HelpKind, type HelpStatus } from "@/lib/help";
import { PROBLEMS_AND_IDEAS } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Everything Help sends, and what admins and teachers do with it
// (docs/help-design.md). The database checks who is asking, whose question
// it is, and how many they've sent today.

const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
const BUCKET = "help-pictures";

export type HelpMessage = { kind: HelpKind; body: string; pagePath: string; pageTitle: string; browser: string; screen: string; picture: string | null };

export async function sendHelp(m: HelpMessage): Promise<{ error?: string }> {
  if (!m || !isHelpKind(m.kind) || typeof m.body !== "string" || (m.picture !== null && typeof m.picture !== "string")) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_help", {
    p_kind: m.kind,
    p_body: m.body,
    p_page_path: text(m.pagePath, 500),
    p_page_title: text(m.pageTitle, 200),
    p_browser: text(m.browser, 100),
    p_screen: text(m.screen, 40),
    p_picture_path: m.picture,
  });
  return error ? { error: explain(error) } : {};
}

/** Where a student is: a quiz or test, a practice, or "Practice what you missed" (the period's assessment). */
export type HelpWork = { kind: "test" | "practice" | "missed"; id: string };
const WORK = { test: "assessment_attempts", practice: "practice_attempts", missed: "assessment_assignments" } as const;

/** Whose question it is: "Ms. Rivera", or null when it can't be read just now. */
export async function questionTeacher(work: HelpWork): Promise<string | null> {
  if (!work || !Object.hasOwn(WORK, work.kind) || !isUuid(work.id)) return null;
  const supabase = await createClient();
  const { data: at } = await supabase.from(WORK[work.kind]).select("class_id").eq("id", work.id).maybeSingle();
  if (!at) return null;
  const { data: room } = await supabase.from("classes").select("teacher_id").eq("id", at.class_id).maybeSingle();
  if (!room) return null;
  const { data: teacher } = await supabase.from("profiles").select("display_name").eq("id", room.teacher_id).maybeSingle();
  return (teacher?.display_name as string | undefined) ?? null;
}

/** `cardId`: a question's id on a quiz or test, a card's in practice. */
export async function reportQuestion(work: HelpWork, cardId: string, body: string): Promise<{ error?: string }> {
  if (!work || !Object.hasOwn(WORK, work.kind) || !isUuid(work.id) || !isUuid(cardId) || typeof body !== "string") return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_question", { p_kind: work.kind, p_work_id: work.id, p_card_id: cardId, p_body: body });
  return error ? { error: explain(error) } : {};
}

// Admins ---------------------------------------------------------------------------

type Done = { error?: string };

const done = (error: Parameters<typeof explain>[0] | null): Done => {
  if (error) return { error: explain(error) };
  revalidatePath(PROBLEMS_AND_IDEAS);
  return {};
};

export async function setHelpStatus(id: string, status: HelpStatus, reply: string): Promise<Done> {
  if (!isUuid(id) || !isHelpStatus(status) || typeof reply !== "string") return { error: RELOAD };
  const supabase = await createClient();
  return done((await supabase.rpc("set_help_status", { p_id: id, p_status: status, p_reply: reply })).error);
}

export async function undoHelpStatus(id: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  return done((await supabase.rpc("undo_help_status", { p_id: id })).error);
}

/** To STEMwise staff, without who sent it; or back. */
export async function passHelpOn(id: string, on: boolean): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  return done((await supabase.rpc("pass_help_on", { p_id: id, p_on: on === true })).error);
}

/** `id` is the same as `main`. `moved`: the ones that came with it, for Undo. */
export async function joinHelp(id: string, main: string): Promise<Done & { moved?: string[] }> {
  if (!isUuid(id) || !isUuid(main)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_help", { p_id: id, p_main: main });
  return { ...done(error), moved: (data as string[] | null) ?? [] };
}

export async function splitHelp(id: string, moved: string[]): Promise<Done> {
  if (!isUuid(id) || !Array.isArray(moved) || !moved.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  return done((await supabase.rpc("split_help", { p_id: id, p_with: moved })).error);
}

/** A link to a picture that works for ten minutes. */
export async function helpPicture(path: string): Promise<{ url?: string; error?: string }> {
  if (typeof path !== "string" || !path) return { error: RELOAD };
  const supabase = await createClient();
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  return data ? { url: data.signedUrl } : { error: "That picture couldn't be opened. Reload the page, then try again." };
}

// Teachers -------------------------------------------------------------------------

/** Dismiss the reports of a question, or put them back. */
export async function dismissReports(ids: string[], dismiss: boolean): Promise<Done> {
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_question_notes", { p_ids: ids, p_dismiss: dismiss === true });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}
