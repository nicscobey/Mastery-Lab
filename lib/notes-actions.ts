"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { PARTS, readGoogleLink, type GoogleFile, type PartName, type Sharing } from "@/lib/notes";
import { checkSharing } from "@/lib/notes-check";
import { createClient } from "@/lib/supabase/server";
import { LINK_TITLE_MAX } from "@/lib/unit-links";

// Notes from a teacher's own files (docs/notes-design.md). Every write is a
// function that checks the class is theirs (migration 20271214190000); these
// read pasted links, ask Google about sharing, and turn errors into sentences.

export type NotesResult = { ok?: boolean; error?: string; retry?: boolean; id?: string };
/** What was chosen for a part: a pasted link, or a file just uploaded. */
export type PartChoice = { link: string; school?: boolean } | { fileId: string };

const OUT_OF_DATE = "Something on this page is out of date. Reload the page and try again.";
const isPart = (p: unknown): p is PartName => PARTS.some((x) => x.id === p);

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "55000", "P0001"].includes(error.code ?? "")) return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  return { error: "Couldn't save. Check your connection.", retry: true };
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/");
}

function cleanTitle(title: unknown): { title: string } | { error: string } {
  if (typeof title !== "string") return { error: OUT_OF_DATE };
  const t = title.trim();
  if (!t) return { error: "Give the notes a name." };
  if (t.length > LINK_TITLE_MAX) return { error: `Keep the name to ${LINK_TITLE_MAX} letters or fewer.` };
  return { title: t };
}

/** The database's version of a choice, checked with Google again: what the page was told may be old. */
async function sourceOf(choice: PartChoice): Promise<{ source: Record<string, unknown> } | { error: string }> {
  if (!choice || typeof choice !== "object") return { error: OUT_OF_DATE };
  if ("fileId" in choice) return isUuid(choice.fileId) ? { source: { file_id: choice.fileId } } : { error: OUT_OF_DATE };
  if (typeof choice.link !== "string") return { error: OUT_OF_DATE };
  const r = readGoogleLink(choice.link);
  if ("error" in r) return r;
  return { source: { provider: r.google.provider, google_id: r.google.id, sharing: await checkSharing(r.google), school: choice.school === true } };
}

/** Reads a pasted link and asks Google whether anyone with it can open the file. */
export async function checkGoogleLink(link: string): Promise<{ google: GoogleFile; sharing: Sharing } | { error: string }> {
  await requireTeacher();
  if (typeof link !== "string") return { error: OUT_OF_DATE };
  const r = readGoogleLink(link);
  return "error" in r ? r : { google: r.google, sharing: await checkSharing(r.google) };
}

/** "+ New → Notes → Use my own files": hidden, at the end of the unit. */
export async function newNotes(courseId: string, unitId: string | null, title: string, choices: Partial<Record<PartName, PartChoice>>): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || !choices || typeof choices !== "object") return { error: OUT_OF_DATE };
  const t = cleanTitle(title);
  if ("error" in t) return t;
  const given = PARTS.flatMap((p) => (choices[p.id] ? [[p.id, choices[p.id]!] as const] : []));
  if (given.length === 0) return { error: "Add at least one file." };
  const read = await Promise.all(given.map(async ([part, choice]) => [part, await sourceOf(choice)] as const));
  const parts: Record<string, unknown> = {};
  for (const [part, r] of read) {
    if ("error" in r) return r;
    parts[part] = r.source;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_notes", { p_course_id: courseId, p_unit_id: unitId, p_position: null, p_title: t.title, p_parts: parts });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add them. Try again.", retry: true };
  refresh(courseId);
  return { ok: true, id: data };
}

export async function renameNotes(courseId: string, noteId: string, title: string): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId)) return { error: OUT_OF_DATE };
  const t = cleanTitle(title);
  if ("error" in t) return { ...t, retry: false };
  const { error } = await (await createClient()).rpc("rename_notes", { p_note_id: noteId, p_title: t.title });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** Another file for a part; null takes it out. */
export async function saveNotesPart(courseId: string, noteId: string, part: PartName, choice: PartChoice | null): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !isPart(part)) return { error: OUT_OF_DATE };
  let source: Record<string, unknown> | null = null;
  if (choice !== null) {
    const r = await sourceOf(choice);
    if ("error" in r) return r;
    source = r.source;
  }
  const { error } = await (await createClient()).rpc("save_notes_part", { p_note_id: noteId, p_part: part, p_source: source });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** "Check again", or the tick "everyone at my school can open it". */
export async function checkNotesPart(courseId: string, noteId: string, part: PartName, school?: boolean): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !isPart(part) || (school !== undefined && typeof school !== "boolean")) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { data } = await supabase.from("note_parts").select("provider, google_id").eq("note_id", noteId).eq("part", part).maybeSingle();
  if (!data?.google_id) return { error: OUT_OF_DATE };
  const sharing = school === undefined ? await checkSharing({ provider: data.provider, id: data.google_id } as GoogleFile) : null;
  const { error } = await supabase.rpc("save_notes_sharing", { p_note_id: noteId, p_part: part, p_google_id: data.google_id, p_sharing: sharing, p_school: school ?? null });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** Gives the finished page to some periods and takes it back from others. */
export async function giveFinished(courseId: string, noteId: string, change: { give: string[]; takeBack: string[] }): Promise<NotesResult> {
  await requireTeacher();
  const lists = [change?.give, change?.takeBack];
  if (!isUuid(courseId) || !isUuid(noteId) || !lists.every((l) => Array.isArray(l) && l.length <= 100 && l.every((id) => isUuid(id)))) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  for (const [ids, given] of [[change.takeBack, false], [change.give, true]] as const) {
    if (ids.length === 0) continue;
    const { error } = await supabase.rpc("give_finished_notes", { p_note_id: noteId, p_class_ids: ids, p_given: given });
    if (error) return plain(error);
  }
  refresh(courseId);
  return { ok: true };
}
