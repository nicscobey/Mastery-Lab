import type { SupabaseClient } from "@supabase/supabase-js";
import type { Mark } from "@/lib/grader";
import { levelOf, overridden, plainNumber, readRubric, rowComments, rowPoints, type Rubric } from "@/lib/rubric";
import { bakeMarks, type BakedRow, type BakeInfo } from "@/lib/hand-in/bake";

// "Download with comments" and "Download all (zip)"
// (docs/review/grader-student-view.md): the stored PDF is fetched, the
// marks drawn into a copy in the browser, and the copy saved. Nothing is
// uploaded or changed. The teacher's copies read what's saved (the same as
// the student sees), never what's still being typed.

const BUCKET = "hand-ins";

/** A name that's safe as a file name everywhere (Windows too), at most 80 characters. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return cleaned || "Hand-in";
}

/** File names for a zip: the same name twice gets " (2)", " (3)" … */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const key = n.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return n;
    const dot = n.lastIndexOf(".");
    return dot > 0 ? `${n.slice(0, dot)} (${count})${n.slice(dot)}` : `${n} (${count})`;
  });
}

/** Saves bytes as a file in the browser. */
export function saveFile(bytes: Uint8Array, name: string, type: string) {
  const blob = new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function fetchPdf(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("download");
  return res.arrayBuffer();
}

/** The PDF at a link with the marks drawn in. */
export async function bakeFromUrl(url: string, marks: Mark[], info: BakeInfo): Promise<Uint8Array> {
  return bakeMarks(await fetchPdf(url), marks, info);
}

/** The plain message for a download that didn't work. */
export const DOWNLOAD_FAILED = "The download didn't work. Check your connection, then try again.";

export type GradeRow = { version_id: string; rubric_points: unknown; rubric_comments: unknown; total: number | string | null; own_total: number | string | null; note: string | null; graded_at: string | null; out_of: number | string | null; scored_with: unknown };
const GRADE_COLUMNS = "version_id, rubric_points, rubric_comments, total, own_total, note, graded_at, out_of, scored_with";

/** The score and rows of one grade: with the rubric it kept, when the hand-in's changed later. */
function scoreOf(grade: GradeRow | undefined, points: number, rubric: Rubric | null): BakeInfo["score"] {
  if (!grade || (grade.total === null && grade.graded_at === null)) return null;
  const by = grade.out_of === null ? rubric : readRubric((grade.scored_with as { rubric?: unknown } | null)?.rubric);
  return {
    total: grade.total === null ? null : Number(grade.total),
    points: grade.out_of === null ? points : Number(grade.out_of),
    rubric: by ? bakedRows(by, grade.rubric_points, grade.rubric_comments) : [],
    gave: by && grade.own_total !== null && grade.total !== null ? overridden(by, rowPoints(by, grade.rubric_points), Number(grade.total)) : null,
  };
}

/** A rubric's rows for the page of comments: points, or the level's name in a rubric without them. */
export function bakedRows(rubric: Rubric, earned: unknown, comments: unknown): BakedRow[] {
  const points = rowPoints(rubric, earned);
  const said = rowComments(rubric, comments);
  return rubric.rows.map((row, i) => {
    const at = levelOf(row, points[i]);
    const level = at >= 0 ? row.levels[at].name : "";
    const score = rubric.scoring === "points" && row.kind !== "note" ? `${points[i] === null ? "—" : plainNumber(points[i])} / ${plainNumber(row.points)}` : "";
    return { title: row.title, score: [score, level].filter(Boolean).join(", "), comment: said[i] };
  });
}

const MARK_COLUMNS = "id, version_id, page, kind, color, shape, body, number";

function toMark(m: Record<string, unknown>): Mark {
  return {
    id: m.id as string,
    page: m.page as number,
    kind: m.kind as Mark["kind"],
    color: m.color as Mark["color"],
    shape: m.shape as Mark["shape"],
    body: (m.body as string) ?? "",
    number: (m.number as number | null) ?? null,
  };
}

/** What the teacher's copy of one version needs: the saved score and marks. Loads on the server (lib/grader-actions.ts). */
export type CopyData = { grade: GradeRow | null; marks: Mark[] };

export async function teacherCopyData(supabase: SupabaseClient, versionId: string): Promise<CopyData> {
  // A group's score and marks are kept with the version that was handed in.
  const { data: v, error } = await supabase.from("hand_in_versions").select("source_version_id").eq("id", versionId).maybeSingle();
  if (error || !v) throw new Error("load");
  const root = (v.source_version_id as string | null) ?? versionId;
  const [grade, marks] = await Promise.all([
    supabase.from("hand_in_grades").select(GRADE_COLUMNS).eq("version_id", root).maybeSingle(),
    supabase.from("hand_in_marks").select(MARK_COLUMNS).eq("version_id", root).order("created_at"),
  ]);
  if (grade.error || marks.error) throw new Error("load");
  return { grade: (grade.data as GradeRow | null) ?? null, marks: (marks.data ?? []).map(toMark) };
}

/** The teacher's copy of one version, from what's saved. */
export async function teacherCopy(
  data: CopyData,
  a: { version: number; pdfUrl: string; title: string; points: number; rubric: Rubric | null; studentName: string | null },
): Promise<Uint8Array> {
  const g = data.grade ?? undefined;
  return bakeFromUrl(a.pdfUrl, data.marks, {
    title: a.title,
    studentName: a.studentName,
    version: a.version,
    score: scoreOf(g, a.points, a.rubric),
    note: g?.note ?? "",
  });
}

export type ZipResult = { bytes: Uint8Array; files: number; skipped: string[] };

/**
 * Every student's newest version in one period, each with its comments, in
 * a zip ("Ana Lopez - Cell diagram.pdf"). Students still enrolled only;
 * those who haven't handed in, or whose PDF isn't made yet, are left out
 * (skipped lists the second kind by name).
 */
/** One handed-in student of a period, for the zip: newest version, its link (null: PDF not made yet), score and marks. */
export type ZipRow = { name: string; version: number; link: string | null; grade: GradeRow | null; marks: Mark[] };

/** Everything the period's zip needs, loaded as the signed-in teacher (on the server: lib/grader-actions.ts). */
export async function periodZipData(supabase: SupabaseClient, assignmentId: string): Promise<ZipRow[]> {
  const { data: cells, error } = await supabase
    .from("hand_in_gradebook_cells")
    .select("student_id, enrollment_status, version_id")
    .eq("hand_in_assignment_id", assignmentId)
    .limit(2000);
  if (error) throw new Error("load");
  const handedIn = (cells ?? []).filter((c) => c.enrollment_status === "active" && c.version_id);
  const versionIds = handedIn.map((c) => c.version_id as string);
  const studentIds = handedIn.map((c) => c.student_id as string);
  if (versionIds.length === 0) return [];

  const versions = await supabase.from("hand_in_versions").select("id, version, pdf_path, source_version_id").in("id", versionIds);
  if (versions.error) throw new Error("load");
  // A group's marks are kept with the version that was handed in.
  const rootOf = new Map(versions.data.map((v) => [v.id as string, (v.source_version_id ?? v.id) as string]));
  const [grades, marks, names] = await Promise.all([
    supabase.from("hand_in_grades").select(`${GRADE_COLUMNS}, member_total`).in("version_id", versionIds),
    supabase.from("hand_in_marks").select(MARK_COLUMNS).in("version_id", [...new Set(rootOf.values())]).order("created_at"),
    supabase.from("profiles").select("id, display_name").in("id", studentIds),
  ]);
  if (grades.error || marks.error || names.error) throw new Error("load");
  const nameOf = new Map((names.data ?? []).map((p) => [p.id as string, (p.display_name as string) || "A student"]));
  const versionOf = new Map((versions.data ?? []).map((v) => [v.id as string, v]));
  const gradeOf = new Map(((grades.data ?? []) as (GradeRow & { member_total: number | string | null })[]).map((g) => [g.version_id, g.member_total === null ? g : { ...g, total: g.member_total, own_total: g.member_total }]));
  const marksOf = new Map<string, Mark[]>();
  for (const m of marks.data ?? []) {
    const list = marksOf.get(m.version_id as string) ?? [];
    list.push(toMark(m));
    marksOf.set(m.version_id as string, list);
  }
  const paths = (versions.data ?? []).map((v) => v.pdf_path as string | null).filter((p): p is string => !!p);
  const links = new Map<string, string>();
  if (paths.length) {
    const { data, error: e } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 600);
    if (e) throw new Error("load");
    for (const d of data ?? []) if (d.path && d.signedUrl) links.set(d.path, d.signedUrl);
  }
  return handedIn
    .map((c) => {
      const v = versionOf.get(c.version_id as string);
      const path = (v?.pdf_path as string | null) ?? null;
      return {
        name: nameOf.get(c.student_id as string) ?? "A student",
        version: (v?.version as number) ?? 1,
        link: path ? (links.get(path) ?? null) : null,
        grade: gradeOf.get(c.version_id as string) ?? null,
        marks: marksOf.get(rootOf.get(c.version_id as string) ?? "") ?? [],
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));
}

export async function periodZip(
  rows: ZipRow[],
  a: { title: string; points: number; rubric: Rubric | null },
  onProgress?: (done: number, total: number) => void,
): Promise<ZipResult> {
  if (rows.length === 0) return { bytes: new Uint8Array(), files: 0, skipped: [] };
  const skipped: string[] = [];
  const ready = rows.filter((r) => {
    if (!r.link) skipped.push(r.name);
    return !!r.link;
  });
  const fileNames = uniqueNames(ready.map((r) => `${safeFileName(`${r.name} - ${a.title}`)}.pdf`));
  const baked: Uint8Array[] = [];
  let done = 0;
  onProgress?.(0, ready.length);
  // A few at a time: fast, without holding every PDF open at once.
  const queue = ready.map((r, i) => ({ r, i }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const g = job.r.grade ?? undefined;
      baked[job.i] = await bakeFromUrl(job.r.link!, job.r.marks, {
        title: a.title,
        studentName: job.r.name,
        version: job.r.version,
        score: scoreOf(g, a.points, a.rubric),
        note: g?.note ?? "",
      });
      onProgress?.(++done, ready.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const { zipSync } = await import("fflate");
  // PDFs are already compressed: store them as they are.
  const bytes = zipSync(Object.fromEntries(fileNames.map((name, i) => [name, [baked[i], { level: 0 as const }]])));
  return { bytes, files: ready.length, skipped };
}
