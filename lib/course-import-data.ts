import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { CourseContents, ImportFile, ImportItem, ImportPicture, ImportStatus } from "@/lib/canvas-course/report";

// Reads for the Canvas course import page. Row security returns only the
// teacher's own imports. Call after requireTeacher(), inside <Suspense>.

export type CourseImport = {
  id: string;
  status: ImportStatus;
  fileName: string;
  courseTitle: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  contents: CourseContents | null;
  /** P2: the picture files got ready during review, by their place in the export. */
  pictures: Record<string, ImportPicture>;
  /** R5: the files pages use, uploaded during review. */
  files: Record<string, ImportFile>;
  /** U6: "Keep what was published in Canvas", and the days a table's dates move by. */
  keepPublished: boolean;
  dateShift: number;
};

const COLUMNS = "id, status, file_name, source_title, error, created_at, finished_at, contents, pictures, files, keep_published, date_shift_days";
type Row = {
  id: string; status: ImportStatus; file_name: string; source_title: string | null; error: string | null;
  created_at: string; finished_at: string | null; contents: CourseContents | Record<string, never>;
  pictures: Record<string, ImportPicture> | null;
  files: Record<string, ImportFile> | null;
  keep_published: boolean | null;
  date_shift_days: number | null;
};
const toImport = (r: Row): CourseImport => ({
  id: r.id, status: r.status, fileName: r.file_name, courseTitle: r.source_title, error: r.error,
  createdAt: r.created_at, finishedAt: r.finished_at, contents: "counts" in r.contents ? (r.contents as CourseContents) : null,
  pictures: r.pictures ?? {},
  files: r.files ?? {},
  keepPublished: r.keep_published ?? false,
  dateShift: r.date_shift_days ?? 0,
});

/** The class's imports worth showing, newest first. */
export async function getCourseImports(courseId: string): Promise<CourseImport[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("course_imports").select(COLUMNS).eq("course_id", courseId).neq("status", "canceled")
    .order("created_at", { ascending: false }).limit(20);
  if (error) throw new Error("course imports");
  return (data as unknown as Row[]).map(toImport);
}

/** An import's items in order, without their questions. */
export async function getCourseImportItems(importId: string): Promise<ImportItem[]> {
  const supabase = await createClient();
  const items: ImportItem[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("course_import_items")
      .select("id, kind, source_id, title, source_title, unit_source_id, include, target, merge_into, existing_id, questions, notes, skipped, status, result_id, result_kind, imported, blocks:content->blocks, pictures:content->pictures, role:content->>role, files:content->files, note:content->>note, url:content->>url, table:content->table")
      .eq("import_id", importId).order("position").range(from, from + 999);
    if (error) throw new Error("course import items");
    for (const r of data) {
      const blocks = (r.blocks ?? []) as { kind: string; bankId?: string }[];
      items.push({
        id: r.id, kind: r.kind, sourceId: r.source_id, title: r.title, canvasTitle: r.source_title, unitSourceId: r.unit_source_id,
        include: r.include, target: r.target, mergeInto: r.merge_into, existingId: r.existing_id, questions: r.questions,
        notes: r.notes, skipped: r.skipped, status: r.status, resultId: r.result_id, resultKind: r.result_kind, imported: r.imported,
        own: blocks.filter((b) => b.kind === "question").length,
        banks: [...new Set(blocks.flatMap((b) => (b.kind === "random" && b.bankId ? [b.bankId] : [])))],
        pictures: Array.isArray(r.pictures) ? (r.pictures as string[]) : [],
        role: (r.role as ImportItem["role"]) ?? null,
        files: Array.isArray(r.files) ? (r.files as ImportItem["files"]) : [],
        note: (r.note as ImportItem["note"]) ?? null,
        url: typeof r.url === "string" ? r.url : null,
        table: r.table && typeof r.table === "object" ? (r.table as ImportItem["table"]) : null,
      });
    }
    if (data.length < 1000) return items;
  }
}
