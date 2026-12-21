import type { SupabaseClient } from "@supabase/supabase-js";
import type { Mark, RubricRow } from "@/lib/grader";
import { bakeMarks, type BakeInfo } from "@/lib/hand-in/bake";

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

type GradeRow = { version_id: string; rubric_points: unknown; total: number | string | null; note: string | null };

function scoreOf(grade: GradeRow | undefined, points: number, rubric: RubricRow[]): BakeInfo["score"] {
  if (!grade || grade.total === null) return null;
  const earned = Array.isArray(grade.rubric_points) ? (grade.rubric_points as unknown[]) : [];
  return {
    total: Number(grade.total),
    points,
    rubric: rubric.map((r, i) => ({
      title: r.title,
      points: Number(r.points),
      earned: earned[i] === null || earned[i] === undefined ? null : Number(earned[i]),
    })),
  };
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

/** The teacher's copy of one version, from what's saved. */
export async function teacherCopy(
  supabase: SupabaseClient,
  a: { versionId: string; version: number; pdfUrl: string; title: string; points: number; rubric: RubricRow[]; studentName: string | null },
): Promise<Uint8Array> {
  const [grade, marks] = await Promise.all([
    supabase.from("hand_in_grades").select("version_id, rubric_points, total, note").eq("version_id", a.versionId).maybeSingle(),
    supabase.from("hand_in_marks").select(MARK_COLUMNS).eq("version_id", a.versionId).order("created_at"),
  ]);
  if (grade.error || marks.error) throw new Error("load");
  const g = (grade.data as GradeRow | null) ?? undefined;
  return bakeFromUrl(a.pdfUrl, (marks.data ?? []).map(toMark), {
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
export async function periodZip(
  supabase: SupabaseClient,
  a: { assignmentId: string; title: string; points: number; rubric: RubricRow[] },
  onProgress?: (done: number, total: number) => void,
): Promise<ZipResult> {
  const { data: cells, error } = await supabase
    .from("hand_in_gradebook_cells")
    .select("student_id, enrollment_status, version_id")
    .eq("hand_in_assignment_id", a.assignmentId)
    .limit(2000);
  if (error) throw new Error("load");
  const handedIn = (cells ?? []).filter((c) => c.enrollment_status === "active" && c.version_id);
  const versionIds = handedIn.map((c) => c.version_id as string);
  const studentIds = handedIn.map((c) => c.student_id as string);
  if (versionIds.length === 0) return { bytes: new Uint8Array(), files: 0, skipped: [] };

  const [versions, grades, marks, names] = await Promise.all([
    supabase.from("hand_in_versions").select("id, version, pdf_path").in("id", versionIds),
    supabase.from("hand_in_grades").select("version_id, rubric_points, total, note").in("version_id", versionIds),
    supabase.from("hand_in_marks").select(MARK_COLUMNS).in("version_id", versionIds).order("created_at"),
    supabase.from("profiles").select("id, display_name").in("id", studentIds),
  ]);
  if (versions.error || grades.error || marks.error || names.error) throw new Error("load");
  const nameOf = new Map((names.data ?? []).map((p) => [p.id as string, (p.display_name as string) || "A student"]));
  const versionOf = new Map((versions.data ?? []).map((v) => [v.id as string, v]));
  const gradeOf = new Map(((grades.data ?? []) as GradeRow[]).map((g) => [g.version_id, g]));
  const marksOf = new Map<string, Mark[]>();
  for (const m of marks.data ?? []) {
    const list = marksOf.get(m.version_id as string) ?? [];
    list.push(toMark(m));
    marksOf.set(m.version_id as string, list);
  }

  const rows = handedIn
    .map((c) => ({ studentId: c.student_id as string, name: nameOf.get(c.student_id as string) ?? "A student", version: versionOf.get(c.version_id as string) }))
    .sort((x, y) => x.name.localeCompare(y.name));
  const paths = rows.map((r) => r.version?.pdf_path as string | null).filter((p): p is string => !!p);
  const links = new Map<string, string>();
  if (paths.length) {
    const { data, error: e } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 600);
    if (e) throw new Error("load");
    for (const d of data ?? []) if (d.path && d.signedUrl) links.set(d.path, d.signedUrl);
  }

  const skipped: string[] = [];
  const ready = rows.filter((r) => {
    const ok = !!r.version?.pdf_path && links.has(r.version.pdf_path as string);
    if (!ok) skipped.push(r.name);
    return ok;
  });
  const fileNames = uniqueNames(ready.map((r) => `${safeFileName(`${r.name} - ${a.title}`)}.pdf`));
  const baked: Uint8Array[] = [];
  let done = 0;
  onProgress?.(0, ready.length);
  // A few at a time: fast, without holding every PDF open at once.
  const queue = ready.map((r, i) => ({ r, i }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const v = job.r.version!;
      const g = gradeOf.get(v.id as string);
      baked[job.i] = await bakeFromUrl(links.get(v.pdf_path as string)!, marksOf.get(v.id as string) ?? [], {
        title: a.title,
        studentName: job.r.name,
        version: v.version as number,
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
