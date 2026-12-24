import type { CurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { CONTENT_FILES_BUCKET } from "@/lib/content-files-data";
import { createClient } from "@/lib/supabase/server";

// A File item to open (U3, docs/units-page-design.md §2): its title, the
// file's links, and where it sits. The reader's own rights decide (RLS): its
// teacher, or a student of its class once it's shown in a shown unit. A
// File item they can't read, or whose file they can't, is simply not found.

/** Long enough for a lesson. */
const LINK_SECONDS = 4 * 60 * 60;

export type UnitFileToOpen = {
  id: string;
  title: string;
  visible: boolean;
  isTeacher: boolean;
  courseId: string;
  courseName: string | null;
  unitTitle: string | null;
  file: { name: string; mime: string; bytes: number; url: string | null; downloadUrl: string | null };
};

export async function getUnitFileToOpen(noteId: string, user: Pick<CurrentUser, "isTeacher">): Promise<UnitFileToOpen | null> {
  if (!isUuid(noteId)) return null;
  const supabase = await createClient();
  const { data: n, error } = await supabase.from("unit_notes").select("id, kind, title, visible, file_id").eq("id", noteId).maybeSingle();
  if (error) throw new Error("Could not load this file.");
  if (!n || n.kind !== "file" || !n.file_id) return null;
  const [{ data: a }, { data: f }] = await Promise.all([
    supabase.from("activities").select("course_id, unit_id").eq("note_id", noteId).maybeSingle(),
    supabase.from("content_files").select("path, name, mime, bytes").eq("id", n.file_id as string).maybeSingle(),
  ]);
  if (!a || !f) return null;
  const isTeacher = user.isTeacher && (await getClassAccess(a.course_id)) !== null;
  // Fail closed: a student only ever opens a shown one (RLS says so too).
  if (!isTeacher && !n.visible) return null;
  const bucket = supabase.storage.from(CONTENT_FILES_BUCKET);
  const name = String(f.name);
  const [course, unit, open, download] = await Promise.all([
    supabase.from("courses").select("name").eq("id", a.course_id).maybeSingle(),
    a.unit_id ? supabase.from("units").select("title").eq("id", a.unit_id).maybeSingle() : Promise.resolve({ data: null }),
    bucket.createSignedUrl(String(f.path), LINK_SECONDS),
    bucket.createSignedUrl(String(f.path), LINK_SECONDS, { download: name }),
  ]);
  return {
    id: n.id as string,
    title: String(n.title),
    visible: Boolean(n.visible),
    isTeacher,
    courseId: a.course_id as string,
    courseName: (course.data?.name as string | undefined) ?? null,
    unitTitle: (unit.data?.title as string | undefined) ?? null,
    file: { name, mime: String(f.mime), bytes: Number(f.bytes), url: open.data?.signedUrl ?? null, downloadUrl: download.data?.signedUrl ?? null },
  };
}
