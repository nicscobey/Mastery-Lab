import { getSharedClasses } from "@/lib/class-staff-data";
import { cache } from "react";
import { io } from "next/cache";
import type { FamilyPost, ShowsFor, StudentPost, TeacherPost } from "@/lib/class-news";
import { createClient } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The teacher's own posts, newest first, and whether they show who has seen them. */
export const getTeacherPosts = cache(async (): Promise<{ showSeen: boolean; posts: TeacherPost[] }> => {
  await io();
  const supabase = await createClient();
  const [{ data, error }, shared] = await Promise.all([supabase.rpc("teacher_class_posts"), getSharedClasses()]);
  if (error) throw new Error("Could not load your class news.");
  // A helper doesn't post for the class, so its posts aren't theirs to change.
  const helping = new Set(shared.filter((c) => c.role === "helper").map((c) => c.id));
  const r = data as { show_seen: boolean; posts: Row[] };
  return {
    showSeen: r.show_seen === true,
    posts: r.posts.filter((p) => !(p.periods as Row[]).every((x) => helping.has(x.course_id as string))).map((p) => ({
      id: p.id as string,
      title: p.title as string,
      html: (p.body_html as string | null) ?? "",
      appearsAt: (p.appears_at as string | null) ?? null,
      endsAt: (p.ends_at as string | null) ?? null,
      showsFor: p.shows_for as ShowsFor,
      stoppedAt: (p.stopped_at as string | null) ?? null,
      changedAt: (p.changed_at as string | null) ?? null,
      updatedAt: p.updated_at as string,
      showing: p.showing === true,
      periods: (p.periods as Row[]).map((x) => ({ classId: x.class_id as string, courseId: x.course_id as string, course: x.course as string, period: x.period as string })),
      students: (p.students as number | null) ?? null,
      seen: (p.seen as number | null) ?? null,
    })),
  };
});

/** Every post the signed-in student was sent, newest first. */
export const getMyClassNews = cache(async (): Promise<StudentPost[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_class_news");
  if (error) throw new Error("Could not load your class news.");
  return ((data ?? []) as Row[]).map((p) => ({
    id: p.post_id as string,
    title: p.title as string,
    html: (p.body_html as string | null) ?? "",
    appearsAt: p.appears_at as string,
    changedAt: (p.changed_at as string | null) ?? null,
    teacher: p.teacher as string,
    courseIds: (p.course_ids as string[] | null) ?? [],
    course: p.course as string,
    seen: p.seen === true,
    showing: p.showing === true,
  }));
});

/** Class news for every student this person follows. */
export const getFamilyClassNews = cache(async (): Promise<FamilyPost[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("family_class_news");
  if (error) throw new Error("Could not load class news.");
  return ((data ?? []) as Row[]).map((p) => ({
    id: p.post_id as string,
    title: p.title as string,
    html: (p.body_html as string | null) ?? "",
    appearsAt: p.appears_at as string,
    teacher: p.teacher as string,
    course: p.course as string,
    showing: p.showing === true,
    students: (p.students as { id: string; name: string }[]) ?? [],
  }));
});
