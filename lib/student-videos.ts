import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";
import { withVideoPictures } from "@/lib/student-video-pictures";
import { toStudentQuestions, type StudentQuestions } from "@/lib/video-questions";
import type { SkipMode, VideoSource } from "@/lib/videos";

// A student's own videos (docs/unit-videos-design.md, Student), from the
// view my_video_assignments: only open videos in their active periods, with
// their own due time and progress.

export type MyVideo = {
  id: string;
  periodId: string;
  courseId: string;
  activityId: string;
  unitId: string | null;
  position: number;
  videoId: string;
  title: string;
  source: VideoSource;
  url: string;
  providerId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  startSeconds: number | null;
  endSeconds: number | null;
  note: string | null;
  skipMode: SkipMode;
  maxSpeed: number;
  captionsOn: boolean;
  opensAt: string;
  dueAt: string | null;
  classDueAt: string | null;
  positionSeconds: number | null;
  furthestSeconds: number | null;
  lastWatchedAt: string | null;
  completedAt: string | null;
  status: "not_started" | "in_progress" | "watched";
  /** V2: questions on the timeline. */
  questionsTotal: number;
  questionsDone: number;
  pointsPossible: number;
  pointsEarned: number;
  /** Every question answered (right, out of tries, or written). */
  finishedAt: string | null;
  /** Has a graded question: counts toward the grade. */
  graded: boolean;
  /** "Homework", for "Counts toward Homework". */
  categoryName: string | null;
  /** V3: the teacher excused it (for them, or for everyone who hadn't finished). */
  excused: boolean;
  /** V3: a player couldn't play it; the teacher has been told. */
  problem: boolean;
};

export const MY_VIDEO_COLUMNS =
  "video_assignment_id, class_id, course_id, activity_id, unit_id, activity_position, video_id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds, note, skip_mode, max_speed, captions_on, opens_at, class_due_at, effective_due_at, position_seconds, furthest_seconds, last_watched_at, completed_at, status, questions_total, questions_done, points_possible, points_earned, finished_at, graded, category_name, excused, problem";

export function toMyVideo(r: Record<string, unknown>): MyVideo {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: r.video_assignment_id as string,
    periodId: r.class_id as string,
    courseId: r.course_id as string,
    activityId: r.activity_id as string,
    unitId: (r.unit_id as string | null) ?? null,
    position: Number(r.activity_position),
    videoId: r.video_id as string,
    title: r.title as string,
    source: r.source as VideoSource,
    url: r.url as string,
    providerId: (r.provider_id as string | null) ?? null,
    thumbnailUrl: (r.thumbnail_url as string | null) ?? null,
    durationSeconds: num(r.duration_seconds),
    startSeconds: num(r.start_seconds),
    endSeconds: num(r.end_seconds),
    note: (r.note as string | null) ?? null,
    skipMode: r.skip_mode as SkipMode,
    maxSpeed: Number(r.max_speed),
    captionsOn: Boolean(r.captions_on),
    opensAt: r.opens_at as string,
    dueAt: (r.effective_due_at as string | null) ?? null,
    classDueAt: (r.class_due_at as string | null) ?? null,
    positionSeconds: num(r.position_seconds),
    furthestSeconds: num(r.furthest_seconds),
    lastWatchedAt: (r.last_watched_at as string | null) ?? null,
    completedAt: (r.completed_at as string | null) ?? null,
    status: r.status as MyVideo["status"],
    questionsTotal: Number(r.questions_total ?? 0),
    questionsDone: Number(r.questions_done ?? 0),
    pointsPossible: Number(r.points_possible ?? 0),
    pointsEarned: Number(r.points_earned ?? 0),
    finishedAt: (r.finished_at as string | null) ?? null,
    graded: r.graded === true,
    categoryName: (r.category_name as string | null) ?? null,
    excused: r.excused === true,
    problem: r.problem === true,
  };
}

/** One of the student's open videos, or null (not theirs, not open, archived). */
export async function getMyVideo(periodVideoId: string): Promise<MyVideo | null> {
  if (!isUuid(periodVideoId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("my_video_assignments").select(MY_VIDEO_COLUMNS).eq("video_assignment_id", periodVideoId).maybeSingle();
  if (error) throw new Error("Could not load this video.");
  return data ? toMyVideo(data as Record<string, unknown>) : null;
}

/** The student's questions on one of their videos, their tries, and their score. */
export async function getMyVideoQuestions(periodVideoId: string): Promise<StudentQuestions | null> {
  if (!isUuid(periodVideoId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_video_questions", { p_assignment_id: periodVideoId });
  if (error) {
    if (error.code === "42501") return null;
    throw new Error("Could not load this video's questions.");
  }
  const questions = toStudentQuestions(data as Record<string, unknown>);
  await withVideoPictures(supabase, questions.questions);
  return questions;
}

/** For a teacher who opens a student's link: their own page for that video, if it's theirs. */
export async function teacherVideoFor(periodVideoId: string): Promise<{ courseId: string; videoId: string } | null> {
  if (!isUuid(periodVideoId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("video_assignments").select("video_id").eq("id", periodVideoId).maybeSingle();
  if (!data) return null;
  const { data: act } = await supabase.from("activities").select("course_id").eq("video_id", data.video_id).maybeSingle();
  return act ? { courseId: act.course_id as string, videoId: data.video_id as string } : null;
}
