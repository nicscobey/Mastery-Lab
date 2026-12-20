"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { createClient } from "@/lib/supabase/server";
import { cleanLinkUrl, LINK_TITLE_MAX } from "@/lib/unit-links";
import { checkNoteDates, NOTE_TEXT_MAX_LENGTH, OVERVIEW_MAX_LENGTH } from "@/lib/unit-notes";

// Headings and Text in a unit's list, and a unit's overview (U2,
// docs/units-page-design.md §2). Every write is an RPC that checks the class
// is the teacher's (migration 20270201120000); these check the shape of the
// input, clean rich text to its level, and turn errors into sentences.

export type NoteResult = { error?: string; retry?: boolean; ok?: boolean; id?: string };

const OUT_OF_DATE = "Something on this page is out of date. Reload the page and try again.";
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/");
}

function cleanTitle(title: unknown): { title: string } | { error: string } {
  if (typeof title !== "string") return { error: OUT_OF_DATE };
  const t = title.trim();
  if (!t) return { error: "Give the heading a title." };
  if (t.length > 200) return { error: "Keep the heading to 200 letters or fewer." };
  return { title: t };
}

function cleanText(html: unknown): { html: string; text: string } | { error: string } {
  if (typeof html !== "string") return { error: OUT_OF_DATE };
  const clean = sanitizeRich(html, "short");
  if (clean.length > NOTE_TEXT_MAX_LENGTH) return { error: "This text is too long. Put longer writing in a resource." };
  return { html: clean, text: richToPlain(clean, "short").slice(0, 5000) };
}

/** "+ Add → Heading" or "Text": hidden, at the end of the unit or at a position (1 = first). */
export async function newUnitNote(
  courseId: string,
  unitId: string | null,
  position: number | null,
  note: { kind: "heading"; title: string } | { kind: "text"; html: string },
): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || !note || typeof note !== "object") return { error: OUT_OF_DATE };
  if (position !== null && (!Number.isInteger(position) || position < 1 || position > 10_000)) return { error: OUT_OF_DATE };
  let args: { p_title: string | null; p_body_html: string | null; p_body_text: string | null };
  if (note.kind === "heading") {
    const t = cleanTitle(note.title);
    if ("error" in t) return t;
    args = { p_title: t.title, p_body_html: null, p_body_text: null };
  } else if (note.kind === "text") {
    const x = cleanText(note.html);
    if ("error" in x) return x;
    args = { p_title: null, p_body_html: x.html, p_body_text: x.text };
  } else {
    return { error: OUT_OF_DATE };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_unit_note", {
    p_course_id: courseId,
    p_unit_id: unitId,
    p_position: position,
    p_kind: note.kind,
    ...args,
    p_starts_on: null,
    p_ends_on: null,
  });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add it. Try again.", retry: true };
  refresh(courseId);
  return { ok: true, id: data };
}

/** A heading's title, or its dates (both, or neither: "" clears a date). */
export async function saveHeading(
  courseId: string,
  noteId: string,
  change: { title?: string; startsOn?: string; endsOn?: string },
): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !change || typeof change !== "object") return { error: OUT_OF_DATE, retry: false };
  let title: string | null = null;
  if (change.title !== undefined) {
    const t = cleanTitle(change.title);
    if ("error" in t) return { ...t, retry: false };
    title = t.title;
  }
  const setDates = change.startsOn !== undefined || change.endsOn !== undefined;
  const startsOn = change.startsOn || null;
  const endsOn = change.endsOn || null;
  if (setDates) {
    if ((startsOn !== null && !isDate(startsOn)) || (endsOn !== null && !isDate(endsOn))) return { error: "Enter a valid date.", retry: false };
    const bad = checkNoteDates(startsOn, endsOn);
    if (bad) return { error: bad, retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_unit_note", {
    p_note_id: noteId,
    p_title: title,
    p_body_html: null,
    p_body_text: null,
    p_set_dates: setDates,
    p_starts_on: startsOn,
    p_ends_on: endsOn,
  });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** A Text entry's words (Short level), saved as the teacher types. */
export async function saveNoteText(courseId: string, noteId: string, html: string): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId)) return { error: OUT_OF_DATE, retry: false };
  const x = cleanText(html);
  if ("error" in x) return { ...x, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_unit_note", {
    p_note_id: noteId,
    p_title: null,
    p_body_html: x.html,
    p_body_text: x.text,
    p_set_dates: false,
    p_starts_on: null,
    p_ends_on: null,
  });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

export async function removeUnitNote(courseId: string, noteId: string): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId)) return { error: OUT_OF_DATE };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_unit_note", { p_note_id: noteId });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

/** A unit's overview (Full level), saved as the teacher types. */
export async function saveUnitOverview(courseId: string, unitId: string, html: string): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(unitId) || typeof html !== "string") return { error: OUT_OF_DATE, retry: false };
  const clean = sanitizeRich(html, "full");
  if (clean.length > OVERVIEW_MAX_LENGTH) return { error: "This overview is too long. Put longer writing in a resource.", retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_unit_overview", {
    p_unit_id: unitId,
    p_html: clean,
    p_text: richToPlain(clean, "full").slice(0, 100_000),
  });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}

function cleanItemTitle(title: unknown): { title: string } | { error: string } {
  if (typeof title !== "string") return { error: OUT_OF_DATE };
  const t = title.trim();
  if (!t) return { error: "Give it a title." };
  if (t.length > LINK_TITLE_MAX) return { error: `Keep the title to ${LINK_TITLE_MAX} letters or fewer.` };
  return { title: t };
}

/** "+ Add → Link" (U3): a title and a web address, added hidden at the spot chosen. */
export async function newUnitLink(courseId: string, unitId: string | null, position: number | null, title: string, url: string): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || typeof url !== "string") return { error: OUT_OF_DATE };
  if (position !== null && (!Number.isInteger(position) || position < 1 || position > 10_000)) return { error: OUT_OF_DATE };
  const t = cleanItemTitle(title);
  if ("error" in t) return t;
  const u = cleanLinkUrl(url);
  if ("error" in u) return u;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_unit_link", { p_course_id: courseId, p_unit_id: unitId, p_position: position, p_title: t.title, p_url: u.url });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add it. Try again.", retry: true };
  refresh(courseId);
  return { ok: true, id: data };
}

/** "+ Add → File" (U3): one file the teacher has just uploaded, added hidden at the spot chosen. */
export async function newUnitFile(courseId: string, unitId: string | null, position: number | null, fileId: string, title: string): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || !isUuid(fileId)) return { error: OUT_OF_DATE };
  if (position !== null && (!Number.isInteger(position) || position < 1 || position > 10_000)) return { error: OUT_OF_DATE };
  const t = cleanItemTitle(title);
  if ("error" in t) return t;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_unit_file", { p_course_id: courseId, p_unit_id: unitId, p_position: position, p_file_id: fileId, p_title: t.title });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add it. Try again.", retry: true };
  refresh(courseId);
  return { ok: true, id: data };
}

/** A link's title and address, or a file's title (U3). */
export async function saveUnitLink(courseId: string, noteId: string, change: { title: string; url?: string }): Promise<NoteResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(noteId) || !change || typeof change !== "object") return { error: OUT_OF_DATE, retry: false };
  const t = cleanItemTitle(change.title);
  if ("error" in t) return { ...t, retry: false };
  let url: string | null = null;
  if (change.url !== undefined) {
    const u = cleanLinkUrl(String(change.url));
    if ("error" in u) return { ...u, retry: false };
    url = u.url;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_unit_link", { p_note_id: noteId, p_title: t.title, p_url: url });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}
