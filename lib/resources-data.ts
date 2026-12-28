import { filesFor } from "@/lib/content-files-data";
import type { ClassOutline, ClassResource, ClassWork } from "@/lib/class-content";
import { getLab } from "@/lib/labs/registry";
import type { FileMap } from "@/lib/rich-render";
import { createClient } from "@/lib/supabase/server";
import type { CurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { lessonMark } from "@/lib/lessons/kind";

// Resources (docs/resources-design.md §4, R3): what the teacher's page, the
// student's page, and the items a resource shows beside need. Students read
// through RLS (private.can_read_resource: visible, and in one of the class's
// periods), so a draft never reaches them.

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** An item of the class a resource can show beside ("Show it with"). */
export type LinkableItem = { activityId: string; kind: "practice" | "test" | "lab" | "video"; lesson?: true; title: string; unitId: string | null; archived: boolean };

export type TeacherResourcePage = {
  resource: Omit<ClassResource, "text"> & { html: string; updatedAt: string };
  files: FileMap;
  items: LinkableItem[];
};

/** Every item of the class a resource can be shown beside, in unit order. */
export function linkableItems(content: ClassWork): LinkableItem[] {
  const unitOrder = new Map(content.units.map((u, i) => [u.id, i]));
  const all: (LinkableItem & { position: number })[] = [
    ...content.activities.map((a) => ({ activityId: a.activityId, kind: "practice" as const, title: a.title, unitId: a.unitId, archived: a.archived, position: a.position })),
    ...content.tests.map((t) => ({ activityId: t.activityId, kind: "test" as const, title: t.title, unitId: t.unitId, archived: t.archived, position: t.position })),
    ...content.labs.map((l) => ({ activityId: l.activityId, kind: "lab" as const, ...lessonMark(l.labId), title: getLab(l.labId)?.name ?? l.labId, unitId: l.unitId, archived: l.archived, position: l.position })),
    ...content.videos.map((v) => ({ activityId: v.activityId, kind: "video" as const, title: v.title, unitId: v.unitId, archived: v.archived, position: v.position })),
  ];
  const rank = (u: string | null) => (u === null ? Number.MAX_SAFE_INTEGER : (unitOrder.get(u) ?? Number.MAX_SAFE_INTEGER - 1));
  return all
    .sort((a, b) => rank(a.unitId) - rank(b.unitId) || a.position - b.position || a.activityId.localeCompare(b.activityId))
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- position only orders the list
    .map(({ position, ...item }) => item);
}

/** The teacher's page for one resource of this class; null if it isn't one. */
export async function getTeacherResource(content: ClassOutline, resourceId: string): Promise<TeacherResourcePage | null> {
  if (!isUuid(resourceId)) return null;
  const found = content.resources.find((r) => r.resourceId === resourceId);
  if (!found) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("resources").select("body_html, updated_at").eq("id", resourceId).maybeSingle();
  if (error) throw new Error("Could not load this resource.");
  if (!data) return null;
  const html = String(data.body_html ?? "");
  return {
    resource: { ...found, html, updatedAt: String(data.updated_at) },
    files: await filesFor(supabase, html),
    items: linkableItems(content),
  };
}

export type StudentResource = {
  id: string;
  title: string;
  html: string;
  files: FileMap;
  courseId: string;
  courseName: string | null;
  unitTitle: string | null;
  /** The signed-in person is its teacher (the page is then a preview). */
  isTeacher: boolean;
};

/** A resource for whoever is signed in: its teacher, or a student of its class once it's visible; null otherwise. */
export async function getResourceToRead(resourceId: string, user: Pick<CurrentUser, "isTeacher">): Promise<StudentResource | null> {
  if (!isUuid(resourceId)) return null;
  const supabase = await createClient();
  const { data: r, error } = await supabase.from("resources").select("id, title, body_html, visible").eq("id", resourceId).maybeSingle();
  if (error) throw new Error("Could not load this resource.");
  if (!r) return null;
  const { data: a } = await supabase.from("activities").select("course_id, unit_id").eq("resource_id", resourceId).maybeSingle();
  if (!a) return null;
  const isTeacher = user.isTeacher && (await getClassAccess(a.course_id)) !== null;
  // Fail closed: a student only ever reads a visible one (RLS says so too).
  if (!isTeacher && !r.visible) return null;
  const [course, unit] = await Promise.all([
    supabase.from("courses").select("name").eq("id", a.course_id).maybeSingle(),
    a.unit_id ? supabase.from("units").select("title").eq("id", a.unit_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const html = String(r.body_html ?? "");
  return {
    id: r.id as string,
    title: r.title as string,
    html,
    files: await filesFor(supabase, html),
    courseId: a.course_id as string,
    courseName: (course.data?.name as string | undefined) ?? null,
    unitTitle: (unit.data?.title as string | undefined) ?? null,
    isTeacher,
  };
}

export type LinkedResource = { id: string; title: string };

/**
 * The visible resources shown beside these items (activity ids), in the
 * teacher's order. Never throws: an item whose resources can't be read still
 * shows, without them.
 */
export async function linkedResources(supabase: Supabase, activityIds: string[]): Promise<Map<string, LinkedResource[]>> {
  const out = new Map<string, LinkedResource[]>();
  const ids = [...new Set(activityIds.filter(isUuid))];
  if (ids.length === 0) return out;
  const { data: links, error } = await supabase
    .from("resource_links")
    .select("resource_id, activity_id, position")
    .in("activity_id", ids)
    .order("position")
    .limit(1000);
  if (error || !links?.length) return out;
  const { data: rows } = await supabase
    .from("resources")
    .select("id, title")
    .in("id", [...new Set(links.map((l) => l.resource_id as string))])
    .eq("visible", true);
  const title = new Map((rows ?? []).map((r) => [r.id as string, r.title as string]));
  for (const l of links) {
    const t = title.get(l.resource_id as string);
    if (!t) continue;
    const list = out.get(l.activity_id as string) ?? [];
    list.push({ id: l.resource_id as string, title: t });
    out.set(l.activity_id as string, list);
  }
  return out;
}

/** The visible resources shown beside the class item made from this practice, assessment, lab or video (never throws). */
export async function resourcesBeside(
  supabase: Supabase,
  column: "review_id" | "assessment_id" | "video_id" | "id",
  value: string,
): Promise<LinkedResource[]> {
  if (!isUuid(value)) return [];
  const { data } = await supabase.from("activities").select("id").eq(column, value).limit(20);
  const ids = (data ?? []).map((a) => a.id as string);
  const map = await linkedResources(supabase, ids);
  const seen = new Set<string>();
  return ids.flatMap((id) => map.get(id) ?? []).filter((r) => !seen.has(r.id) && seen.add(r.id));
}
