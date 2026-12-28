import "server-only";
import { cache } from "react";
import type { CurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { CONTENT_FILES_BUCKET } from "@/lib/content-files-data";
import { NOTE_PARTS, NOTE_VIDEOS, toParts, toVideos, type NotePartRow, type NotesPart, type NotesVideo, type NoteVideoRow, type PartName } from "@/lib/notes";
import { createClient } from "@/lib/supabase/server";

// Notes to open (docs/notes-design.md). The reader's own rights decide which
// parts come back (row security): a teacher of the class every one, a student
// the handout, and the answer key once their period has it, each with its
// videos. Slides never reach a student.

/** Long enough for a lesson. */
const LINK_SECONDS = 4 * 60 * 60;

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type FileLinks = { name: string; mime: string; bytes: number; url: string | null; downloadUrl: string | null };

/** Links to a stored file the reader may open; null if they may not. */
export async function fileLinks(supabase: Supabase, fileId: string): Promise<FileLinks | null> {
  const { data: f } = await supabase.from("content_files").select("path, name, mime, bytes").eq("id", fileId).maybeSingle();
  if (!f) return null;
  const bucket = supabase.storage.from(CONTENT_FILES_BUCKET);
  const name = String(f.name);
  const [open, download] = await Promise.all([bucket.createSignedUrl(String(f.path), LINK_SECONDS), bucket.createSignedUrl(String(f.path), LINK_SECONDS, { download: name })]);
  return { name, mime: String(f.mime), bytes: Number(f.bytes), url: open.data?.signedUrl ?? null, downloadUrl: download.data?.signedUrl ?? null };
}

export type NotesToOpen = {
  id: string;
  activityId: string;
  title: string;
  visible: boolean;
  isTeacher: boolean;
  courseId: string;
  unitId: string | null;
  /** Only what this reader may open. */
  parts: NotesPart[];
  videos: NotesVideo[];
  /** The periods with the answer key (empty for a student). */
  given: string[];
};

export const getNotesToOpen = cache(async (noteId: string, user: Pick<CurrentUser, "isTeacher">): Promise<NotesToOpen | null> => {
  if (!isUuid(noteId)) return null;
  const supabase = await createClient();
  const [{ data, error }, { data: a }] = await Promise.all([
    supabase.from("unit_notes").select(`id, kind, title, visible, ${NOTE_PARTS}, ${NOTE_VIDEOS}, note_gives(class_id)`).eq("id", noteId).maybeSingle(),
    supabase.from("activities").select("id, course_id, unit_id").eq("note_id", noteId).maybeSingle(),
  ]);
  if (error) throw new Error("Could not load these notes.");
  const n = data as unknown as { id: string; kind: string; title: string; visible: boolean; note_parts: NotePartRow[]; note_videos: NoteVideoRow[]; note_gives: { class_id: string }[] } | null;
  if (!n || !a || n.kind !== "notes") return null;
  const isTeacher = user.isTeacher && (await getClassAccess(a.course_id)) !== null;
  const parts = toParts(n.note_parts);
  // Fail closed: a student only ever opens shown notes, and never the slides (row security says so too).
  if (!isTeacher && !n.visible) return null;
  return {
    id: n.id,
    activityId: a.id,
    title: n.title,
    visible: n.visible,
    isTeacher,
    courseId: a.course_id,
    unitId: a.unit_id,
    parts: isTeacher ? parts : parts.filter((p) => p.part !== "slides"),
    videos: toVideos(n.note_videos),
    given: n.note_gives.map((g) => g.class_id),
  };
});

/** An uploaded part's file, for whoever may open it. */
export async function notesFileUrl(noteId: string, part: PartName): Promise<string | null> {
  if (!isUuid(noteId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("note_parts").select("file_id").eq("note_id", noteId).eq("part", part).maybeSingle();
  return data?.file_id ? ((await fileLinks(supabase, data.file_id))?.url ?? null) : null;
}

/** A page to read, with what to show it: Google's frame, or the stored file's links. */
export type NotesPageToRead = { part: PartName; google: NotesPart["google"]; file: FileLinks | null };
export async function pageToRead(p: NotesPart): Promise<NotesPageToRead> {
  return { part: p.part, google: p.google, file: p.file ? await fileLinks(await createClient(), p.file.id) : null };
}
