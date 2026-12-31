import { io } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { feedbackByVersion, type Feedback } from "@/lib/hand-in/feedback";
import { cleanFileTypes, FIRST_FILE_TYPES, type FileType, type Sharpness } from "@/lib/hand-in/settings";
import { BUCKET } from "@/lib/hand-in/stitch-run";
import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { plainToRichText } from "@/lib/rich-text";
import { readRubric, rowPoints, type RowPoints, type Rubric } from "@/lib/rubric";
import { submitChoiceOf, type PaperState, type SubmitChoice } from "@/lib/submit-by";
import { createClient } from "@/lib/supabase/server";

// A student's hand-in page (docs/hand-in-grader-calendar-design.md, Part 1):
// the item, their draft pages, and what they've handed in. Runs as the
// signed-in student: my_hand_ins and row security return only their own.
// Files are shown through signed links made here, good for an hour.

/** How long a signed link to a file works. */
export const LINK_SECONDS = 60 * 60;

export type DraftPage = {
  id: string;
  position: number;
  rotation: number;
  kind: "image" | "pdf";
  source: "file" | "camera" | "phone";
  width: number | null;
  height: number | null;
  sharpness: number | null;
  brightness: number | null;
  /** The Word file it was made from. */
  originalName: string | null;
  /** A signed link to its thumbnail (or the photo). */
  thumbUrl: string | null;
};

export type HandedInVersion = {
  id: string;
  version: number;
  handedInAt: string;
  late: boolean;
  pageCount: number;
  stitch: "pending" | "done" | "failed";
  stitchTries: number;
  /** The stitched PDF (signed link), once it's made. */
  pdfUrl: string | null;
  /** Until then: each page's photo or PDF page (signed links), in order. */
  pages: { url: string; kind: "image" | "pdf"; rotation: number }[];
  /** The teacher's score, note and marks, once scores are shown (null until then). */
  feedback: Feedback | null;
};

export type SelfScoring = { versionId: string; rubric: Rubric; points: RowPoints; sent: boolean; /** Until the score is out. */ open: boolean };

function readSelfScoring(value: unknown): SelfScoring | null {
  const v = value as { version_id?: string; rubric?: unknown; points?: unknown; sent_at?: string | null; open?: boolean } | null;
  const rubric = v ? readRubric(v.rubric) : null;
  return v?.version_id && rubric ? { versionId: v.version_id, rubric, points: rowPoints(rubric, v.points), sent: Boolean(v.sent_at), open: v.open === true } : null;
}

/** Who hands it in together (docs/some-students-design.md §5). */
export type HandInGroup = {
  /** Null: they aren't in a group, so they hand in on their own. */
  name: string | null;
  others: string[];
  /** The newest one handed in for the group. */
  handedIn: { for: string; by: string; byMe: boolean; at: string } | null;
};

function readGroup(value: unknown): HandInGroup | null {
  const v = value as { set?: string; group?: string; members?: { name: string; me: boolean }[]; by?: string; by_me?: boolean; at?: string; handed_in_for?: string } | null;
  if (!v?.set) return null;
  return {
    name: v.group ?? null,
    others: (v.members ?? []).filter((m) => !m.me).map((m) => m.name),
    handedIn: v.by && v.at && v.handed_in_for ? { for: v.handed_in_for, by: v.by, byMe: v.by_me === true, at: v.at } : null,
  };
}

export type MyHandIn = {
  /** Null: each student hands in their own. */
  group: HandInGroup | null;
  assignmentId: string;
  courseId: string;
  className: string;
  title: string;
  instructionsHtml: string;
  instructionsFiles: FileMap;
  points: number;
  /** Shown before handing in; null when there's none to show. */
  rubric: Rubric | null;
  /** Their teacher asks them to score their own work. */
  selfScoring: SelfScoring | null;
  sharpness: Sharpness;
  /** What the teacher takes. */
  fileTypes: FileType[];
  /** How it's submitted, where a paper goes, and whether the teacher has it. */
  submitBy: SubmitChoice;
  submitNote: string | null;
  paper: PaperState;
  opensAt: string;
  dueAt: string | null;
  /** The last time to hand in (null: any time). */
  closeAt: string | null;
  status: "not_started" | "draft" | "handed_in";
  /** Their teacher excused them: nothing to hand in, and it doesn't count. */
  excused: boolean;
  draft: DraftPage[];
  /** Newest first. */
  versions: HandedInVersion[];
  /** The scores couldn't be read just now (the page says so). */
  feedbackFailed: boolean;
};

async function signed(supabase: Awaited<ReturnType<typeof createClient>>, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(unique, LINK_SECONDS);
  if (error || !data) return new Map();
  return new Map(data.filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
}

/** One of the student's open hand-ins, or null (not theirs, not open, archived). */
export async function getMyHandIn(assignmentId: string): Promise<MyHandIn | null> {
  if (!isUuid(assignmentId)) return null;
  await io();
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("my_hand_ins")
    .select("hand_in_assignment_id, course_id, title, instructions, instructions_html, points, rubric, rubric_look, photo_sharpness, opens_at, effective_due_at, close_at, status, excused, file_types, submit_by, submit_note, paper")
    .eq("hand_in_assignment_id", assignmentId)
    .maybeSingle();
  if (error) throw new Error("Could not load this hand-in.");
  if (!row) return null;
  // From the sign-in itself, as everywhere else: asking the sign-in service would say "not found" whenever it's busy.
  const me = (await requireUser()).id;
  const [course, pages, versions, feedback, self, group] = await Promise.all([
    supabase.from("courses").select("name").eq("id", row.course_id).maybeSingle(),
    supabase
      .from("hand_in_pages")
      .select("id, version_id, position, rotation, kind, source, path, thumb_path, width, height, sharpness, brightness, original_name")
      .eq("assignment_id", assignmentId)
      .eq("student_id", me)
      .order("position"),
    supabase
      .from("hand_in_versions")
      .select("id, version, handed_in_at, late, page_count, pdf_path, stitch_status, stitch_tries")
      .eq("assignment_id", assignmentId)
      .eq("student_id", me)
      .order("version", { ascending: false }),
    supabase.rpc("my_hand_in_feedback", { p_assignment_id: assignmentId }),
    (row.rubric_look as { self_score?: boolean } | null)?.self_score ? supabase.rpc("my_hand_in_self_score", { p_assignment_id: assignmentId }) : Promise.resolve({ data: null }),
    supabase.rpc("my_hand_in_group", { p_assignment_id: assignmentId }),
  ]);
  if (pages.error || versions.error || group.error) throw new Error("Could not load this hand-in.");
  const allPages = pages.data ?? [];
  const draftRows = allPages.filter((p) => p.version_id === null);
  const latest = versions.data?.[0];
  // Feedback that can't be read is left off, and the page says so.
  const shown = feedback.error ? new Map<string, Feedback>() : feedbackByVersion(feedback.data);
  const pagesOf = (vid: string) => allPages.filter((p) => p.version_id === vid);
  const urls = await signed(supabase, [
    ...draftRows.map((p) => (p.thumb_path ?? p.path) as string),
    ...(versions.data ?? []).map((v) => v.pdf_path as string),
    ...(latest && latest.stitch_status !== "done" ? pagesOf(latest.id).map((p) => p.path as string) : []),
  ]);

  return {
    assignmentId,
    courseId: row.course_id as string,
    className: (course.data?.name as string | undefined) ?? "",
    title: row.title as string,
    instructionsHtml: (row.instructions_html as string | null) ?? plainToRichText(row.instructions as string | null),
    instructionsFiles: await filesFor(supabase, row.instructions_html as string | null),
    points: Number(row.points),
    rubric: Array.isArray(row.rubric) && row.rubric.length ? readRubric({ ...(row.rubric_look as object | null), rows: row.rubric }) : null,
    group: readGroup(group.data),
    selfScoring: readSelfScoring(self.data),
    sharpness: row.photo_sharpness as Sharpness,
    fileTypes: cleanFileTypes(row.file_types) ?? FIRST_FILE_TYPES,
    submitBy: submitChoiceOf(row.submit_by),
    submitNote: (row.submit_note as string | null) ?? null,
    paper: (row.paper as PaperState) ?? null,
    opensAt: row.opens_at as string,
    dueAt: (row.effective_due_at as string | null) ?? null,
    closeAt: (row.close_at as string | null) ?? null,
    status: row.status as MyHandIn["status"],
    excused: row.excused === true,
    feedbackFailed: !!feedback.error,
    draft: draftRows.map((p) => ({
      id: p.id as string,
      position: p.position as number,
      rotation: Number(p.rotation),
      kind: p.kind as "image" | "pdf",
      source: p.source as DraftPage["source"],
      width: (p.width as number | null) ?? null,
      height: (p.height as number | null) ?? null,
      sharpness: (p.sharpness as number | null) ?? null,
      brightness: (p.brightness as number | null) ?? null,
      originalName: (p.original_name as string | null) ?? null,
      thumbUrl: urls.get((p.thumb_path ?? p.path) as string) ?? null,
    })),
    versions: (versions.data ?? []).map((v) => ({
      id: v.id as string,
      version: v.version as number,
      handedInAt: v.handed_in_at as string,
      late: v.late === true,
      pageCount: v.page_count as number,
      stitch: v.stitch_status as HandedInVersion["stitch"],
      stitchTries: v.stitch_tries as number,
      pdfUrl: v.pdf_path ? (urls.get(v.pdf_path as string) ?? null) : null,
      pages:
        v.id === latest?.id && v.stitch_status !== "done"
          ? pagesOf(v.id as string)
              .map((p) => ({ url: urls.get(p.path as string) ?? "", kind: p.kind as "image" | "pdf", rotation: Number(p.rotation) }))
              .filter((p) => p.url)
          : [],
      feedback: shown.get(v.id as string) ?? null,
    })),
  };
}

/** For a teacher who opens a student's link: their own page for that hand-in, if it's theirs. */
export async function teacherHandInFor(assignmentId: string): Promise<{ courseId: string; handInId: string } | null> {
  if (!isUuid(assignmentId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("hand_in_assignments").select("hand_in_id").eq("id", assignmentId).maybeSingle();
  if (!data) return null;
  const { data: act } = await supabase.from("activities").select("course_id").eq("hand_in_id", data.hand_in_id).maybeSingle();
  return act ? { courseId: act.course_id as string, handInId: data.hand_in_id as string } : null;
}
