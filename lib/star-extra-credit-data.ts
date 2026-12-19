import { io } from "next/cache";
import { toExtraCreditItem, type ExtraCreditItem } from "@/lib/star-extra-credit";
import { createClient } from "@/lib/supabase/server";

/** A class's extra-credit items for stars, for its teacher (GS3). */
export async function getStarExtraCredit(courseId: string): Promise<ExtraCreditItem[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("star_extra_credit")
    .select("id, unit_id, review_id, category_id, points, star_target, count_after_due, show_before_due, show_target, enabled")
    .eq("course_id", courseId)
    .order("created_at");
  if (error) throw new Error("Could not load this class's extra credit for stars.");
  return (data ?? []).map(toExtraCreditItem);
}

/** Each student's points on each switched-on item: item id -> student id -> points (and stars). */
export async function getStarExtraCreditGrades(courseId: string): Promise<Map<string, Map<string, { stars: number; points: number }>>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("star_extra_credit_grades", { p_course_id: courseId });
  if (error) throw new Error("Could not load the extra credit for stars.");
  const out = new Map<string, Map<string, { stars: number; points: number }>>();
  for (const r of (data ?? []) as { item_id: string; student_id: string; stars: number; points: number }[]) {
    if (!out.has(r.item_id)) out.set(r.item_id, new Map());
    out.get(r.item_id)!.set(r.student_id, { stars: Number(r.stars), points: Number(r.points) });
  }
  return out;
}

export type MyExtraCredit = {
  id: string;
  unitId: string | null;
  reviewId: string | null;
  title: string;
  points: number;
  possible: number;
  stars: number;
  /** Only when the teacher shows it. */
  starTarget: number | null;
};

/** A student's own extra credit they may see; empty if it can't be read (it's extra). */
export async function getMyStarExtraCredit(courseId: string): Promise<MyExtraCredit[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_star_extra_credit", { p_course_id: courseId });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.item_id),
    unitId: (r.unit_id as string | null) ?? null,
    reviewId: (r.review_id as string | null) ?? null,
    title: String(r.title),
    points: Number(r.points),
    possible: Number(r.possible),
    stars: Number(r.stars),
    starTarget: r.star_target === null || r.star_target === undefined ? null : Number(r.star_target),
  }));
}
