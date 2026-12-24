import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import type { WorkKind } from "@/lib/unassign-actions";
import { byLastName, EVERYONE, groupDates, type Kid, type OtherDates, type Who, type WhoData, type WhoPick } from "@/lib/who";

// What "Who gets it" needs on a piece of work's page (docs/some-students-design.md
// §6): each period's students, the quick ways to choose some of them, and who
// gets it now where it's assigned. Runs as the signed-in teacher; the database
// leaves the Test student out.

/** The dates a student can have of their own, by kind of work: where the due time is kept. */
const OWN_DUE = {
  practice: { table: "assignment_student_deadlines", id: "assignment_id" },
  lab: { table: "lab_student_deadlines", id: "lab_assignment_id" },
  video: { table: "video_student_settings", id: "assignment_id" },
  handin: { table: "hand_in_student_settings", id: "assignment_id" },
} as const;

export async function getWho(courseId: string, kind: WorkKind, itemId: string | null, assignmentIds: string[]): Promise<WhoData> {
  const supabase = await createClient();
  const { data: periods, error } = await supabase.from("classes").select("id").eq("course_id", courseId).is("archived_at", null);
  if (error) throw new Error("Could not load the class's students.");
  const ids = (periods ?? []).map((p) => p.id as string);
  if (ids.length === 0) return { periods: {}, assigned: {} };
  const [enrolled, sets, groups, members, tests, assigned] = await Promise.all([
    allRows(() =>
      supabase.from("class_enrollments").select("class_id, student_id").in("class_id", ids).eq("status", "active").order("student_id").order("class_id"),
    ),
    supabase.from("student_group_sets").select("id, name, kind").eq("course_id", courseId).order("created_at").order("id"),
    supabase.from("student_groups").select("id, set_id, class_id, name, position").in("class_id", ids).order("position").order("id"),
    allRows(() => supabase.from("student_group_members").select("group_id, student_id").in("class_id", ids).order("group_id").order("student_id")),
    recentTests(supabase, courseId, itemId),
    assignedWho(supabase, kind, assignmentIds),
  ]);
  if (!enrolled.data || sets.error || groups.error || !members.data) throw new Error("Could not load the class's students.");

  const names = await studentNames([...new Set(enrolled.data.map((e) => e.student_id as string))]);
  const inGroup = new Map<string, string[]>();
  for (const m of members.data) inGroup.set(m.group_id as string, [...(inGroup.get(m.group_id as string) ?? []), m.student_id as string]);
  const out: WhoData = { periods: {}, assigned: {} };
  for (const id of ids) {
    const kids: Kid[] = enrolled.data
      .filter((e) => e.class_id === id)
      .map((e) => ({ id: e.student_id as string, name: names.get(e.student_id as string) ?? "A student" }))
      .sort(byLastName);
    const here = new Set(kids.map((k) => k.id));
    const only = (list: string[]) => list.filter((x) => here.has(x));
    const picks: WhoPick[] = [];
    for (const kindNow of ["list", "score", "group"] as const) {
      if (kindNow === "score") {
        picks.push(...tests.map((t) => ({ ...t, ids: only(t.ids) })));
        continue;
      }
      for (const s of sets.data ?? []) {
        if ((s.kind === "list") !== (kindNow === "list")) continue;
        for (const g of (groups.data ?? []).filter((x) => x.set_id === s.id && x.class_id === id)) {
          picks.push({
            key: g.id as string,
            label: kindNow === "list" ? (s.name as string) : `${s.name}: ${g.name}`,
            kind: kindNow,
            groupId: g.id as string,
            ids: only(inGroup.get(g.id as string) ?? []),
          });
        }
      }
    }
    out.periods[id] = { students: kids, picks: picks.filter((p) => p.ids.length > 0) };
  }
  for (const [id, a] of Object.entries(assigned)) {
    const kids = out.periods[a.classId ?? ""]?.students;
    if (!kids) {
      out.assigned[id] = { who: EVERYONE, dates: a.dates };
      continue;
    }
    const without = kids.filter((k) => a.not.has(k.id)).map((k) => k.id);
    const who: Who =
      a.mode === "only"
        ? { mode: "only", ids: kids.filter((k) => !a.not.has(k.id)).map((k) => k.id), groupId: a.groupId }
        : without.length > 0
          ? { mode: "except", ids: without, groupId: null }
          : EVERYONE;
    const here = new Set(kids.map((k) => k.id));
    out.assigned[id] = { who, dates: a.dates.map((d) => ({ ...d, ids: d.ids.filter((x) => here.has(x) && !a.not.has(x)) })).filter((d) => d.ids.length > 0) };
  }
  return out;
}

type Client = Awaited<ReturnType<typeof createClient>>;

async function studentNames(ids: string[]): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data, error } = await rowsFor(ids, (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id"));
  if (error || !data) throw new Error("Could not load the class's students.");
  return new Map(data.map((p) => [p.id as string, p.display_name as string]));
}

/** The class's three newest quizzes and tests that are past due, with each student's score as Grades counts it (a typed one wins). */
export async function recentScores(supabase: Client, courseId: string, except: string | null): Promise<{ id: string; title: string; scores: { studentId: string; score: number | null; missed: boolean }[] }[]> {
  let latest = supabase
    .from("assessment_assignments")
    .select("assessment_id, closes_at, assessments!inner(title), classes!inner(course_id)")
    .eq("classes.course_id", courseId)
    .is("archived_at", null)
    .lt("closes_at", new Date().toISOString())
    .order("closes_at", { ascending: false })
    .limit(30);
  if (except) latest = latest.neq("assessment_id", except);
  const { data } = await latest;
  const tests = [...new Map((data ?? []).map((t) => [t.assessment_id as string, (t.assessments as unknown as { title: string }).title])).entries()].slice(0, 3);
  if (tests.length === 0) return [];
  const { data: cells } = await allRows(() =>
    supabase
      .from("test_gradebook_cells")
      .select("assessment_id, activity_id, assessment_assignment_id, student_id, status, score_percent")
      .in("assessment_id", tests.map(([id]) => id))
      .eq("live", true)
      .eq("enrollment_status", "active")
      .order("assessment_assignment_id")
      .order("student_id"),
  );
  const activities = [...new Set((cells ?? []).map((c) => c.activity_id as string))];
  const { data: typed } = await allRows(() =>
    supabase.from("score_changes").select("activity_id, student_id, percent").eq("kind", "set").in("activity_id", activities).order("activity_id").order("student_id"),
  );
  const typedAt = new Map((typed ?? []).map((t) => [`${t.activity_id}:${t.student_id}`, Number(t.percent)]));
  return tests.map(([id, title]) => ({
    id,
    title,
    scores: (cells ?? [])
      .filter((c) => c.assessment_id === id)
      .map((c) => {
        const score = typedAt.get(`${c.activity_id}:${c.student_id}`) ?? (c.status === "submitted" && c.score_percent !== null ? Number(c.score_percent) : null);
        return { studentId: c.student_id as string, score, missed: c.status === "missing" && score === null };
      }),
  }));
}

/** Who missed each of them, and who scored below 70%. */
async function recentTests(supabase: Client, courseId: string, itemId: string | null): Promise<WhoPick[]> {
  return (await recentScores(supabase, courseId, itemId)).flatMap(({ id, title, scores }) => [
    { key: `missed-${id}`, label: `Missed ${title}`, kind: "score" as const, groupId: null, ids: scores.filter((x) => x.missed).map((x) => x.studentId) },
    { key: `low-${id}`, label: `Below 70% on ${title}`, kind: "score" as const, groupId: null, ids: scores.filter((x) => x.score !== null && x.score < 70).map((x) => x.studentId) },
  ]);
}

type Assigned = Record<string, { classId: string | null; mode: "all" | "except" | "only"; groupId: string | null; not: Set<string>; dates: OtherDates[] }>;

async function assignedWho(supabase: Client, kind: WorkKind, ids: string[]): Promise<Assigned> {
  const out: Assigned = {};
  if (ids.length === 0) return out;
  const none = Promise.resolve({ data: [] as Record<string, unknown>[], error: null });
  const [recipients, not, own, due] = await Promise.all([
    supabase.from("work_recipients").select("assignment_id, class_id, mode, group_id").in("assignment_id", ids),
    allRows(() => supabase.from("work_not_given").select("assignment_id, student_id, class_id").in("assignment_id", ids).order("assignment_id").order("student_id")),
    supabase.from("work_student_dates").select("assignment_id, student_id, class_id, opens_at, locks_at").in("assignment_id", ids),
    kind === "test"
      ? supabase.from("assessment_student_settings").select("assignment_id, student_id, class_id, opens_at, closes_at, due_at").in("assignment_id", ids).not("closes_at", "is", null)
      : kind in OWN_DUE
        ? supabase.from(OWN_DUE[kind].table).select(`assignment_id:${OWN_DUE[kind].id}, student_id, class_id, due_at`).in(OWN_DUE[kind].id, ids).not("due_at", "is", null)
        : none,
  ]);
  if (recipients.error || !not.data || own.error || due.error) throw new Error("Could not load who gets it.");
  const at = (id: string) => (out[id] ??= { classId: null, mode: "all", groupId: null, not: new Set(), dates: [] });
  for (const r of recipients.data ?? []) Object.assign(at(r.assignment_id as string), { classId: r.class_id, mode: r.mode, groupId: r.group_id });
  for (const n of not.data) {
    at(n.assignment_id as string).classId = n.class_id as string;
    at(n.assignment_id as string).not.add(n.student_id as string);
  }
  const dates = new Map<string, { assignment: string; id: string; opensAt: string | null; dueAt: string | null; locksAt: string | null }>();
  const row = (assignment: string, id: string) => {
    const key = `${assignment}:${id}`;
    if (!dates.has(key)) dates.set(key, { assignment, id, opensAt: null, dueAt: null, locksAt: null });
    return dates.get(key)!;
  };
  for (const d of own.data ?? []) {
    at(d.assignment_id as string).classId = d.class_id as string;
    Object.assign(row(d.assignment_id as string, d.student_id as string), { opensAt: d.opens_at, locksAt: d.locks_at });
  }
  for (const raw of due.data ?? []) {
    const d = raw as unknown as { assignment_id: string; student_id: string; class_id: string; due_at: string | null; opens_at?: string | null; closes_at?: string | null };
    at(d.assignment_id).classId = d.class_id;
    Object.assign(
      row(d.assignment_id, d.student_id),
      kind === "test"
        ? { opensAt: d.opens_at ?? null, dueAt: d.due_at ?? d.closes_at ?? null, locksAt: d.due_at && d.closes_at && Date.parse(d.due_at) !== Date.parse(d.closes_at) ? d.closes_at : null }
        : { dueAt: d.due_at },
    );
  }
  for (const [id, a] of Object.entries(out)) a.dates = groupDates([...dates.values()].filter((d) => d.assignment === id));
  return out;
}
