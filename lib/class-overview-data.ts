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
import { filesFor } from "@/lib/content-files-data";
import { PARTS, toVideos, type GoogleFile, type NotesVideo, type NoteVideoRow, type PartName } from "@/lib/notes";
import { fileLinks, getMadePage, type NotesPageToRead } from "@/lib/notes-data";
import type { FileMap } from "@/lib/rich-render";
import { getSubmitWays } from "@/lib/submit-ways-data";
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
  const [{ data }, ways] = await Promise.all([ask("my_class_overview", { p_course_id: courseId }), getSubmitWays()]);
  return toOverview(data, ways);
}

/** The teacher's tab. */
export async function getOverviewSetup(courseId: string): Promise<OverviewSetup> {
  const [{ data }, ways] = await Promise.all([ask("class_overview_setup", { p_course_id: courseId }), getSubmitWays()]);
  return toSetup(data, ways);
}

/** A linked parent's page for one of their student's classes. Read once per request. */
export const getFamilyOverview = cache(async (studentId: string, courseId: string): Promise<FamilyClassOverview | null> => {
  if (!isUuid(studentId) || !isUuid(courseId)) return null;
  const [{ data }, ways] = await Promise.all([ask("family_class_overview", { p_student_id: studentId, p_course_id: courseId }), getSubmitWays()]);
  return toFamilyOverview(data, ways);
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
  /** Notes: the pages and videos the student can open; empty for anything else. */
  pages: NotesPageToRead[];
  videos: NotesVideo[];
};

/** A resource, a file or notes from that class that the student can open. */
export async function getFamilyReading(studentId: string, courseId: string, kind: string, itemId: string): Promise<FamilyReading | null> {
  if (![studentId, courseId, itemId].every(isUuid) || !["resource", "file", "notes"].includes(kind)) return null;
  const { supabase, data } = await ask("family_reading", { p_student_id: studentId, p_course_id: courseId, p_kind: kind, p_id: itemId });
  if (!data) return null;
  const r = data as { title: string; body_html: string; file_id: string | null; parts?: { part: PartName; provider: GoogleFile["provider"] | "made" | null; google_id: string | null; file_id: string | null }[]; videos?: NoteVideoRow[] };
  const base = { title: r.title, html: r.body_html, files: await filesFor(supabase, r.body_html), file: null, pages: [], videos: toVideos(r.videos) };
  if (r.parts) {
    const pages = await Promise.all(
      PARTS.flatMap((p) => r.parts!.filter((x) => x.part === p.id)).map(async (p) => ({
        part: p.part,
        google: p.provider && p.provider !== "made" && p.google_id ? { provider: p.provider, id: p.google_id } : null,
        file: p.file_id ? await fileLinks(supabase, p.file_id) : null,
        made: p.provider === "made" && p.part !== "slides" ? await getMadePage(itemId, p.part) : null,
      })),
    );
    return { ...base, pages };
  }
  if (!r.file_id) return base;
  return { ...base, file: await fileLinks(supabase, r.file_id) };
}
