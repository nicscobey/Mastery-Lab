"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { PARTS, readGoogleLink, readVideoLink, VIDEO_TITLE_MAX, type GoogleFile, type NotesVideo, type PartName, type Sharing, type VideoRef, type WhoHas } from "@/lib/notes";
import { clashingParts, SECTION_MAX, slideForDatabase, SLIDE_COLUMNS, SLIDE_KINDS, SLIDES_MAX, toSlides, type Slide, type SlideChange, type SlideKind, type SlideRow, type Writing } from "@/lib/made-notes";
import { checkSharing, checkVideo } from "@/lib/notes-check";
import { createClient } from "@/lib/supabase/server";
import { LINK_TITLE_MAX } from "@/lib/unit-links";

// Notes from a teacher's own files (docs/notes-design.md). Every write is a
// function that checks the class is theirs (migration 20271214223000); these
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

/** "+ New → Notes → Make them here": hidden, with an empty slide to start from. */
export async function newMadeNotes(courseId: string, unitId: string | null, title: string): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return { error: OUT_OF_DATE };
  const t = cleanTitle(title);
  if ("error" in t) return t;
  const { data, error } = await (await createClient()).rpc("new_made_notes", { p_course_id: courseId, p_unit_id: unitId, p_position: null, p_title: t.title });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add them. Try again.", retry: true };
  refresh(courseId);
  return { ok: true, id: data };
}

/**
 * `now`: the slide as it's saved now, with what other pages changed in it.
 * `stopped`: nothing was saved. "clash": something in `change` was changed somewhere else too (`now` has it). "showing": students can open the notes.
 */
export type SlideSaved = NotesResult & { now?: Slide; stopped?: "clash" | "showing" };

/**
 * What a page changed on a slide of notes made here, and what that was before.
 * Only while students can't open the notes: after that changes wait for Save
 * changes instead (lib/open-work-actions.ts), and the database refuses these.
 */
export async function saveSlide(courseId: string, noteId: string, id: string, change: SlideChange, was: SlideChange): Promise<SlideSaved> {
  await requireTeacher();
  if (![courseId, noteId, id].every(isUuid)) return { error: OUT_OF_DATE, retry: false };
  const [r, before] = [slideForDatabase(change), slideForDatabase(was)];
  if ("error" in r) return { ...r, retry: false };
  if ("error" in before) return { ...before, retry: false };
  const supabase = await createClient();
  const send = (from: Record<string, unknown>) => supabase.rpc("save_notes_slide", { p_note_id: noteId, p_id: id, p_position: null, p_slide: { ...r.value, was: from, hidden: true } });
  const read = async () => {
    const { data } = await supabase.from("note_slides").select(SLIDE_COLUMNS).eq("id", id).maybeSingle();
    return data as SlideRow | null;
  };
  let { error } = await send(before.value);
  if (error?.code === "55000" && error.details === "clash") {
    // Words saved under older cleaning rules read differently once cleaned, though nobody changed them: it counts from them as they are.
    const row = await read();
    const [now] = row ? toSlides([row]) : [];
    if (row && now && clashingParts({ ...now, ...was }, { ...now, ...change }, now).length === 0)
      ({ error } = await send(Object.fromEntries(Object.keys(before.value).map((k) => [k, row[k as keyof SlideRow]]))));
  }
  const stopped = error?.code === "55000" && (error.details === "clash" || error.details === "showing") ? error.details : undefined;
  if (error && !stopped) return plain(error);
  refresh(courseId);
  const row = await read();
  const now = row ? toSlides([row])[0] : undefined;
  if (stopped) return { error: stopped === "clash" ? "it was changed somewhere else too. Choose which to keep." : "students can see these notes now.", retry: false, stopped, now };
  return { ok: true, now };
}

/** An empty slide at `position` (from 1), under that section. */
export async function addSlide(courseId: string, noteId: string, kind: SlideKind, position: number, section: string): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !SLIDE_KINDS.some((k) => k.id === kind) || !Number.isInteger(position) || typeof section !== "string") return { error: OUT_OF_DATE };
  const { data, error } = await (await createClient()).rpc("save_notes_slide", { p_note_id: noteId, p_id: null, p_position: position, p_slide: { kind, section: section.slice(0, SECTION_MAX) } });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, id: String(data) };
}

export async function removeSlide(courseId: string, noteId: string, id: string): Promise<NotesResult> {
  await requireTeacher();
  if (![courseId, noteId, id].every(isUuid)) return { error: OUT_OF_DATE };
  const { error } = await (await createClient()).rpc("remove_notes_slide", { p_note_id: noteId, p_id: id });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

export async function orderSlides(courseId: string, noteId: string, ids: string[]): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !Array.isArray(ids) || ids.length > SLIDES_MAX || !ids.every((id) => isUuid(id))) return { error: OUT_OF_DATE };
  const { error } = await (await createClient()).rpc("order_notes_slides", { p_note_id: noteId, p_ids: ids });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/**
 * What a student typed on the handout. `me`: whose page it was typed on, for
 * the check of who is signed in. It's only compared, never used to save.
 * `swapped`: it's kept, but the teacher has put another page in its place since.
 */
export async function saveMyWriting(noteId: string, slides: Writing, me: string): Promise<NotesResult & { swapped?: boolean; someoneElse?: boolean }> {
  const user = await requireUser();
  if (typeof me !== "string") return { error: OUT_OF_DATE, retry: false };
  if (me !== user.id) return { error: "someone else is signed in now.", retry: false, someoneElse: true };
  const list = slides && typeof slides === "object" ? Object.entries(slides) : [];
  if (!isUuid(noteId) || list.length === 0 || list.length > SLIDES_MAX || !list.every(([id, w]) => isUuid(id) && Array.isArray(w?.fills) && w.fills.length <= 200 && w.fills.every((f) => typeof f === "string") && typeof w.written === "string")) {
    return { error: OUT_OF_DATE, retry: false };
  }
  const supabase = await createClient();
  const [{ error }, { data: page }] = await Promise.all([
    supabase.rpc("save_my_notes", { p_note_id: noteId, p_slides: list.map(([slide, w]) => ({ slide, fills: w.fills, written: w.written })) }),
    supabase.from("note_parts").select("provider").eq("note_id", noteId).eq("part", "student").maybeSingle(),
  ]);
  if (!error) return { ok: true, swapped: Boolean(page && page.provider !== "made") };
  // Hidden for now: it keeps trying while the page is open, so it saves once they're shown again.
  return error.code === "42501" ? { error: "your teacher has hidden these notes. Keep this page open, and it saves when they’re back.", retry: true } : plain(error);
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

/** Another file for a part; "made" goes back to the page made here from the slides; null takes it out. */
export async function saveNotesPart(courseId: string, noteId: string, part: PartName, choice: PartChoice | "made" | null): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !isPart(part)) return { error: OUT_OF_DATE };
  let source: Record<string, unknown> | null = null;
  if (choice === "made") source = { provider: "made" };
  else if (choice !== null) {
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

/** Which of these periods have the handout, and the answer key. `was`: what the page says it is now; if it's something else, nothing changes. */
export async function setNotesPeriods(courseId: string, noteId: string, periods: string[], next: WhoHas, was: WhoHas, hide = false): Promise<NotesResult> {
  await requireTeacher();
  const lists = [periods, next?.handout, next?.answers, was?.handout, was?.answers];
  if (!isUuid(courseId) || !isUuid(noteId) || !lists.every((l) => Array.isArray(l) && l.length <= 100 && l.every((id) => isUuid(id)))) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notes_periods", { p_note_id: noteId, p_periods: periods, p_handout: next.handout, p_answers: next.answers, p_was: { handout: was.handout, answers: was.answers }, p_hide: hide === true });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** Reads a pasted video link, and asks its site whether students can watch it and what it's called. */
export async function checkVideoLink(link: string): Promise<{ video: VideoRef; sharing: Sharing; title: string } | { error: string }> {
  await requireTeacher();
  if (typeof link !== "string") return { error: OUT_OF_DATE };
  const r = readVideoLink(link);
  return "error" in r ? r : { video: r.video, ...(await checkVideo(r.video)) };
}

/** A new video (`id` null), or changes to one: its link, its title, when students get it. */
export async function saveNotesVideo(
  courseId: string,
  noteId: string,
  id: string | null,
  change: { link?: string; school?: boolean; title?: string; comesWith?: NotesVideo["comesWith"] },
): Promise<NotesResult> {
  await requireTeacher();
  const { link, title, comesWith } = change ?? {};
  if (!isUuid(courseId) || !isUuid(noteId) || (id !== null && !isUuid(id)) || ![link, title, comesWith].every((x) => x === undefined || typeof x === "string")) return { error: OUT_OF_DATE };
  if (title !== undefined && !title.trim()) return { error: "Give the video a title." };
  if (title && title.trim().length > VIDEO_TITLE_MAX) return { error: `Keep the title to ${VIDEO_TITLE_MAX} letters or fewer.` };
  const video: Record<string, unknown> = {};
  if (title !== undefined) video.title = title;
  if (comesWith !== undefined) video.comes_with = comesWith;
  if (link !== undefined) {
    const r = readVideoLink(link);
    if ("error" in r) return r;
    // Asked again: what the page was told may be old.
    Object.assign(video, { provider: r.video.provider, video_id: r.video.id, start_seconds: r.video.start, sharing: (await checkVideo(r.video)).sharing, school: change.school === true });
  }
  const { data, error } = await (await createClient()).rpc("save_notes_video", { p_note_id: noteId, p_id: id, p_video: video });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, id: String(data) };
}

export async function removeNotesVideo(courseId: string, noteId: string, id: string): Promise<NotesResult> {
  await requireTeacher();
  if (![courseId, noteId, id].every(isUuid)) return { error: OUT_OF_DATE };
  const { error } = await (await createClient()).rpc("remove_notes_video", { p_note_id: noteId, p_id: id });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

export async function orderNotesVideos(courseId: string, noteId: string, ids: string[]): Promise<NotesResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !Array.isArray(ids) || ids.length > 100 || !ids.every((id) => isUuid(id))) return { error: OUT_OF_DATE };
  const { error } = await (await createClient()).rpc("order_notes_videos", { p_note_id: noteId, p_ids: ids });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** "Check again", or the tick "everyone at my school can open it". */
export async function checkNotesVideo(courseId: string, noteId: string, id: string, school?: boolean): Promise<NotesResult> {
  await requireTeacher();
  if (![courseId, noteId, id].every(isUuid) || (school !== undefined && typeof school !== "boolean")) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { data } = await supabase.from("note_videos").select("provider, video_id").eq("id", id).eq("note_id", noteId).maybeSingle();
  if (!data) return { error: OUT_OF_DATE };
  const sharing = school === undefined ? (await checkVideo({ provider: data.provider as VideoRef["provider"], id: data.video_id, start: null })).sharing : null;
  const { error } = await supabase.rpc("save_notes_video_sharing", { p_note_id: noteId, p_id: id, p_video_id: data.video_id, p_sharing: sharing, p_school: school ?? null });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}
