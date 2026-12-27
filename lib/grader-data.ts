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
  /** When it was last saved, by anyone. */
  updatedAt: string | null;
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
  /** The version its score and marks are kept with: a group's, the one handed in. */
  root: string;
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

/** A version's PDF: a link to it, and its size. The file is looked up by its name: listing its folder took longer than everything else here. */
async function pdfFile(supabase: SupabaseClient, path: string): Promise<{ url: string | null; bytes: number | null }> {
  const files = supabase.storage.from(BUCKET);
  const [signed, info] = await Promise.all([files.createSignedUrl(path, LINK_SECONDS), files.info(path)]);
  return { url: signed.data?.signedUrl ?? null, bytes: info.data?.size ?? null };
}

const GRADE = "rubric_points, rubric_comments, total, own_total, note, graded_at, updated_at, out_of, scored_with, regrade";

function readGrade(g: Record<string, unknown> | null): GraderGrade | null {
  if (!g) return null;
  return {
    points: g.rubric_points,
    comments: g.rubric_comments,
    total: n(g.total),
    own: n(g.own_total),
    note: (g.note as string) ?? "",
    gradedAt: (g.graded_at as string | null) ?? null,
    updatedAt: (g.updated_at as string | null) ?? null,
    kept: g.out_of === null ? null : readKept(Number(g.out_of), g.scored_with),
    regrade: (g.regrade as GraderGrade["regrade"]) ?? null,
  };
}

/** A version's score as it is now; null when it hasn't been given one. `root`: GraderStudent's. */
export async function loadGrade(supabase: SupabaseClient, root: string): Promise<GraderGrade | null> {
  const { data, error } = await supabase.from("hand_in_grades").select(GRADE).eq("version_id", root).maybeSingle();
  if (error) throw new Error("Could not load this score.");
  return readGrade(data);
}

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

  const pdfPath = v.pdf_path as string | null;
  const [grade, marks, cell, pages, word, self, group, pdf] = await Promise.all([
    supabase.from("hand_in_grades").select(GRADE).eq("version_id", root).maybeSingle(),
    supabase.from("hand_in_marks").select("id, page, kind, color, shape, body, number").eq("version_id", root).order("created_at"),
    supabase
      .from("hand_in_gradebook_cells")
      .select("policy_on, late_deduction, late_waived, grade_pct, status")
      .eq("hand_in_assignment_id", assignmentId)
      .eq("student_id", studentId)
      .maybeSingle(),
    pdfPath
      ? Promise.resolve({ data: [] as { path: string }[], error: null })
      : supabase.from("hand_in_pages").select("path").eq("version_id", v.id).order("position"),
    supabase.from("hand_in_pages").select("original_path, original_name").eq("version_id", v.id).not("original_path", "is", null).order("position"),
    supabase.from("hand_in_self_scores").select("points").eq("version_id", root).maybeSingle(),
    v.group_name ? loadGroup(supabase, assignmentId, root, v.group_name as string) : null,
    pdfPath ? pdfFile(supabase, pdfPath) : null,
  ]);
  if (grade.error || marks.error || cell.error || pages.error || word.error || self.error) throw new Error("Could not load this student's work.");

  const paths = (pages.data ?? []).map((p) => p.path as string);
  let pageUrls: string[] = [];
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
    pageUrls = (data ?? []).map((d) => d.signedUrl ?? "").filter(Boolean);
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
    root,
    group,
    version: toVersion(v),
    versions: versions.map(toVersion),
    dueAt: (v.due_at as string | null) ?? null,
    pageCount: v.page_count as number,
    pdfUrl: pdf?.url ?? null,
    pageUrls,
    fileBytes: pdf?.bytes ?? null,
    originals,
    grade: readGrade(grade.data),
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

/** One period the hand-in is assigned to. */
export type GraderPeriod = { assignmentId: string; periodId: string; label: string };

export type GraderItem = {
  activityId: string;
  handIn: GraderSetup["handIn"];
  /** The periods this teacher may grade, by name. */
  periods: GraderPeriod[];
};

/**
 * The hand-in, its rubric and its periods; null when it isn't in this class.
 * Asked for on its own instead of with everything else in the class, so the
 * grader opens as fast in a big class as in a small one.
 */
export async function loadGraderItem(supabase: SupabaseClient, courseId: string, handInId: string): Promise<GraderItem | null> {
  const [placed, item, use, assignments] = await Promise.all([
    supabase.from("activities").select("id").eq("course_id", courseId).eq("hand_in_id", handInId).maybeSingle(),
    supabase.from("hand_ins").select("id, title, points").eq("id", handInId).maybeSingle(),
    supabase.from("hand_in_rubrics").select("rubric_id, rubric, sets_score, show_before, show_total, self_score").eq("hand_in_id", handInId).maybeSingle(),
    supabase.from("hand_in_assignments").select("id, class_id, classes(name, section)").eq("hand_in_id", handInId),
  ]);
  if (placed.error || item.error || use.error || assignments.error) throw new Error("Could not load this hand-in.");
  if (!placed.data || !item.data) return null;
  return {
    activityId: placed.data.id as string,
    handIn: {
      id: item.data.id as string,
      title: item.data.title as string,
      points: Number(item.data.points),
      rubric: readRubricUse(use.data),
    },
    periods: assignments.data
      .map((a) => {
        const period = a.classes as unknown as { name: string; section: string | null } | null;
        return { assignmentId: a.id as string, periodId: a.class_id as string, label: period?.section?.trim() || period?.name || "" };
      })
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  };
}

/** The period's students for the switcher, in name order. */
export async function loadGraderSetup(
  supabase: SupabaseClient,
  handIn: GraderSetup["handIn"],
  { assignmentId, periodId, label: periodLabel }: GraderPeriod,
): Promise<GraderSetup> {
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
  // Groups that handed in together: which version, and whether this student pressed the button.
  const versionIds = active.map((c) => c.version_id as string | null).filter((v) => v !== null);
  const none = { data: [], error: null };
  const [profiles, together] = await Promise.all([
    ids.length ? supabase.from("profiles").select("id, display_name").in("id", ids) : none,
    versionIds.length
      ? supabase.from("hand_in_versions").select("id, group_name, source_version_id").in("id", versionIds).not("group_name", "is", null)
      : none,
  ]);
  if (profiles.error) throw new Error("Could not load student names.");
  if (together.error) throw new Error("Could not load this period's groups.");
  const names = new Map((profiles.data ?? []).map((p) => [p.id as string, (p.display_name as string) || "A student"]));
  const sameAs = new Map((together.data ?? []).map((v) => [v.id as string, { id: ((v.source_version_id ?? v.id) as string), group: v.group_name as string, by: v.source_version_id === null }]));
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
    handIn,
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
export async function loadGraderSetupAll(supabase: SupabaseClient, { handIn, periods }: GraderItem): Promise<GraderSetup> {
  const each = await Promise.all(periods.map((p) => loadGraderSetup(supabase, handIn, p)));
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
