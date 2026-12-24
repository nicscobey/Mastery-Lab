// Item links in rich text (docs/resources-design.md §1): a link to a STEMwise
// item is stored as /go/<kind>/<id>, where id is the item's activity (or the
// unit). Clicking it opens the item for whoever clicked: the teacher's own
// page, or the student's own period's copy. Fails closed: anything that can't
// be read (not theirs, removed from the period, archived) opens nothing.

import "server-only";
import {
  classUnitsPath,
  handInPath,
  labActivityPath,
  practicePath,
  resourcePath,
  studentHandInPath,
  studentResourcePath,
  studentTestPath,
  studentVideoPath,
  testPath,
  videoPath,
} from "@/lib/paths";
import { labPageHref } from "@/lib/labs/registry";
import { ITEM_KINDS } from "@/lib/rich-text-levels";
import type { CurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { createClient } from "@/lib/supabase/server";

export type ItemKind = (typeof ITEM_KINDS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isItemKind = (k: string): k is ItemKind => (ITEM_KINDS as readonly string[]).includes(k);

/** Where an item link goes for this user, or null if it doesn't open for them. */
export async function itemLinkTarget(user: Pick<CurrentUser, "isTeacher">, kind: string, id: string): Promise<string | null> {
  if (!isItemKind(kind) || !UUID.test(id)) return null;
  const supabase = await createClient();
  const teaches = async (courseId: string) => user.isTeacher && (await getClassAccess(courseId)) !== null;

  if (kind === "unit") {
    const { data } = await supabase.from("units").select("course_id").eq("id", id).maybeSingle();
    if (!data) return null;
    return (await teaches(data.course_id)) ? classUnitsPath(data.course_id) : "/";
  }
  const { data: act } = await supabase
    .from("activities")
    .select("id, course_id, kind, review_id, assessment_id, video_id, lab_id, resource_id, hand_in_id, archived_at")
    .eq("id", id)
    .maybeSingle();
  if (!act) return null;
  const want = kind === "assessment" ? "assessment" : kind === "practice" ? "review" : kind;
  if (act.kind !== want) return null;

  if (await teaches(act.course_id)) {
    if (kind === "practice" && act.review_id) return practicePath(act.course_id, act.review_id);
    if (kind === "assessment" && act.assessment_id) return testPath(act.course_id, act.assessment_id);
    if (kind === "video" && act.video_id) return videoPath(act.course_id, act.video_id);
    if (kind === "lab") return labActivityPath(act.course_id, act.id);
    if (kind === "resource" && act.resource_id) return resourcePath(act.course_id, act.resource_id);
    if (kind === "handin" && act.hand_in_id) return handInPath(act.course_id, act.hand_in_id);
    return null;
  }
  if (act.archived_at) return null;

  // A resource opens once it's visible (RLS shows a student no draft).
  if (kind === "resource") {
    if (!act.resource_id) return null;
    const { data } = await supabase.from("resources").select("id").eq("id", act.resource_id).eq("visible", true).maybeSingle();
    return data ? studentResourcePath(data.id) : null;
  }

  // A student: their own period's copy (the views only show their own).
  if (kind === "assessment") {
    const { data } = await supabase.from("my_tests").select("assessment_assignment_id").eq("activity_id", id).limit(1);
    return data?.[0] ? studentTestPath(data[0].assessment_assignment_id) : null;
  }
  if (kind === "video") {
    const { data } = await supabase.from("my_video_assignments").select("video_assignment_id").eq("activity_id", id).limit(1);
    return data?.[0] ? studentVideoPath(data[0].video_assignment_id) : null;
  }
  if (kind === "handin") {
    const { data } = await supabase.from("my_hand_ins").select("hand_in_assignment_id").eq("activity_id", id).limit(1);
    return data?.[0] ? studentHandInPath(data[0].hand_in_assignment_id) : null;
  }
  if (kind === "lab") {
    const { data } = await supabase.from("my_lab_assignments").select("lab_assignment_id, lab_id").eq("activity_id", id).limit(1);
    return data?.[0] ? labPageHref(data[0].lab_id, data[0].lab_assignment_id) : null;
  }
  if (!act.review_id) return null;
  const { data: periods } = await supabase.from("classes").select("id").eq("course_id", act.course_id).is("archived_at", null);
  const periodIds = (periods ?? []).map((p) => p.id);
  if (periodIds.length === 0) return null;
  const { data: mine } = await supabase.from("my_assignments").select("assignment_id, class_id").in("class_id", periodIds);
  const ids = (mine ?? []).map((m) => m.assignment_id);
  if (ids.length === 0) return null;
  const { data: match } = await supabase.from("assignments").select("id").eq("review_id", act.review_id).in("id", ids).limit(1);
  return match?.[0] ? `/assignments/${match[0].id}` : null;
}
