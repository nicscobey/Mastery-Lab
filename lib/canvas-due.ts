import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// When a Canvas item was due there (docs/canvas-grade-setup-design.md): fills
// in Due as the teacher assigns it. Only a date still to come is any use.

type Kind = "practice" | "assessment" | "hand_in" | "video";

/** Every item in a class with a Canvas due date still to come: "hand_in:<id>" -> when. */
export async function getCanvasDues(courseId: string): Promise<Map<string, string>> {
  await io();
  const supabase = await createClient();
  const { data } = await supabase
    .from("canvas_links")
    .select("kind, target_id, due_at")
    .eq("course_id", courseId)
    .in("kind", ["practice", "assessment", "hand_in", "video"])
    .gt("due_at", new Date().toISOString());
  // Only a suggestion: without it, Due starts empty.
  return new Map((data ?? []).map((l) => [`${l.kind}:${l.target_id}`, l.due_at as string]));
}

/** One item's. */
export async function getCanvasDue(courseId: string, kind: Kind, id: string): Promise<string | null> {
  await io();
  const supabase = await createClient();
  const { data } = await supabase
    .from("canvas_links")
    .select("due_at")
    .eq("course_id", courseId)
    .eq("kind", kind)
    .eq("target_id", id)
    .gt("due_at", new Date().toISOString())
    .limit(1);
  return (data?.[0]?.due_at as string | undefined) ?? null;
}
