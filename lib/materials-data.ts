import "server-only";
import { boardSections } from "@/lib/board-sections";
import type { ClassAccess } from "@/lib/class-access";
import type { ClassContent, ClassOutline } from "@/lib/class-content";
import { getTeacherPosts } from "@/lib/class-news-data";
import { postState, type TeacherPost } from "@/lib/class-news";
import { plainText, questionText, seenWords, skillWords, type Material } from "@/lib/materials";
import { editClassNewsPath, questionEditPath, rubricPath, skillPath, testPath, videoPath } from "@/lib/paths";
import { readRubric } from "@/lib/rubric";
import { rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { isNoteKind } from "@/lib/unit-notes";
import { shownKind } from "@/lib/lessons/kind";

// Everything in a class for Materials and the Find box (docs/materials-design.md).
// Every query runs as the signed-in teacher, so row security decides. A helper
// gets the work they can open, without skills, questions, rubrics and news.

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Why a thing can't be shown yet, in a few words. */
const MISSING: Partial<Record<Material["kind"], string>> = { test: "No questions yet", video: "Needs its video", notes: "No page for students" };

/** Everything but questions, which there can be thousands of (getClassQuestions). */
export async function getMaterials(content: ClassContent, access: Pick<ClassAccess, "canEdit">, dues: Map<string, string>): Promise<Material[]> {
  const now = new Date();
  const courseId = content.course.id;
  const practiceWith = new Map<string, number>();
  for (const a of content.activities) if (!a.archived) for (const id of a.skillIds) practiceWith.set(id, (practiceWith.get(id) ?? 0) + 1);
  const skillsOf = new Map(content.activities.map((a) => [a.activityId, a.skillIds.length]));
  const label = new Map(content.periods.map((p) => [p.id, p.label]));

  const rows = boardSections(content, now, {}, dues, { ways: await getSubmitWays() }).flatMap((s): Material[] => [
    ...s.activities.map((a): Material => {
      const flagged = a.kind === "resource" || isNoteKind(a.kind);
      const mark = content.marks[a.activityId];
      const only = a.visibility.only && a.shownTo.length === 1 ? (label.get(a.shownTo[0]) ?? a.visibility.only) : a.visibility.only;
      return {
        id: a.activityId,
        refId: a.refId,
        kind: shownKind(a),
        title: a.title,
        href: a.href || null,
        outside: a.kind === "link",
        unitId: s.id,
        takesUnit: true,
        ...seenWords({
          archived: a.archived,
          notFinished: mark?.notFinished ?? false,
          missing: a.blocked.length === 0 ? null : (MISSING[a.kind] ?? (skillsOf.get(a.activityId) === 0 ? "No skills yet" : "A skill needs more questions")),
          visibility: { ...a.visibility, only },
          assigned: !flagged,
          unit: s.id === null ? null : { title: s.title, visibility: s.visibility, showsAt: s.showsAt },
        }),
        due: a.due && { at: a.due.dueAt, varies: a.due.varies, past: a.due.past, closes: a.closes === true },
        submitBy: a.submitBy,
        changedAt: mark?.changedAt ?? now.toISOString(),
        inside: a.kind === "resource" || a.kind === "text" || a.kind === "link" || a.kind === "file" ? (a.searchText ?? null) : null,
        ...(a.notes?.made && { made: true as const }),
        ...(a.kind === "text" && { html: a.note?.html ?? "" }),
        showing: { shownTo: a.shownTo, visibility: a.visibility, immediate: a.immediate, flagged, blocked: a.blocked, canvasDue: a.canvasDue ?? null },
        canArchive: !flagged && access.canEdit,
      };
    }),
  ]);
  if (!access.canEdit) return rows;

  const skills = content.skills.map((k): Material => ({
    id: k.id,
    refId: k.id,
    kind: "skill",
    title: k.title,
    href: skillPath(courseId, k.id),
    outside: false,
    unitId: k.unitId,
    takesUnit: true,
    ...skillWords({ archived: k.archived, active: k.activeQuestions, needed: Math.max(0, 10 - k.activeQuestions), practices: practiceWith.get(k.id) ?? 0, held: k.heldQuestions }),
    due: null,
    changedAt: k.changedAt,
    inside: [k.code, k.description].filter(Boolean).join(" ") || null,
    showing: null,
    // From another class: archived there.
    canArchive: k.home,
  }));
  const [rubrics, posts] = await Promise.all([rubricRows(courseId), getTeacherPosts()]);
  return [...rows, ...skills, ...rubrics, ...posts.posts.flatMap((p) => newsRow(p, content, now))];
}

async function rubricRows(courseId: string): Promise<Material[]> {
  const supabase = await createClient();
  const [rows, uses] = await Promise.all([
    supabase.from("rubrics").select("id, rubric, archived_at, updated_at").eq("course_id", courseId),
    supabase.rpc("rubric_uses", { p_course_id: courseId }),
  ]);
  if (rows.error || uses.error) throw new Error("Could not load this class's rubrics.");
  const used = (uses.data ?? []) as { rubric_id: string; kind: "handin" | "question" }[];
  return (rows.data ?? []).flatMap((r): Material[] => {
    const rubric = readRubric(r.rubric);
    if (!rubric) return [];
    const on = (kind: "handin" | "question") => used.filter((u) => u.rubric_id === r.id && u.kind === kind).length;
    const parts = [on("handin") > 0 && count(on("handin"), "hand-in"), on("question") > 0 && count(on("question"), "question")].filter(Boolean);
    const archived = r.archived_at !== null;
    return [{
      id: r.id,
      refId: r.id,
      kind: "rubric",
      title: rubric.name,
      href: rubricPath(courseId, r.id),
      outside: false,
      unitId: null,
      takesUnit: false,
      state: archived ? "archived" : "used",
      words: archived ? "Archived" : parts.length ? `With ${parts.join(" and ")}` : "Not used yet",
      from: null,
      note: null,
      marked: false,
      due: null,
      changedAt: r.updated_at,
      inside: rubric.rows.map((x) => `${x.title} ${x.desc}`).join(" "),
      showing: null,
      canArchive: true,
    }];
  });
}

function newsRow(p: TeacherPost, content: ClassContent, now: Date): Material[] {
  const mine = p.periods.filter((x) => x.courseId === content.course.id);
  if (mine.length === 0) return [];
  const open = content.periods.filter((x) => !x.archived).length;
  const only = mine.length < open ? (mine.length === 1 ? `Only ${mine[0].period}` : `Only ${mine.length} periods`) : null;
  const state = postState(p, now.getTime());
  const says: Pick<Material, "state" | "words" | "from" | "note"> =
    state === "draft"
      ? { state: "unfinished", words: "Not finished", from: null, note: "Saved as a draft" }
      : state === "scheduled"
        ? { state: "scheduled", words: "From", from: p.appearsAt, note: only }
        : state === "showing"
          ? { state: "shown", words: only ?? "Yes", from: null, note: null }
          : { state: "used", words: "Earlier news", from: null, note: null };
  return [{
    id: p.id,
    refId: p.id,
    kind: "news",
    title: p.title,
    href: editClassNewsPath(p.id),
    outside: false,
    unitId: null,
    takesUnit: false,
    ...says,
    marked: false,
    due: null,
    changedAt: p.updatedAt,
    inside: plainText(p.html),
    showing: null,
    canArchive: false,
  }];
}

/** Every question in the class: in its skills, and those made on one assessment or video. */
export async function getClassQuestions(content: ClassOutline): Promise<Material[]> {
  const supabase = await createClient();
  const courseId = content.course.id;
  const skills = new Map(content.skills.map((k) => [k.id, k]));
  const tests = new Map(content.tests.map((t) => [t.testId, t]));
  const videos = new Map(content.videos.map((v) => [v.videoId, v]));
  const [inSkills, items, inVideos] = await Promise.all([
    rowsFor(skills.keys(), (ids) => supabase.from("questions").select("id, objective_id, prompt, status, updated_at").in("objective_id", ids).order("id")),
    rowsFor(tests.keys(), (ids) => supabase.from("assessment_items").select("id, assessment_id, question_id").in("assessment_id", ids).not("question_id", "is", null).order("id")),
    rowsFor(videos.keys(), (ids) => supabase.from("video_questions").select("id, video_id, prompt, updated_at").in("video_id", ids).order("id")),
  ]);
  if (inSkills.error !== null || items.error !== null || inVideos.error !== null) throw new Error("Could not load this class's questions.");
  const known = new Set(inSkills.data.map((q) => q.id as string));
  const testOf = new Map(items.data.filter((x) => !known.has(x.question_id)).map((x) => [x.question_id as string, tests.get(x.assessment_id)!]));
  const onTests = await rowsFor(testOf.keys(), (ids) => supabase.from("questions").select("id, prompt, updated_at").in("id", ids).order("id"));
  if (onTests.error !== null) throw new Error("Could not load this class's questions.");

  type Place = { id: string; prompt: string; changedAt: string; href: string; unitId: string | null; in: string; archived: boolean; draft: boolean };
  const row = (q: Place): Material => ({
    id: q.id,
    refId: q.id,
    kind: "question",
    title: questionText(q.prompt),
    href: q.href,
    outside: false,
    unitId: q.unitId,
    takesUnit: true,
    state: q.archived ? "archived" : q.draft ? "unfinished" : "used",
    words: q.archived ? "Archived" : q.draft ? "Not finished" : `In ${q.in}`,
    from: null,
    note: q.archived ? `In ${q.in}` : q.draft ? `A draft in ${q.in}` : null,
    marked: false,
    due: null,
    changedAt: q.changedAt,
    inside: null,
    showing: null,
    canArchive: false,
  });
  return [
    ...inSkills.data.map((q) => {
      const k = skills.get(q.objective_id)!;
      return row({ id: q.id, prompt: q.prompt, changedAt: q.updated_at, href: questionEditPath(courseId, k.id, q.id), unitId: k.unitId, in: k.title, archived: q.status === "archived" || k.archived, draft: q.status === "draft" });
    }),
    ...onTests.data.map((q) => {
      const t = testOf.get(q.id)!;
      return row({ id: q.id, prompt: q.prompt, changedAt: q.updated_at, href: testPath(courseId, t.testId), unitId: t.unitId, in: t.title, archived: t.archived, draft: false });
    }),
    ...inVideos.data.map((q) => {
      const v = videos.get(q.video_id)!;
      return row({ id: q.id, prompt: q.prompt, changedAt: q.updated_at, href: videoPath(courseId, v.videoId), unitId: v.unitId, in: v.title, archived: v.archived, draft: false });
    }),
  ];
}
