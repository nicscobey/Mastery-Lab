import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { cleanStart, FIRST_START, readRubric, type Rubric, type RubricStart } from "@/lib/rubric";
import { createClient } from "@/lib/supabase/server";

// A class's rubrics (docs/rubrics-design.md), read as the signed-in teacher:
// row security gives only their own, and shared_rubrics() what others shared.

export type SharedWith = "none" | "school" | "some";
/** What a rubric is on. `href` is worked out on the page. */
export type RubricUseRow = { kind: "handin" | "question"; id: string; title: string; fixed: boolean };
export type LibraryRubric = {
  id: string;
  courseId: string;
  rubric: Rubric;
  shared: SharedWith;
  /** The chosen teachers. */
  teachers: string[];
  copiedFrom: string | null;
  archived: boolean;
  uses: RubricUseRow[];
};
export type SharedRubric = { id: string; rubric: Rubric; teacher: string };
/** `email`: only when more than one teacher at the school has the name. */
export type Teacher = { id: string; name: string; email: string | null };

type Row = { id: string; course_id: string; rubric: unknown; shared: string; copied_from: string | null; archived_at: string | null };
const COLUMNS = "id, course_id, rubric, shared, copied_from, archived_at";
const byName = (a: { rubric: Rubric }, b: { rubric: Rubric }) => a.rubric.name.localeCompare(b.rubric.name, undefined, { numeric: true });

function toLibrary(row: Row, teachers: string[], uses: RubricUseRow[]): LibraryRubric[] {
  const rubric = readRubric(row.rubric);
  if (!rubric) return [];
  return [{ id: row.id, courseId: row.course_id, rubric, shared: row.shared as SharedWith, teachers, copiedFrom: row.copied_from, archived: row.archived_at !== null, uses }];
}

async function usesIn(supabase: Awaited<ReturnType<typeof createClient>>, courseId: string): Promise<Map<string, RubricUseRow[]>> {
  const { data, error } = await supabase.rpc("rubric_uses", { p_course_id: courseId });
  if (error) throw new Error("Could not load what uses these rubrics.");
  const out = new Map<string, RubricUseRow[]>();
  for (const u of (data ?? []) as { rubric_id: string; kind: "handin" | "question"; item_id: string; title: string; fixed: boolean }[]) {
    out.set(u.rubric_id, [...(out.get(u.rubric_id) ?? []), { kind: u.kind, id: u.item_id, title: u.title, fixed: u.fixed }]);
  }
  return out;
}

async function sharedByOthers(supabase: Awaited<ReturnType<typeof createClient>>): Promise<SharedRubric[]> {
  const { data, error } = await supabase.rpc("shared_rubrics");
  if (error) throw new Error("Could not load other teachers' rubrics.");
  return ((data ?? []) as { id: string; rubric: unknown; teacher_name: string | null }[]).flatMap((r) => {
    const rubric = readRubric(r.rubric);
    return rubric ? [{ id: r.id, rubric, teacher: r.teacher_name || "A teacher" }] : [];
  });
}

/** The school's other teachers, by name. */
export async function otherTeachers(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Teacher[]> {
  const { data, error } = await supabase.rpc("other_teachers");
  if (error) throw new Error("Could not load the other teachers.");
  return ((data ?? []) as { id: string; name: string | null; email?: string | null }[]).map((t) => ({ id: t.id, name: t.name || "A teacher", email: t.email ?? null }));
}

const myClasses = async (supabase: Awaited<ReturnType<typeof createClient>>, teacherId: string) => {
  const { data, error } = await supabase.from("courses").select("id, name").eq("teacher_id", teacherId).is("archived_at", null).is("closed_at", null).order("name");
  if (error) throw new Error("Could not load your classes.");
  return (data ?? []) as { id: string; name: string }[];
};

/** Everything the Rubrics page of a class shows. */
export async function getRubricLibrary(teacherId: string, courseId: string): Promise<{ rubrics: LibraryRubric[]; shared: SharedRubric[]; teachers: Teacher[]; classes: { id: string; name: string }[] }> {
  await io();
  const supabase = await createClient();
  const [rows, shares, uses, shared, teachers, classes] = await Promise.all([
    supabase.from("rubrics").select(COLUMNS).eq("course_id", courseId),
    supabase.from("rubric_shares").select("rubric_id, teacher_id").limit(5000),
    usesIn(supabase, courseId),
    sharedByOthers(supabase),
    otherTeachers(supabase),
    myClasses(supabase, teacherId),
  ]);
  if (rows.error || shares.error) throw new Error("Could not load your rubrics.");
  const chosen = (id: string) => (shares.data ?? []).filter((s) => s.rubric_id === id).map((s) => s.teacher_id as string);
  return { rubrics: ((rows.data ?? []) as Row[]).flatMap((r) => toLibrary(r, chosen(r.id), uses.get(r.id) ?? [])).sort(byName), shared, teachers, classes };
}

/** One of the teacher's rubrics in this class, with what sharing it needs. */
export async function getRubricPage(teacherId: string, courseId: string, rubricId: string): Promise<{ rubric: LibraryRubric; teachers: Teacher[]; classes: { id: string; name: string }[] } | null> {
  if (!isUuid(rubricId)) return null;
  await io();
  const supabase = await createClient();
  const [row, shares, uses, teachers, classes] = await Promise.all([
    supabase.from("rubrics").select(COLUMNS).eq("id", rubricId).eq("course_id", courseId).maybeSingle(),
    supabase.from("rubric_shares").select("teacher_id").eq("rubric_id", rubricId),
    usesIn(supabase, courseId),
    otherTeachers(supabase),
    myClasses(supabase, teacherId),
  ]);
  if (row.error || shares.error) throw new Error("Could not load this rubric.");
  const [rubric] = row.data ? toLibrary(row.data as Row, (shares.data ?? []).map((s) => s.teacher_id as string), uses.get(rubricId) ?? []) : [];
  return rubric ? { rubric, teachers, classes } : null;
}

/** For printing: one of the teacher's rubrics, whichever class it's in. */
export async function getRubricToPrint(rubricId: string): Promise<Rubric | null> {
  if (!isUuid(rubricId)) return null;
  await io();
  const supabase = await createClient();
  const { data } = await supabase.from("rubrics").select("rubric").eq("id", rubricId).maybeSingle();
  return data ? readRubric(data.rubric) : null;
}

export type RubricChoice = { id: string; rubric: Rubric; from: string | null };
export type RubricChoices = { here: RubricChoice[]; classes: RubricChoice[]; teachers: RubricChoice[]; start: RubricStart };

/** What "Pick a rubric" offers: this class's, the teacher's other classes', and other teachers'. */
export async function getRubricChoices(courseId: string): Promise<RubricChoices> {
  await io();
  const supabase = await createClient();
  const [rows, courses, shared, start] = await Promise.all([
    supabase.from("rubrics").select(COLUMNS).is("archived_at", null).limit(2000),
    supabase.from("courses").select("id, name, archived_at"),
    sharedByOthers(supabase),
    getRubricStart(),
  ]);
  if (rows.error || courses.error) throw new Error("Could not load your rubrics.");
  const names = new Map((courses.data ?? []).map((c) => [c.id as string, c.name as string]));
  const mine = ((rows.data ?? []) as Row[]).flatMap((r) => toLibrary(r, [], [])).sort(byName);
  return {
    here: mine.filter((r) => r.courseId === courseId).map((r) => ({ id: r.id, rubric: r.rubric, from: null })),
    classes: mine.filter((r) => r.courseId !== courseId && names.has(r.courseId)).map((r) => ({ id: r.id, rubric: r.rubric, from: names.get(r.courseId)! })),
    teachers: shared.map((r) => ({ id: r.id, rubric: r.rubric, from: r.teacher })),
    start,
  };
}

/** How the teacher's next rubric starts. */
export async function getRubricStart(): Promise<RubricStart> {
  const supabase = await createClient();
  const { data } = await supabase.from("rubric_starts").select("levels, names, range").maybeSingle();
  return data ? cleanStart(data) : FIRST_START;
}
