import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import type { Group, GroupKind, GroupsData, GroupSet } from "@/lib/groups";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { byLastName, type Kid } from "@/lib/who";

// One period's groups for the Students tab and the seating list
// (docs/some-students-design.md §4). Runs as the signed-in teacher; call after
// requireTeacher(), inside <Suspense>. The Test student is never in a group.

export async function getGroups(courseId: string, classId: string): Promise<GroupsData> {
  await io();
  const supabase = await createClient();
  const [enrolled, sets, groups, members, apart] = await Promise.all([
    allRows(() => supabase.from("class_enrollments").select("student_id").eq("class_id", classId).eq("status", "active").order("student_id")),
    supabase.from("student_group_sets").select("id, name, kind, students_see, max_size, pick_until").eq("course_id", courseId).order("created_at").order("id"),
    supabase.from("student_groups").select("id, set_id, name").eq("class_id", classId).order("position").order("id"),
    allRows(() => supabase.from("student_group_members").select("group_id, student_id").eq("class_id", classId).order("group_id").order("student_id")),
    supabase.from("student_keep_apart").select("student_a, student_b").eq("course_id", courseId).order("student_a").order("student_b"),
  ]);
  if (!enrolled.data || sets.error || groups.error || !members.data || apart.error) throw new Error("Could not load the groups.");
  const ids = enrolled.data.map((e) => e.student_id as string);
  const { data: names, error } = await rowsFor(ids, (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id"));
  if (error || !names) throw new Error("Could not load the groups.");
  const students: Kid[] = names.map((n) => ({ id: n.id as string, name: n.display_name as string })).sort(byLastName);
  const place = new Map(students.map((k, i) => [k.id, i]));
  return {
    students,
    sets: sets.data.map((s): GroupSet => {
      const mine: Group[] = groups.data
        .filter((g) => g.set_id === s.id)
        .map((g) => ({
          id: g.id as string,
          name: g.name as string,
          students: members.data
            .filter((m) => m.group_id === g.id && place.has(m.student_id as string))
            .map((m) => m.student_id as string)
            .sort((a, b) => place.get(a)! - place.get(b)!),
        }));
      const taken = new Set(mine.flatMap((g) => g.students));
      return {
        id: s.id as string,
        name: s.name as string,
        kind: s.kind as GroupKind,
        studentsSee: s.students_see as boolean,
        maxSize: s.max_size as number | null,
        pickUntil: s.pick_until as string | null,
        groups: mine,
        left: students.filter((k) => !taken.has(k.id)).map((k) => k.id),
      };
    }),
    apart: apart.data.filter((p) => place.has(p.student_a as string) && place.has(p.student_b as string)).map((p) => [p.student_a as string, p.student_b as string].sort((a, b) => place.get(a)! - place.get(b)!) as [string, string]),
  };
}

/** One set in one period, to print. Null if it isn't the teacher's, or there's nothing in it. */
export async function getGroupsToPrint(setId: string, classId: string): Promise<{ set: GroupSet; students: Kid[]; course: string; period: string } | null> {
  if (!isUuid(setId) || !isUuid(classId)) return null;
  const supabase = await createClient();
  const { data: period } = await supabase.from("classes").select("course_id, name, section, courses!inner(name)").eq("id", classId).maybeSingle();
  if (!period) return null;
  const { students, sets } = await getGroups(period.course_id as string, classId);
  const set = sets.find((s) => s.id === setId);
  return set ? { set, students, course: (period.courses as unknown as { name: string }).name, period: (period.section as string | null) ?? (period.name as string) } : null;
}
