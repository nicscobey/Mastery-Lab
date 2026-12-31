import { getTogether } from "@/lib/grading-together-data";
import type { Together } from "@/lib/grading-together";
import { io } from "next/cache";
import type { ClassWork } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { cleanFileTypes, FIRST_FILE_TYPES, type FileType, type Sharpness, type SharpnessChoice } from "@/lib/hand-in/settings";
import { BUCKET } from "@/lib/hand-in/stitch-run";
import { LINK_SECONDS } from "@/lib/student-hand-ins";
import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { plainToRichText } from "@/lib/rich-text";
import { overridden, readRubric, readRubricUse, rowPoints, type RowPoints, type Rubric, type RubricUse } from "@/lib/rubric";
import { submitChoiceOf, type PaperState, type SubmitChoice } from "@/lib/submit-by";
import { createClient } from "@/lib/supabase/server";

// The teacher's page for one hand-in (docs/hand-in-grader-calendar-design.md):
// the item, its periods, and each student's latest version. Runs as the
// signed-in teacher, so row security returns only their own rows. Call after
// requireTeacher().

export type TeacherHandIn = {
  id: string;
  title: string;
  /** The instructions as rich text (the old plain text turned into paragraphs if never edited in the editor). */
  instructionsHtml: string;
  instructionsFiles: FileMap;
  points: number;
  rubric: RubricUse | null;
  sharpness: SharpnessChoice;
  /** The class's setting, for "Class setting (Normal)". */
  classSharpness: Sharpness;
  /** What students can hand in, and what the class starts new hand-ins with. */
  fileTypes: FileType[];
  classFileTypes: FileType[];
  /** How students submit it, and where a paper goes. */
  submitBy: SubmitChoice;
  submitNote: string;
  /** The tables or teams that hand in together; null: each student hands in their own. */
  groupSetId: string | null;
  /** The class's tables and teams, to choose from. */
  groupSets: { id: string; name: string }[];
  archived: boolean;
  /** "When do students see scores?": "class" follows the class's setting for tests. */
  resultsRelease: ResultsReleaseChoice;
  /** The class's setting, for "Class setting (…)". */
  classRelease: HandInRelease;
};

export type HandInRelease = "on_grade" | "after_close" | "manual";
export type ResultsReleaseChoice = "class" | HandInRelease;

export type HandInPeriodRow = {
  id: string;
  periodId: string;
  label: string;
  opensAt: string;
  dueAt: string | null;
  closesAt: string | null;
  archived: boolean;
  /** "Show scores now" was used for this period. */
  resultsReleasedAt: string | null;
  /** The teacher hid the scores: nobody sees one until they're shared again. */
  resultsHidden: boolean;
};

export type HandInStudentRow = {
  studentId: string;
  name: string;
  /** The group it was handed in for; before that, the group they're in. */
  group: string | null;
  periodId: string;
  assignmentId: string;
  /** Their own later due time, if the teacher gave one. */
  ownDueAt: string | null;
  effectiveDueAt: string | null;
  status: "handed_in" | "late" | "missing" | "not_yet" | "excused";
  /** On paper: checked in, marked missing, or neither yet. */
  paper: PaperState;
  version: number | null;
  pageCount: number | null;
  handedInAt: string | null;
  stitch: "pending" | "done" | "failed" | null;
  versionId: string | null;
  /** A signed link to the PDF (an hour), once it's made. */
  pdfUrl: string | null;
  /** Until then: links to the pages' photos, in order. */
  pageUrls: string[];
  /** The score that counts (the newest graded version's), and whether a newer version waits to be graded. */
  score: number | null;
  /** What it's out of (work keeps its own when the rubric changed later). */
  outOf: number;
  /** Graded, with or without a score. */
  graded: boolean;
  toGrade: boolean;
  /** Who scored it. */
  scoredBy: string | null;
  /** How each row went, once graded with a rubric. */
  rows: { rubric: Rubric; points: RowPoints; /** What the rubric gave, when the teacher made the final score something else. */ gave: number | null } | null;
};

export type HandInPage = {
  handIn: TeacherHandIn;
  unitId: string | null;
  activityId: string;
  periods: HandInPeriodRow[];
  students: HandInStudentRow[];
  /** More than one person grades this class. */
  together: Together | null;
  /** Someone has added a page, or a paper is checked in: Remove gives way to Archive. */
  started: boolean;
};

export async function getHandInPage(content: ClassWork, handInId: string): Promise<HandInPage | null> {
  if (!isUuid(handInId)) return null;
  const placed = content.handIns.find((h) => h.handInId === handInId);
  if (!placed) return null;
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const periodIds = placed.assignments.map((a) => a.periodId);
  const assignmentIds = placed.assignments.map((a) => a.id);
  const [item, course, cells, own, anyPage, scores, released, defaults, use, together, sets, typed] = await Promise.all([
    supabase.from("hand_ins").select("id, title, instructions, instructions_html, points, photo_sharpness, file_types, submit_by, submit_note, results_release, archived_at, group_set_id").eq("id", handInId).maybeSingle(),
    supabase.from("courses").select("photo_sharpness, hand_in_file_types").eq("id", content.course.id).maybeSingle(),
    assignmentIds.length
      ? supabase
          .from("hand_in_cells")
          .select("hand_in_assignment_id, class_id, student_id, enrollment_status, effective_due_at, version_id, version, handed_in_at, late, page_count, stitch_status, status, paper")
          .eq("hand_in_id", handInId)
          .limit(20000)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabase.from("hand_in_student_settings").select("assignment_id, student_id, due_at").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? everyone.from("hand_in_pages").select("id").in("assignment_id", assignmentIds).limit(1)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabase
          .from("hand_in_gradebook_cells")
          .select("hand_in_assignment_id, student_id, points_earned, points_possible, to_grade")
          .in("hand_in_assignment_id", assignmentIds)
          .limit(20000)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabase.from("hand_in_assignments").select("id, results_released_at, results_hidden_at").in("id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.rpc("course_defaults_of", { p_course_id: content.course.id }),
    supabase.from("hand_in_rubrics").select("rubric_id, rubric, sets_score, show_before, show_total, self_score").eq("hand_in_id", handInId).maybeSingle(),
    getTogether(content.course.id),
    supabase.from("student_group_sets").select("id, name").eq("course_id", content.course.id).neq("kind", "list").order("created_at").order("id"),
    // Typed in Grades: the only score a paper has.
    supabase.from("score_changes").select("student_id, percent").eq("activity_id", placed.activityId).or("kind.eq.set,by_hand.is.true").order("kind").limit(20000),
  ]);
  if (item.error || course.error || cells.error || own.error || anyPage.error || scores.error || released.error || defaults.error || use.error || sets.error || typed.error || !item.data) {
    throw new Error("Could not load this hand-in.");
  }
  const scoreOf = new Map(
    (scores.data ?? []).map((r) => [
      `${r.hand_in_assignment_id}:${r.student_id}`,
      { score: r.points_earned === null ? null : Number(r.points_earned), outOf: Number(r.points_possible), toGrade: r.to_grade === true },
    ]),
  );
  // A score typed for work that came in on paper or was done in class. With files, the grader's score shows, as before.
  const typedFor = new Map((typed.data ?? []).map((t) => [t.student_id as string, Number(t.percent)]));
  const paperScore = (c: { student_id: unknown; version_id: unknown; status: unknown }, outOf: number) => {
    const percent = item.data!.submit_by === "online" || c.version_id || c.status === "excused" ? undefined : typedFor.get(c.student_id as string);
    return percent === undefined ? null : Math.round(percent * outOf) / 100;
  };
  const hiddenIn = new Set((released.data ?? []).filter((r) => r.results_hidden_at !== null).map((r) => r.id as string));
  const releasedAt = new Map((released.data ?? []).map((r) => [r.id as string, (r.results_released_at as string | null) ?? null]));
  const testRelease = ((defaults.data as { assessment?: { results_release?: string } } | null)?.assessment?.results_release ?? "on_submit") as string;
  const classRelease: HandInRelease = testRelease === "after_close" ? "after_close" : testRelease === "manual" ? "manual" : "on_grade";

  const active = (cells.data ?? []).filter((c) => c.enrollment_status === "active" && periodIds.includes(c.class_id as string));
  const ids = [...new Set(active.map((c) => c.student_id as string))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", ids);
    if (error) throw new Error("Could not load student names.");
    for (const p of data ?? []) names.set(p.id as string, (p.display_name as string) || "A student");
  }

  // The latest versions' files: the PDF once made, else the pages' photos.
  const versionIds = active.map((c) => c.version_id as string | null).filter((v): v is string => !!v);
  const [versions, pages, grades, groups] = await Promise.all([
    versionIds.length ? supabase.from("hand_in_versions").select("id, pdf_path, group_name").in("id", versionIds) : Promise.resolve({ data: [], error: null }),
    versionIds.length
      ? supabase.from("hand_in_pages").select("version_id, path, position").in("version_id", versionIds).order("position")
      : Promise.resolve({ data: [], error: null }),
    versionIds.length
      ? supabase.from("hand_in_grades").select("version_id, rubric_points, scored_with, total, own_total, member_total, graded_at, done_by, teacher_id").in("version_id", versionIds)
      : Promise.resolve({ data: [], error: null }),
    item.data.group_set_id
      ? supabase.from("student_groups").select("class_id, name, student_group_members(student_id)").eq("set_id", item.data.group_set_id).order("position")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (versions.error || pages.error || grades.error || groups.error) throw new Error("Could not load this hand-in's files.");
  const pdfFor = new Map((versions.data ?? []).filter((v) => v.pdf_path).map((v) => [v.id as string, v.pdf_path as string]));
  const groupFor = new Map((versions.data ?? []).map((v) => [v.id as string, (v.group_name as string | null) ?? null]));
  const groupNow = new Map(
    ((groups.data ?? []) as { class_id: string; name: string; student_group_members: { student_id: string }[] }[]).flatMap((g) =>
      g.student_group_members.map((m) => [`${g.class_id}:${m.student_id}`, g.name] as const),
    ),
  );
  const unstitched = new Set(versionIds.filter((v) => !pdfFor.has(v)));
  const pageRows = (pages.data ?? []).filter((p) => unstitched.has(p.version_id as string));
  const paths = [...pdfFor.values(), ...pageRows.map((p) => p.path as string)];
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  const rubric = readRubricUse(use.data);
  const gradeOf = new Map((grades.data ?? []).filter((g) => g.graded_at !== null || g.total !== null).map((g) => [g.version_id as string, g]));
  const scoredBy = (versionId: string | null) => {
    const g = versionId ? gradeOf.get(versionId) : undefined;
    return ((g?.done_by ?? g?.teacher_id) as string | undefined) ?? null;
  };
  const rowsOf = (versionId: string | null) => {
    const g = versionId ? gradeOf.get(versionId) : undefined;
    const scored = g?.scored_with ? readRubric((g.scored_with as { rubric?: unknown }).rubric) : (rubric?.rubric ?? null);
    if (!g || !scored) return null;
    const points = rowPoints(scored, g.rubric_points);
    // One student's own score instead of the group's.
    if (g.member_total !== null) return { rubric: scored, points, gave: overridden(scored, points, Number(g.member_total)) };
    return { rubric: scored, points, gave: g.own_total === null || g.total === null ? null : overridden(scored, points, Number(g.total)) };
  };
  const ownDue = new Map((own.data ?? []).map((o) => [`${o.assignment_id}:${o.student_id}`, (o.due_at as string | null) ?? null]));

  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const students: HandInStudentRow[] = active
    .map((c) => {
      const vid = (c.version_id as string | null) ?? null;
      const given = scoreOf.get(`${c.hand_in_assignment_id}:${c.student_id}`);
      const outOf = given?.outOf ?? Number(item.data!.points);
      const score = given?.score ?? paperScore(c, outOf);
      return {
        studentId: c.student_id as string,
        name: names.get(c.student_id as string) ?? "A student",
        group: vid ? (groupFor.get(vid) ?? null) : (groupNow.get(`${c.class_id}:${c.student_id}`) ?? null),
        periodId: c.class_id as string,
        assignmentId: c.hand_in_assignment_id as string,
        ownDueAt: ownDue.get(`${c.hand_in_assignment_id}:${c.student_id}`) ?? null,
        effectiveDueAt: (c.effective_due_at as string | null) ?? null,
        status: c.status as HandInStudentRow["status"],
        paper: (c.paper as PaperState) ?? null,
        version: (c.version as number | null) ?? null,
        pageCount: (c.page_count as number | null) ?? null,
        handedInAt: (c.handed_in_at as string | null) ?? null,
        stitch: (c.stitch_status as HandInStudentRow["stitch"]) ?? null,
        versionId: vid,
        pdfUrl: vid && pdfFor.has(vid) ? (urls.get(pdfFor.get(vid)!) ?? null) : null,
        pageUrls: vid ? pageRows.filter((p) => p.version_id === vid).map((p) => urls.get(p.path as string) ?? "").filter(Boolean) : [],
        score,
        outOf,
        graded: (vid !== null && gradeOf.has(vid)) || score !== null,
        rows: rowsOf(vid),
        scoredBy: scoredBy(vid),
        toGrade: given?.toGrade ?? false,
      };
    })
    .sort((a, b) => (labelFor.get(a.periodId) ?? "").localeCompare(labelFor.get(b.periodId) ?? "", undefined, { numeric: true }) || (item.data!.group_set_id ? (a.group ?? "\uffff").localeCompare(b.group ?? "\uffff", undefined, { numeric: true }) : 0) || a.name.localeCompare(b.name));

  return {
    handIn: {
      id: item.data.id as string,
      title: item.data.title as string,
      instructionsHtml: (item.data.instructions_html as string | null) ?? plainToRichText(item.data.instructions as string | null),
      instructionsFiles: await filesFor(supabase, item.data.instructions_html as string | null),
      points: Number(item.data.points),
      rubric,
      sharpness: ((item.data.photo_sharpness as Sharpness | null) ?? "class") as SharpnessChoice,
      classSharpness: ((course.data?.photo_sharpness as Sharpness | undefined) ?? "normal") as Sharpness,
      fileTypes: cleanFileTypes(item.data.file_types) ?? FIRST_FILE_TYPES,
      classFileTypes: cleanFileTypes(course.data?.hand_in_file_types) ?? FIRST_FILE_TYPES,
      submitBy: submitChoiceOf(item.data.submit_by),
      submitNote: (item.data.submit_note as string | null) ?? "",
      groupSetId: (item.data.group_set_id as string | null) ?? null,
      groupSets: (sets.data ?? []).map((s) => ({ id: s.id as string, name: s.name as string })),
      archived: item.data.archived_at !== null,
      resultsRelease: ((item.data.results_release as HandInRelease | null) ?? "class") as ResultsReleaseChoice,
      classRelease,
    },
    unitId: placed.unitId,
    activityId: placed.activityId,
    together,
    periods: placed.assignments
      .map((a) => ({
        id: a.id,
        periodId: a.periodId,
        label: labelFor.get(a.periodId) ?? "",
        opensAt: a.opensAt,
        dueAt: a.dueAt,
        closesAt: a.closesAt,
        archived: a.archived,
        resultsReleasedAt: hiddenIn.has(a.id) ? null : (releasedAt.get(a.id) ?? null),
        resultsHidden: hiddenIn.has(a.id),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    students,
    started: (anyPage.data ?? []).length > 0 || students.some((s) => s.paper === "in"),
  };
}
