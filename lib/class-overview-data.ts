import { io } from "next/cache";
import { cache } from "react";
import {
  toFamilyOverview,
  toOverview,
  toSetup,
  type ClassOverview,
  type FamilyClassOverview,
  type OverviewSetup,
} from "@/lib/class-overview";
import { isUuid } from "@/lib/classes";
import { CONTENT_FILES_BUCKET, filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { createClient } from "@/lib/supabase/server";
import { toSyllabus, type Syllabus } from "@/lib/syllabus";

// Reads for the class's Overview page (docs/class-overview-design.md). Each is
// one database function that checks who is asking and answers nothing (null)
// to anyone else. Call inside <Suspense>.

async function ask(fn: string, args: Record<string, unknown>) {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error("Could not load this class.");
  return { supabase, data: data as unknown };
}

/** A student's own page. */
export async function getMyOverview(courseId: string): Promise<ClassOverview | null> {
  if (!isUuid(courseId)) return null;
  return toOverview((await ask("my_class_overview", { p_course_id: courseId })).data);
}

/** The teacher's tab. */
export async function getOverviewSetup(courseId: string): Promise<OverviewSetup> {
  return toSetup((await ask("class_overview_setup", { p_course_id: courseId })).data);
}

/** A linked parent's page for one of their student's classes. Read once per request. */
export const getFamilyOverview = cache(async (studentId: string, courseId: string): Promise<FamilyClassOverview | null> => {
  if (!isUuid(studentId) || !isUuid(courseId)) return null;
  return toFamilyOverview((await ask("family_class_overview", { p_student_id: studentId, p_course_id: courseId })).data);
});

/** That class's syllabus, once it's shown. */
export async function getFamilySyllabus(studentId: string, courseId: string): Promise<{ syllabus: Syllabus; files: FileMap } | null> {
  if (!isUuid(studentId) || !isUuid(courseId)) return null;
  const { supabase, data } = await ask("family_syllabus", { p_student_id: studentId, p_course_id: courseId });
  const syllabus = toSyllabus(data);
  return syllabus && { syllabus, files: await filesFor(supabase, syllabus.html) };
}

export type FamilyReading = {
  title: string;
  html: string;
  files: FileMap;
  /** A file item's file; null for a resource, or a file that can't be reached. */
  file: { name: string; mime: string; bytes: number; url: string | null; downloadUrl: string | null } | null;
};

/** Long enough to read it. */
const LINK_SECONDS = 4 * 60 * 60;

/** A resource or a file from that class that the student can open. */
export async function getFamilyReading(studentId: string, courseId: string, kind: string, itemId: string): Promise<FamilyReading | null> {
  if (![studentId, courseId, itemId].every(isUuid) || (kind !== "resource" && kind !== "file")) return null;
  const { supabase, data } = await ask("family_reading", { p_student_id: studentId, p_course_id: courseId, p_kind: kind, p_id: itemId });
  if (!data) return null;
  const r = data as { title: string; body_html: string; file_id: string | null };
  const base = { title: r.title, html: r.body_html, files: await filesFor(supabase, r.body_html), file: null };
  if (!r.file_id) return base;
  const { data: f } = await supabase.from("content_files").select("path, name, mime, bytes").eq("id", r.file_id).maybeSingle();
  if (!f) return base;
  const bucket = supabase.storage.from(CONTENT_FILES_BUCKET);
  const name = String(f.name);
  const [open, download] = await Promise.all([
    bucket.createSignedUrl(String(f.path), LINK_SECONDS),
    bucket.createSignedUrl(String(f.path), LINK_SECONDS, { download: name }),
  ]);
  return { ...base, file: { name, mime: String(f.mime), bytes: Number(f.bytes), url: open.data?.signedUrl ?? null, downloadUrl: download.data?.signedUrl ?? null } };
}
