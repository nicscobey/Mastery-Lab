"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassFrame, getUnitSkills } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD, TRY_AGAIN } from "@/lib/db-errors";
import { NO_FILTERS } from "@/lib/grade-filters";
import { getClassGrades } from "@/lib/grades-data";
import { moveStudent, type Group, type GroupKind } from "@/lib/groups";
import { getGroups } from "@/lib/groups-data";
import { nextGroupName, placeOthers } from "@/lib/mix-groups";
import { allRows } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { isTime } from "@/lib/who";
import { recentScores } from "@/lib/who-data";

// Changing a class's student groups (docs/some-students-design.md §4). Each
// change is worked out from the groups as they are now and saved only if
// they're still that way, so a student picking a team at the same moment
// keeps it.

export type GroupsResult = { error?: string };
const refresh = (courseId: string) => revalidatePath(`/classes/${courseId}`, "layout");

export type SetInput = { id: string | null; name: string; kind: GroupKind; see: boolean; size: number | null; until: string | null };

/** New groups, or their name, size and last day to pick. */
export async function saveGroupSet(courseId: string, input: SetInput): Promise<GroupsResult & { id?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !input || (input.id !== null && !isUuid(input.id)) || typeof input.name !== "string" || !["tables", "pick", "list"].includes(input.kind)) return { error: RELOAD };
  if (input.kind === "pick" && (!Number.isInteger(input.size) || !isTime(input.until))) return { error: "Choose how many are on a team, and the last day to pick." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_group_set", {
    p_course_id: courseId,
    p_set_id: input.id,
    p_name: input.name.trim().slice(0, 80),
    p_kind: input.kind,
    p_students_see: input.see === true,
    p_max_size: input.kind === "pick" ? input.size : null,
    p_pick_until: input.kind === "pick" ? input.until : null,
  });
  if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
  refresh(courseId);
  return { id: data };
}

export async function deleteGroupSet(courseId: string, setId: string): Promise<GroupsResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(setId)) return { error: RELOAD };
  const { error } = await (await createClient()).rpc("delete_group_set", { p_set_id: setId });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return {};
}

export type GroupEdit =
  /** To a group, a new one, or out of them all (null). */
  | { is: "move"; student: string; to: string | "new" | null }
  | { is: "rename"; group: string; name: string }
  | { is: "add" }
  | { is: "remove"; group: string }
  /** Puts everyone who's in no group in one. */
  | { is: "place" };

const CHANGED = "changed groups just now";
type Client = Awaited<ReturnType<typeof createClient>>;
const membership = (groups: Group[]) => Object.fromEntries(groups.flatMap((g) => g.students.map((id) => [id, g.id])));
const send = (supabase: Client, setId: string, classId: string, groups: Group[], mixed: boolean, was: Record<string, string | null>) =>
  supabase.rpc("save_groups", { p_set_id: setId, p_class_id: classId, p_groups: groups.map(({ id, name, students }) => ({ id, name, students })), p_mixed: mixed, p_was: was });

export async function editGroups(courseId: string, setId: string, classId: string, edit: GroupEdit): Promise<GroupsResult> {
  await requireTeacher();
  if (![courseId, setId, classId].every(isUuid) || !edit) return { error: RELOAD };
  const supabase = await createClient();
  for (let tries = 0; tries < 3; tries += 1) {
    const set = (await getGroups(courseId, classId)).sets.find((s) => s.id === setId);
    if (!set || set.kind === "list") return { error: RELOAD };
    const name = nextGroupName(set.name, set.kind, set.groups.map((g) => g.name));
    let groups = set.groups;
    if (edit.is === "move") {
      if (edit.to === "new") groups = [...groups, { id: null, name, students: [] }];
      const to = edit.to === "new" ? groups.length - 1 : groups.findIndex((g) => g.id === edit.to);
      if (edit.to !== null && to < 0) return { error: RELOAD };
      groups = moveStudent(groups, edit.student, to);
    } else if (edit.is === "rename") {
      groups = groups.map((g) => (g.id === edit.group ? { ...g, name: String(edit.name).trim().slice(0, 80) } : g));
    } else if (edit.is === "add") groups = [...groups, { id: null, name, students: [] }];
    else if (edit.is === "remove") groups = groups.filter((g) => g.id !== edit.group);
    else if (edit.is === "place") {
      const placed = placeOthers(groups.map((g) => g.students), set.left, set.maxSize);
      const names = groups.map((g) => g.name);
      groups = placed.map((students, i) => {
        if (groups[i]) return { ...groups[i], students };
        const made = nextGroupName(set.name, set.kind, names);
        names.push(made);
        return { id: null, name: made, students };
      });
    }
    const { error } = await send(supabase, setId, classId, groups, false, membership(set.groups) as Record<string, string | null>);
    if (!error) {
      refresh(courseId);
      return {};
    }
    if (!error.message.includes(CHANGED)) return { error: explain(error) };
  }
  return { error: TRY_AGAIN };
}

/** Saves mixed-up groups. `was`: the groups they replace, as the teacher saw them. */
export async function saveMixed(courseId: string, setId: string, classId: string, groups: Group[], was: Group[]): Promise<GroupsResult> {
  await requireTeacher();
  const fine = (list: Group[]) => Array.isArray(list) && list.length <= 60 && list.every((g) => g && (g.id === null || isUuid(g.id)) && typeof g.name === "string" && Array.isArray(g.students) && g.students.every(isUuid));
  if (![courseId, setId, classId].every(isUuid) || !fine(groups) || !fine(was)) return { error: RELOAD };
  const { error } = await send(await createClient(), setId, classId, groups, true, membership(was) as Record<string, string | null>);
  if (error) return { error: explain(error) };
  refresh(courseId);
  return {};
}

/** Puts students on a list only the teacher sees, or takes them off. */
export async function changeList(courseId: string, setId: string, classId: string, studentIds: string[], on: boolean): Promise<GroupsResult> {
  await requireTeacher();
  if (![courseId, setId, classId].every(isUuid) || !Array.isArray(studentIds) || studentIds.length === 0 || studentIds.length > 200 || !studentIds.every(isUuid)) return { error: RELOAD };
  const { error } = await (await createClient()).rpc("set_on_list", { p_set_id: setId, p_class_id: classId, p_student_ids: studentIds, p_on: on === true });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return {};
}

export async function keepApart(courseId: string, a: string, b: string, apart: boolean): Promise<GroupsResult> {
  await requireTeacher();
  if (![courseId, a, b].every(isUuid) || a === b) return { error: RELOAD };
  const { error } = await (await createClient()).rpc("set_keep_apart", { p_course_id: courseId, p_student_a: a, p_student_b: b, p_apart: apart === true });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return {};
}

export type MixFacts = {
  /** Where levels can come from. */
  choices: { id: string; label: string }[];
  /** 0 to 1 for each student, by the choice asked for (or the first). */
  levels: Record<string, number>;
  past: [string, string, number][];
};

/** What the Mix up pop-up needs: where levels can come from, the levels, and who has been together. */
export async function getMixFacts(courseId: string, setId: string, classId: string, from: string | null): Promise<MixFacts | { error: string }> {
  if (![courseId, setId, classId].every(isUuid)) return { error: RELOAD };
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const supabase = await createClient();
  const [content, tests, past] = await Promise.all([
    getClassFrame(teacherId, courseId),
    recentScores(supabase, courseId, null),
    allRows(() => supabase.from("student_past_partners").select("student_a, student_b, times").eq("set_id", setId).order("student_a").order("student_b")),
  ]);
  if (!content || past.error) return { error: TRY_AGAIN };
  const unit = content.units.find((u) => u.id === content.course.currentUnitId);
  const skills = unit ? await getUnitSkills(teacherId, courseId, unit.id) : [];
  const choices = [
    ...(unit && skills.length > 0 ? [{ id: "unit", label: `${unit.title} skills` }] : []),
    ...tests.map((t) => ({ id: t.id, label: t.title })),
    { id: "grade", label: "Class grade" },
  ];
  const chosen = choices.find((c) => c.id === from) ?? choices[0];
  const levels: Record<string, number> = {};
  if (chosen.id === "unit") {
    const { data } = await allRows(() =>
      supabase
        .from("student_skill_status")
        .select("student_id, objective_id, status")
        .eq("course_id", courseId)
        .eq("status", "proficient")
        .in("objective_id", skills.map((s) => s.id))
        .order("student_id")
        .order("objective_id"),
    );
    // Nobody left out: a student who hasn't practiced has none yet.
    for (const k of (await getGroups(courseId, classId)).students) levels[k.id] = 0;
    for (const r of data ?? []) if ((r.student_id as string) in levels) levels[r.student_id as string] += 1 / skills.length;
  } else if (chosen.id === "grade") {
    const grades = await getClassGrades(courseId, { period: classId, unit: "all", onlyGraded: true, filters: NO_FILTERS });
    for (const r of grades?.groups.flatMap((g) => g.rows) ?? []) if (r.classGrade !== null) levels[r.studentId] = r.classGrade / 100;
  } else {
    for (const s of tests.find((t) => t.id === chosen.id)!.scores) if (s.score !== null) levels[s.studentId] = s.score / 100;
  }
  return { choices, levels, past: (past.data ?? []).map((p) => [p.student_a as string, p.student_b as string, Number(p.times)]) };
}
