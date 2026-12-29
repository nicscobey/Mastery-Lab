import "server-only";
import { getCanvasDues } from "@/lib/canvas-due";
import { getClassAccess, type ClassAccess } from "@/lib/class-access";
import { getClassContent, getClassOutline, type ClassContent } from "@/lib/class-content";
import { getSharedClasses } from "@/lib/class-staff-data";
import { getTeacherCourses } from "@/lib/classes";
import type { FindIndex, FindRow, FindStudent, InsideHit } from "@/lib/find";
import { wordsOf } from "@/lib/find";
import { getLab } from "@/lib/labs/registry";
import { plainText, questionText, shortUnit, type Material, type MaterialKind } from "@/lib/materials";
import { getClassQuestions, getMaterials } from "@/lib/materials-data";
import { editClassNewsPath, handInPath, labActivityPath, notesPath, practicePath, questionEditPath, resourcePath, rubricPath, skillPath, testPath, videoPath } from "@/lib/paths";
import { getTeacherPosts } from "@/lib/class-news-data";
import { readRubric } from "@/lib/rubric";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { unitFilePath } from "@/lib/unit-links";
import { isLesson } from "@/lib/lessons/kind";

// What the Find box looks through (docs/materials-design.md §3). Everything is
// read as the signed-in teacher: row security decides what can be found, and a
// helper finds only what they can open.

type Class = { id: string; name: string; ownerId: string; edits: boolean; archived: boolean; /** Its school year is closed: found, and never changed from here. */ closed: boolean; periods: { id: string; label: string }[] };

/** Every class the teacher has or helps with. */
async function myClasses(userId: string): Promise<Class[]> {
  const [own, shared] = await Promise.all([getTeacherCourses(userId), getSharedClasses()]);
  // The same class comes back every year, so another year's says which.
  const now = schoolYearFor(new Date());
  const named = (c: { name: string; schoolYear: string }) => (c.schoolYear === now ? c.name : `${c.name}, ${formatSchoolYear(c.schoolYear)}`);
  return [
    ...own.filter((c) => !c.handedOver).map((c) => ({ id: c.id, name: named(c), ownerId: userId, edits: true, archived: c.archived, closed: c.closedAt !== null, periods: c.periods.filter((p) => !p.archived) })),
    ...shared.map((c) => ({ id: c.id, name: named(c), ownerId: c.ownerId, edits: c.role !== "helper", archived: c.archived, closed: c.closedAt !== null, periods: c.periods.filter((p) => !p.archived) })),
  ];
}

const placed = (rows: Material[], content: ClassContent): FindRow[] => {
  const units = new Map(content.units.map((u) => [u.id, u.title]));
  return rows.map((m) => ({ ...m, canArchive: m.canArchive && content.course.closedAt === null, courseId: content.course.id, course: content.course.name, unit: m.unitId === null ? null : shortUnit(units.get(m.unitId) ?? "") }));
};

/** What's known as the box opens: everything in this class, the names of things in the others, and students. */
export async function getFindIndex(userId: string, courseId: string | null): Promise<FindIndex | null> {
  const classes = await myClasses(userId);
  if (courseId === null) {
    const [elsewhere, students] = await Promise.all([namesIn(classes), studentsIn(classes.filter((c) => !c.closed), true)]);
    return { here: [], elsewhere, students };
  }
  const access = await getClassAccess(courseId);
  if (!access) return null;
  const [content, dues, elsewhere, students] = await Promise.all([
    getClassContent(access.ownerId, courseId),
    getCanvasDues(courseId),
    namesIn(classes.filter((c) => c.id !== courseId)),
    studentsIn(classes.filter((c) => c.id === courseId), false),
  ]);
  if (!content) return null;
  return { here: placed(await getMaterials(content, access, dues), content), elsewhere, students };
}

/** The class's questions, for Materials. */
export async function getFindQuestions(access: ClassAccess, courseId: string): Promise<Material[] | null> {
  if (!access.canEdit) return [];
  const content = await getClassOutline(access.ownerId, courseId);
  return content && getClassQuestions(content);
}

/** Students in open periods, once in each class. */
async function studentsIn(classes: Class[], sayClass: boolean): Promise<FindStudent[]> {
  const periods = new Map(classes.filter((c) => !c.archived).flatMap((c) => c.periods.map((p) => [p.id, { ...p, course: c }] as const)));
  if (periods.size === 0) return [];
  const supabase = await createClient();
  const enrolled = await rowsFor(periods.keys(), (ids) =>
    supabase.from("class_enrollments").select("class_id, student_id").in("class_id", ids).eq("status", "active").order("class_id").order("student_id"),
  );
  if (enrolled.error !== null) throw new Error("Could not load your students.");
  const names = await rowsFor(enrolled.data.map((e) => e.student_id as string), (ids) => supabase.from("profiles").select("id, display_name").in("id", ids).order("id"));
  if (names.error !== null) throw new Error("Could not load your students.");
  const nameOf = new Map(names.data.map((n) => [n.id as string, n.display_name as string]));
  return enrolled.data
    .filter((e) => nameOf.has(e.student_id))
    .map((e) => {
      const p = periods.get(e.class_id)!;
      return { id: e.student_id as string, name: nameOf.get(e.student_id)!, place: sayClass ? `${p.course.name} · ${p.label}` : p.label, courseId: p.course.id };
    });
}

/** The names of what's in some classes, with no more about each than where it is. */
async function namesIn(classes: Class[]): Promise<FindRow[]> {
  if (classes.length === 0) return [];
  const supabase = await createClient();
  const of = new Map(classes.map((c) => [c.id, c]));
  const editable = classes.filter((c) => c.edits).map((c) => c.id);
  const [units, activities, skills, rubrics, posts] = await Promise.all([
    rowsFor(of.keys(), (ids) => supabase.from("units").select("id, title").in("course_id", ids).order("id")),
    rowsFor(of.keys(), (ids) =>
      supabase
        .from("activities")
        .select(
          "id, course_id, unit_id, kind, lab_id, archived_at, changed_at, reviews(id, title, archived_at), assessments(id, title, archived_at), videos(id, title, archived_at), hand_ins(id, title, archived_at), resources!activities_resource_id_fkey(id, title), unit_notes(id, title, body_text, url)",
        )
        .in("course_id", ids)
        .order("id"),
    ),
    rowsFor(editable, (ids) => supabase.from("learning_objectives").select("id, course_id, unit_id, title, archived_at, changed_at").in("course_id", ids).order("id")),
    rowsFor(editable, (ids) => supabase.from("rubrics").select("id, course_id, rubric, archived_at, updated_at").in("course_id", ids).order("id")),
    getTeacherPosts(),
  ]);
  if (units.error !== null || activities.error !== null || skills.error !== null || rubrics.error !== null) throw new Error("Could not load your classes.");
  const unitName = new Map(units.data.map((u) => [u.id as string, shortUnit(u.title as string)]));
  const row = (x: { id: string; refId?: string; kind: MaterialKind; title: string; href: string | null; courseId: string; unitId?: string | null; takesUnit?: boolean; archived: boolean; changedAt: string }): FindRow => ({
    id: x.id,
    refId: x.refId ?? x.id,
    kind: x.kind,
    title: x.title,
    href: x.href,
    outside: x.kind === "link",
    unitId: x.unitId ?? null,
    takesUnit: x.takesUnit ?? true,
    state: x.archived ? "archived" : "used",
    words: x.archived ? "Archived" : "",
    from: null,
    note: null,
    marked: false,
    due: null,
    changedAt: x.changedAt,
    inside: null,
    showing: null,
    canArchive: x.archived && of.get(x.courseId)!.edits && !of.get(x.courseId)!.closed,
    courseId: x.courseId,
    course: of.get(x.courseId)!.name,
    unit: x.unitId ? (unitName.get(x.unitId) ?? null) : null,
  });
  type One = { id: string; title: string; archived_at?: string | null; body_text?: string | null; url?: string | null };
  const paths: Partial<Record<MaterialKind, (course: string, id: string) => string>> = { practice: practicePath, test: testPath, video: videoPath, handin: handInPath, resource: resourcePath, notes: notesPath };
  return [
    ...activities.data.flatMap((a) => {
      const kind = a.kind as MaterialKind;
      const course = a.course_id as string;
      const rest = { id: a.id as string, kind, courseId: course, unitId: a.unit_id as string | null, changedAt: a.changed_at as string };
      if (kind === "lab") return [row({ ...rest, kind: isLesson(a.lab_id as string) ? "lesson" : "lab", title: getLab(a.lab_id as string)?.name ?? String(a.lab_id), href: labActivityPath(course, a.id), archived: a.archived_at !== null })];
      const one = (a.reviews ?? a.assessments ?? a.videos ?? a.hand_ins ?? a.resources ?? a.unit_notes) as unknown as One | null;
      if (!one) return [];
      const href = kind === "link" ? (one.url ?? null) : kind === "file" ? unitFilePath(one.id) : (paths[kind]?.(course, one.id) ?? null);
      return [row({ ...rest, refId: one.id, title: one.title || questionText(one.body_text ?? "") || "Text", href, archived: Boolean(one.archived_at) })];
    }),
    ...skills.data.map((k) => row({ id: k.id, kind: "skill", title: k.title, href: skillPath(k.course_id, k.id), courseId: k.course_id, unitId: k.unit_id, archived: k.archived_at !== null, changedAt: k.changed_at })),
    ...rubrics.data.flatMap((r) => {
      const rubric = readRubric(r.rubric);
      return rubric ? [row({ id: r.id, kind: "rubric", title: rubric.name, href: rubricPath(r.course_id, r.id), courseId: r.course_id, takesUnit: false, archived: r.archived_at !== null, changedAt: r.updated_at })] : [];
    }),
    ...posts.posts.flatMap((p) => {
      const course = p.periods.find((x) => of.has(x.courseId))?.courseId;
      return course ? [row({ id: p.id, kind: "news", title: p.title, href: editClassNewsPath(p.id), courseId: course, takesUnit: false, archived: false, changedAt: p.updatedAt })] : [];
    }),
  ];
}

// Inside things ------------------------------------------------------------------

/** At most this many from each place. */
const MOST = 40;
const like = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

/**
 * Words inside things: instructions, a resource's text, a skill's questions,
 * answer choices and explanations. `hits` names what they were found in; the
 * box and Materials show only the ones they know. `questions` are the ones
 * whose own words match.
 */
export async function findInside(query: string, courseId: string | null, userId: string): Promise<{ hits: InsideHit[]; questions: FindRow[] }> {
  const words = wordsOf(query).filter((w) => w.length > 1).slice(0, 6);
  if (words.length === 0) return { hits: [], questions: [] };
  const supabase = await createClient();
  const classes = (await myClasses(userId)).filter((c) => courseId === null || c.id === courseId);
  const editable = classes.filter((c) => c.edits);
  if (editable.length === 0) return { hits: [], questions: [] };
  const courses = editable.map((c) => c.id);

  const [acts, skills] = await Promise.all([
    allRows(() =>
      supabase.from("activities").select("id, course_id, unit_id, review_id, assessment_id, video_id, hand_in_id, resource_id, note_id").in("course_id", courses).order("id"),
    ),
    allRows(() => supabase.from("learning_objectives").select("id, course_id, unit_id, title").in("course_id", courses).order("id")),
  ]);
  if (acts.error !== null || skills.error !== null) throw new Error("Could not search.");
  const sharedIn = courseId === null ? { data: [], error: null } : await supabase.from("course_shared_skills").select("objective_id, unit_id, learning_objectives(title)").eq("course_id", courseId);
  if (sharedIn.error) throw new Error("Could not search.");

  // Each word has to be in it; which column holds it is worked out below.
  type Found = Record<string, unknown> & { id: string };
  const search = async (table: string, columns: string[], key = "id"): Promise<Found[]> => {
    const lists = await Promise.all(
      columns.map((column) => {
        let q = supabase.from(table).select([key, ...columns].join(", "));
        for (const w of words) q = q.ilike(column, like(w));
        return q.limit(MOST);
      }),
    );
    const out = new Map<string, Found>();
    for (const l of lists) {
      if (l.error) throw new Error("Could not search.");
      for (const r of (l.data ?? []) as unknown as Record<string, unknown>[]) out.set(String(r[key]), { ...r, id: String(r[key]) });
    }
    return [...out.values()];
  };
  const [reviews, tests, handIns, resources, videos, notes, prompts, choices, explanations] = await Promise.all([
    search("reviews", ["description", "instructions_html"]),
    search("assessments", ["instructions", "instructions_html"]),
    search("hand_ins", ["instructions", "instructions_html"]),
    search("resources", ["body_text"]),
    search("videos", ["note"]),
    search("unit_notes", ["body_text", "url"]),
    search("questions", ["prompt"]),
    search("question_choices", ["body"], "question_id"),
    search("question_answer_keys", ["explanation"], "question_id"),
  ]);

  // A tag's name isn't a word in the text: checked again without the tags.
  const textOf = (r: Found, columns: string[]) => {
    for (const c of columns) {
      const text = r[c] ? plainText(String(r[c])) : "";
      if (text && words.every((w) => text.toLowerCase().includes(w))) return text;
    }
    return null;
  };
  const hits: InsideHit[] = [];
  const inActivity = (rows: Found[], column: "review_id" | "assessment_id" | "hand_in_id" | "resource_id" | "video_id" | "note_id", where: string, columns: string[]) => {
    const at = new Map(acts.data.filter((a) => a[column]).map((a) => [a[column] as string, a.id as string]));
    for (const r of rows) {
      const text = textOf(r, columns);
      if (at.has(r.id) && text) hits.push({ id: at.get(r.id)!, where, text });
    }
  };
  inActivity(reviews, "review_id", "In its instructions:", ["description", "instructions_html"]);
  inActivity(tests, "assessment_id", "In its instructions:", ["instructions", "instructions_html"]);
  inActivity(handIns, "hand_in_id", "In its instructions:", ["instructions", "instructions_html"]);
  inActivity(resources, "resource_id", "In its text:", ["body_text"]);
  inActivity(videos, "video_id", "In its note:", ["note"]);
  inActivity(notes, "note_id", "In it:", ["body_text", "url"]);

  // Questions: found by their own words, their choices or their explanation.
  const about = new Map<string, InsideHit | null>();
  for (const r of prompts) about.set(r.id, null);
  for (const [rows, where, column] of [[choices, "In an answer choice:", "body"], [explanations, "In its explanation:", "explanation"]] as const) {
    for (const r of rows) {
      const text = textOf(r, [column]);
      if (text && !about.has(r.id)) about.set(r.id, { id: r.id, where, text });
    }
  }
  const asked = await rowsFor(about.keys(), (ids) => supabase.from("questions").select("id, objective_id, prompt, status, updated_at").in("id", ids).order("id"));
  if (asked.error !== null) throw new Error("Could not search.");
  const classOf = new Map(editable.map((c) => [c.id, c]));
  const skillOf = new Map(skills.data.map((k) => [k.id as string, { course: k.course_id as string, unit: k.unit_id as string | null, title: k.title as string }]));
  for (const s of sharedIn.data ?? []) {
    skillOf.set(s.objective_id as string, { course: courseId!, unit: s.unit_id as string | null, title: (s.learning_objectives as unknown as { title: string } | null)?.title ?? "a skill" });
  }
  // The rest are on one assessment, in no skill of the class.
  const loose = asked.data.filter((q) => !skillOf.has(q.objective_id)).map((q) => q.id as string);
  const items = await rowsFor(loose, (ids) => supabase.from("assessment_items").select("id, question_id, assessments(id, title)").in("question_id", ids).order("id"));
  if (items.error !== null) throw new Error("Could not search.");
  const testAt = new Map(items.data.map((x) => [x.question_id as string, x.assessments as unknown as { id: string; title: string } | null]));
  const actOfTest = new Map(acts.data.filter((a) => a.assessment_id).map((a) => [a.assessment_id as string, a]));

  const questions = asked.data.flatMap((q): FindRow[] => {
    const k = skillOf.get(q.objective_id);
    const t = k ? null : (testAt.get(q.id) ?? null);
    const act = t ? actOfTest.get(t.id) : undefined;
    const course = classOf.get(k?.course ?? (act?.course_id as string) ?? "");
    if (!course || (!k && !t)) return [];
    const archived = q.status === "archived";
    const inside = about.get(q.id);
    if (inside) hits.push(inside);
    return [{
      id: q.id,
      refId: q.id,
      kind: "question",
      title: questionText(q.prompt),
      href: k ? questionEditPath(course.id, q.objective_id, q.id) : testPath(course.id, t!.id),
      outside: false,
      unitId: k ? k.unit : ((act?.unit_id as string | null) ?? null),
      takesUnit: true,
      state: archived ? "archived" : q.status === "draft" ? "unfinished" : "used",
      words: archived ? "Archived" : q.status === "draft" ? "Not finished" : `In ${k?.title ?? t!.title}`,
      from: null,
      note: null,
      marked: false,
      due: null,
      changedAt: q.updated_at,
      inside: null,
      showing: null,
      canArchive: false,
      courseId: course.id,
      course: course.name,
      unit: null,
    }];
  });
  return { hits, questions };
}
