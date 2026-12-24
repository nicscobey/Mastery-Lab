import { ALL_PERIODS } from "@/lib/paths";
import type { SupabaseClient } from "@supabase/supabase-js";
import { testLast, testStudentIds } from "@/lib/test-students-data";
import { groupRoster, type Mark, type RosterStudent } from "@/lib/grader";
import { readRubric, readRubricUse, rowComments, rowPoints, type RowPoints, type Rubric, type RubricUse } from "@/lib/rubric";

// The grader's data (docs/review/grader.md). The roster loads on the server
// with the page; one student's work loads with any Supabase client as the
// signed-in teacher (the server for the first, the browser for the next
// ones and to preload), so switching students never waits for the server.
// Row security returns only the teacher's own periods.

export const BUCKET = "hand-ins";
/** Signed links last an hour (as everywhere for hand-ins). */
export const LINK_SECONDS = 3600;

export type GraderVersion = { id: string; version: number; handedInAt: string; late: boolean };

export type OriginalFile = { name: string; url: string };

export type GraderGrade = {
  /** As stored: lined up with the rows of `kept`'s rubric, else the hand-in's. */
  points: unknown;
  comments: unknown;
  total: number | null;
  /** The teacher's own final score, when it isn't the rubric's. Until every row is scored it waits, and `total` is null. */
  own: number | null;
  note: string;
  gradedAt: string | null;
  /** Scored before the rubric changed: the rubric and what it was out of then. */
  kept: { outOf: number; rubric: Rubric | null; setsScore: boolean } | null;
  /** Being graded again with the new rubric: what's filled in. The score above stands until it's finished. */
  regrade: { points: unknown; comments: unknown; own_total?: number | null } | null;
};

/** What a grade is given with now: the rubric it kept, or the hand-in's. */
export function gradedBy(grade: GraderGrade | null, handIn: { points: number; rubric: RubricUse | null }): { rubric: Rubric | null; setsScore: boolean; outOf: number; points: RowPoints; comments: string[]; kept: boolean } {
  const kept = grade?.regrade ? null : (grade?.kept ?? null);
  const rubric = kept ? kept.rubric : (handIn.rubric?.rubric ?? null);
  const from = grade?.regrade ?? grade;
  return {
    rubric,
    setsScore: kept ? kept.setsScore : (handIn.rubric?.sets_score ?? false),
    outOf: kept?.outOf ?? handIn.points,
    points: rubric ? rowPoints(rubric, from?.points) : [],
    comments: rubric ? rowComments(rubric, from?.comments) : [],
    kept: kept !== null,
  };
}

/** One student in a group whose hand-in is graded together. */
export type GroupMember = { id: string; name: string; /** Their own score instead of the group's. */ own: number | null; /** Wasn't there: it doesn't count for them. */ out: boolean };

export type GraderStudent = {
  studentId: string;
  /** A group's hand-in: its name, who handed it in, and everyone in it. */
  group: { name: string; by: string; members: GroupMember[] } | null;
  /** The version shown (the newest unless the teacher picked an earlier one). */
  version: GraderVersion;
  /** Every version, newest first. */
  versions: GraderVersion[];
  dueAt: string | null;
  pageCount: number;
  /** The PDF; null while it's being made (then pageUrls has the photos). */
  pdfUrl: string | null;
  pageUrls: string[];
  fileBytes: number | null;
  /** The Word files its pages were made from. */
  originals: OriginalFile[];
  grade: GraderGrade | null;
  /** What the student gave themselves, row by row. */
  selfScore: unknown;
  marks: Mark[];
  /** The gradebook's view of it (late policy). */
  policyOn: boolean;
  lateDeduction: number;
  lateWaived: boolean;
  gradePct: number | null;
  /** Excused: whatever it's scored, it doesn't count. */
  excused: boolean;
};

/** Everyone the version was handed in for, still in the period. */
async function loadGroup(supabase: SupabaseClient, assignmentId: string, root: string, name: string): Promise<GraderStudent["group"]> {
  const { data: same, error } = await supabase.from("hand_in_versions").select("id, student_id").eq("assignment_id", assignmentId).or(`id.eq.${root},source_version_id.eq.${root}`);
  if (error) throw new Error("Could not load this group.");
  const ids = same.map((s) => s.student_id as string);
  const [names, grades, cells] = await Promise.all([
    supabase.from("profiles").select("id, display_name").in("id", ids),
    supabase.from("hand_in_grades").select("student_id, member_total").in("version_id", same.map((s) => s.id as string)),
    supabase.from("hand_in_gradebook_cells").select("student_id, status").eq("hand_in_assignment_id", assignmentId).eq("enrollment_status", "active").in("student_id", ids),
  ]);
  if (names.error || grades.error || cells.error) throw new Error("Could not load this group.");
  const nameOf = new Map(names.data.map((p) => [p.id as string, (p.display_name as string) || "A student"]));
  const own = new Map(grades.data.map((g) => [g.student_id as string, n(g.member_total)]));
  return {
    name,
    by: nameOf.get(same.find((s) => s.id === root)?.student_id as string) ?? "A student",
    members: cells.data
      .map((c) => ({ id: c.student_id as string, name: nameOf.get(c.student_id as string) ?? "A student", own: own.get(c.student_id as string) ?? null, out: c.status === "excused" }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** One student's work on one period's hand-in. Null when they haven't handed in (or it isn't theirs to see). */
export async function loadGraderStudent(
  supabase: SupabaseClient,
  assignmentId: string,
  studentId: string,
  versionId?: string | null,
): Promise<GraderStudent | null> {
  const { data: versions, error } = await supabase
    .from("hand_in_versions")
    .select("id, version, handed_in_at, late, due_at, page_count, pdf_path, group_name, source_version_id")
    .eq("assignment_id", assignmentId)
    .eq("student_id", studentId)
    .order("version", { ascending: false });
  if (error) throw new Error("Could not load this student's work.");
  if (!versions?.length) return null;
  const v = (versionId && versions.find((x) => x.id === versionId)) || versions[0];

  // A group's score and marks are kept with the version that was handed in.
  const root = (v.source_version_id as string | null) ?? (v.id as string);

  const [grade, marks, cell, pages, word, self, group] = await Promise.all([
    supabase.from("hand_in_grades").select("rubric_points, rubric_comments, total, own_total, note, graded_at, out_of, scored_with, regrade").eq("version_id", root).maybeSingle(),
    supabase.from("hand_in_marks").select("id, page, kind, color, shape, body, number").eq("version_id", root).order("created_at"),
    supabase
      .from("hand_in_gradebook_cells")
      .select("policy_on, late_deduction, late_waived, grade_pct, status")
      .eq("hand_in_assignment_id", assignmentId)
      .eq("student_id", studentId)
      .maybeSingle(),
    v.pdf_path
      ? Promise.resolve({ data: [] as { path: string }[], error: null })
      : supabase.from("hand_in_pages").select("path").eq("version_id", v.id).order("position"),
    supabase.from("hand_in_pages").select("original_path, original_name").eq("version_id", v.id).not("original_path", "is", null).order("position"),
    supabase.from("hand_in_self_scores").select("points").eq("version_id", root).maybeSingle(),
    v.group_name ? loadGroup(supabase, assignmentId, root, v.group_name as string) : null,
  ]);
  if (grade.error || marks.error || cell.error || pages.error || word.error || self.error) throw new Error("Could not load this student's work.");

  let pdfUrl: string | null = null;
  let pageUrls: string[] = [];
  let fileBytes: number | null = null;
  const pdfPath = v.pdf_path as string | null;
  if (pdfPath) {
    const slash = pdfPath.lastIndexOf("/");
    const [signed, listed] = await Promise.all([
      supabase.storage.from(BUCKET).createSignedUrl(pdfPath, LINK_SECONDS),
      supabase.storage.from(BUCKET).list(pdfPath.slice(0, slash), { search: pdfPath.slice(slash + 1), limit: 1 }),
    ]);
    pdfUrl = signed.data?.signedUrl ?? null;
    const size = listed.data?.[0]?.metadata?.size;
    fileBytes = typeof size === "number" ? size : null;
  } else {
    const paths = (pages.data ?? []).map((p) => p.path as string);
    if (paths.length) {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
      pageUrls = (data ?? []).map((d) => d.signedUrl ?? "").filter(Boolean);
    }
  }

  const files = new Map((word.data ?? []).map((p) => [p.original_path as string, p.original_name as string]));
  const originals = (
    await Promise.all(
      [...files].map(async ([path, name]) => {
        const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS, { download: name });
        return data ? { name, url: data.signedUrl } : null;
      }),
    )
  ).filter((f) => f !== null);

  const toVersion = (x: (typeof versions)[number]): GraderVersion => ({
    id: x.id as string,
    version: x.version as number,
    handedInAt: x.handed_in_at as string,
    late: x.late as boolean,
  });
  return {
    studentId,
    group,
    version: toVersion(v),
    versions: versions.map(toVersion),
    dueAt: (v.due_at as string | null) ?? null,
    pageCount: v.page_count as number,
    pdfUrl,
    pageUrls,
    fileBytes,
    originals,
    grade: grade.data
      ? {
          points: grade.data.rubric_points,
          comments: grade.data.rubric_comments,
          total: n(grade.data.total),
          own: n(grade.data.own_total),
          note: (grade.data.note as string) ?? "",
          gradedAt: (grade.data.graded_at as string | null) ?? null,
          kept: grade.data.out_of === null ? null : readKept(Number(grade.data.out_of), grade.data.scored_with),
          regrade: (grade.data.regrade as GraderGrade["regrade"]) ?? null,
        }
      : null,
    selfScore: self.data?.points ?? null,
    marks: (marks.data ?? []).map((m) => ({
      id: m.id as string,
      page: m.page as number,
      kind: m.kind as Mark["kind"],
      color: m.color as Mark["color"],
      shape: m.shape as Mark["shape"],
      body: (m.body as string) ?? "",
      number: (m.number as number | null) ?? null,
    })),
    policyOn: cell.data?.policy_on === true,
    lateDeduction: Number(cell.data?.late_deduction ?? 0),
    lateWaived: cell.data?.late_waived === true,
    gradePct: n(cell.data?.grade_pct),
    excused: cell.data?.status === "excused",
  };
}

const readKept = (outOf: number, value: unknown) => {
  const v = (value ?? {}) as { rubric?: unknown; sets_score?: unknown };
  return { outOf, rubric: readRubric(v.rubric), setsScore: v.sets_score === true };
};

export type SavedComment = { id: string; body: string };

export async function loadSavedComments(supabase: SupabaseClient): Promise<SavedComment[]> {
  const { data, error } = await supabase.from("teacher_saved_comments").select("id, body").order("position").order("created_at");
  if (error) throw new Error("Could not load your saved comments.");
  return (data ?? []).map((c) => ({ id: c.id as string, body: c.body as string }));
}

export type GraderSetup = {
  handIn: { id: string; title: string; points: number; rubric: RubricUse | null };
  assignmentId: string;
  periodId: string;
  periodLabel: string;
  roster: RosterStudent[];
  /** How many in the period haven't handed in. */
  notHandedIn: number;
};

/** The period's students for the switcher, in name order. */
export async function loadGraderSetup(
  supabase: SupabaseClient,
  handInId: string,
  periodId: string,
  periodLabel: string,
): Promise<GraderSetup | null> {
  const [item, assignment, use] = await Promise.all([
    supabase.from("hand_ins").select("id, title, points").eq("id", handInId).maybeSingle(),
    supabase.from("hand_in_assignments").select("id").eq("hand_in_id", handInId).eq("class_id", periodId).maybeSingle(),
    supabase.from("hand_in_rubrics").select("rubric_id, rubric, sets_score, show_before, show_total, self_score").eq("hand_in_id", handInId).maybeSingle(),
  ]);
  if (item.error || assignment.error || use.error) throw new Error("Could not load this hand-in.");
  if (!item.data || !assignment.data) return null;
  const assignmentId = assignment.data.id as string;
  const [{ data: cells, error }, testIds] = await Promise.all([
    supabase
      .from("hand_in_gradebook_cells")
      .select("student_id, enrollment_status, version_id, graded_version_id, to_grade, status")
      .eq("hand_in_assignment_id", assignmentId)
      .limit(2000),
    testStudentIds(supabase),
  ]);
  if (error) throw new Error("Could not load this period's students.");
  // The Test student only once it has handed in.
  const active = (cells ?? []).filter((c) => c.enrollment_status === "active" && (c.version_id !== null || !testIds.has(c.student_id as string)));
  const ids = active.map((c) => c.student_id as string);
  const names = new Map<string, string>();
  if (ids.length) {
    const { data, error: e } = await supabase.from("profiles").select("id, display_name").in("id", ids);
    if (e) throw new Error("Could not load student names.");
    for (const p of data ?? []) names.set(p.id as string, (p.display_name as string) || "A student");
  }
  // Groups that handed in together: which version, and whether this student pressed the button.
  const versionIds = active.map((c) => c.version_id as string | null).filter((v) => v !== null);
  const { data: together, error: noGroups } = versionIds.length
    ? await supabase.from("hand_in_versions").select("id, group_name, source_version_id").in("id", versionIds).not("group_name", "is", null)
    : { data: [], error: null };
  if (noGroups) throw new Error("Could not load this period's groups.");
  const sameAs = new Map((together ?? []).map((v) => [v.id as string, { id: ((v.source_version_id ?? v.id) as string), group: v.group_name as string, by: v.source_version_id === null }]));
  const students = active
    .map((c) => ({
      studentId: c.student_id as string,
      name: names.get(c.student_id as string) ?? "A student",
      versionId: (c.version_id as string | null) ?? null,
      graded: c.version_id !== null && c.version_id === c.graded_version_id && (c.to_grade !== true || c.status === "excused"),
      excused: c.status === "excused",
      late: c.status === "late" || c.status === "late_score_pending",
      ...(testIds.has(c.student_id as string) && { isTest: true }),
      same: sameAs.get((c.version_id as string | null) ?? "") ?? null,
    }))
    .sort((a, b) => testLast(a, b) || a.name.localeCompare(b.name) || a.studentId.localeCompare(b.studentId));
  const roster = groupRoster(students);
  return {
    handIn: {
      id: item.data.id as string,
      title: item.data.title as string,
      points: Number(item.data.points),
      rubric: readRubricUse(use.data),
    },
    assignmentId,
    periodId,
    periodLabel,
    roster,
    notHandedIn: roster.filter((s) => s.versionId === null).length,
  };
}

/**
 * Every period of a hand-in, to grade together ("Grade" on Home): one list,
 * period by period, where each student carries their own period's assignment.
 * The Test student is left out: it is graded from its period.
 */
export async function loadGraderSetupAll(supabase: SupabaseClient, handInId: string, periods: { periodId: string; label: string }[]): Promise<GraderSetup | null> {
  const each = (await Promise.all(periods.map((p) => loadGraderSetup(supabase, handInId, p.periodId, p.label)))).filter((s) => s !== null);
  if (each.length === 0) return null;
  const roster = new Map<string, RosterStudent>();
  for (const s of each) {
    for (const r of s.roster) {
      if (r.isTest) continue;
      const mine = { ...r, period: s.periodLabel, assignmentId: s.assignmentId };
      const had = roster.get(r.studentId);
      // In two periods at once (rare): the one still to grade.
      if (!had || (waits(mine) && !waits(had)) || (!had.versionId && mine.versionId)) roster.set(r.studentId, mine);
    }
  }
  const all = [...roster.values()];
  return { ...each[0], periodId: ALL_PERIODS, periodLabel: "any period", roster: all, notHandedIn: all.filter((s) => s.versionId === null).length };
}

const waits = (s: RosterStudent) => s.versionId !== null && !s.graded && !s.excused;
