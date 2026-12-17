import { io } from "next/cache";
import type { ClassContent } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";
import type { SkipMode, VideoSource } from "@/lib/videos";

// The teacher's page for one video (docs/unit-videos-design.md): the video
// itself, its periods, and each student's progress. Runs as the signed-in
// teacher, so RLS returns only their own rows. Call after requireTeacher().

export type TeacherVideo = {
  id: string;
  title: string;
  source: VideoSource;
  url: string;
  providerId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  startSeconds: number | null;
  endSeconds: number | null;
  note: string;
  skipMode: SkipMode;
  maxSpeed: number;
  captionsOn: boolean;
  archived: boolean;
};

export type VideoPeriodRow = {
  id: string;
  periodId: string;
  label: string;
  opensAt: string;
  dueAt: string | null;
  archived: boolean;
};

export type VideoStudentRow = {
  studentId: string;
  name: string;
  periodId: string;
  assignmentId: string;
  /** Their own later due time, if the teacher gave one. */
  ownDueAt: string | null;
  status: "not_started" | "in_progress" | "watched";
  furthest: number | null;
  position: number | null;
  lastWatchedAt: string | null;
  completedAt: string | null;
};

export type VideoPage = {
  video: TeacherVideo;
  unitId: string | null;
  activityId: string;
  periods: VideoPeriodRow[];
  students: VideoStudentRow[];
  /** Someone has watched it: Remove gives way to Archive. */
  started: boolean;
};

export async function getVideoPage(content: ClassContent, videoId: string): Promise<VideoPage | null> {
  if (!isUuid(videoId)) return null;
  const placed = content.videos.find((v) => v.videoId === videoId);
  if (!placed) return null;
  await io();
  const supabase = await createClient();
  const [video, assignments] = await Promise.all([
    supabase
      .from("videos")
      .select("id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds, note, skip_mode, max_speed, captions_on, archived_at")
      .eq("id", videoId)
      .maybeSingle(),
    supabase.from("video_assignments").select("id, class_id, opens_at, due_at, archived_at").eq("video_id", videoId),
  ]);
  if (video.error || assignments.error) throw new Error("Could not load this video.");
  const v = video.data;
  if (!v) return null;

  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const periods: VideoPeriodRow[] = (assignments.data ?? [])
    .map((a) => ({
      id: a.id as string,
      periodId: a.class_id as string,
      label: labelFor.get(a.class_id as string) ?? "A period",
      opensAt: a.opens_at as string,
      dueAt: (a.due_at as string | null) ?? null,
      archived: a.archived_at !== null,
    }))
    .sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }));

  const assignmentIds = periods.map((p) => p.id);
  const periodIds = periods.map((p) => p.periodId);
  const [enrollments, progress, own] = await Promise.all([
    periodIds.length
      ? supabase.from("class_enrollments").select("class_id, student_id").eq("status", "active").in("class_id", periodIds).limit(20000)
      : empty(),
    assignmentIds.length
      ? supabase
          .from("video_progress")
          .select("assignment_id, student_id, position_seconds, furthest_seconds, updated_at, completed_at")
          .in("assignment_id", assignmentIds)
          .limit(20000)
      : empty(),
    assignmentIds.length
      ? supabase.from("video_student_settings").select("assignment_id, student_id, due_at").in("assignment_id", assignmentIds).limit(20000)
      : empty(),
  ]);
  if (enrollments.error || progress.error || own.error) throw new Error("Could not load this video's students.");

  const ids = [...new Set([...(enrollments.data ?? []).map((e) => e.student_id as string), ...(progress.data ?? []).map((p) => p.student_id as string)])];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", ids);
    if (error) throw new Error("Could not load student names.");
    for (const p of data ?? []) names.set(p.id as string, (p.display_name as string) || "A student");
  }
  const assignmentFor = new Map(periods.map((p) => [p.periodId, p.id]));
  const progressFor = new Map((progress.data ?? []).map((p) => [`${p.assignment_id}:${p.student_id}`, p]));
  const ownFor = new Map((own.data ?? []).map((o) => [`${o.assignment_id}:${o.student_id}`, (o.due_at as string | null) ?? null]));

  const students: VideoStudentRow[] = (enrollments.data ?? [])
    .map((e) => {
      const assignmentId = assignmentFor.get(e.class_id as string)!;
      const p = progressFor.get(`${assignmentId}:${e.student_id}`);
      return {
        studentId: e.student_id as string,
        name: names.get(e.student_id as string) ?? "A student",
        periodId: e.class_id as string,
        assignmentId,
        ownDueAt: ownFor.get(`${assignmentId}:${e.student_id}`) ?? null,
        status: p ? (p.completed_at ? "watched" : "in_progress") : "not_started",
        furthest: p ? Number(p.furthest_seconds) : null,
        position: p ? Number(p.position_seconds) : null,
        lastWatchedAt: p ? (p.updated_at as string) : null,
        completedAt: p ? ((p.completed_at as string | null) ?? null) : null,
      } satisfies VideoStudentRow;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    video: {
      id: v.id as string,
      title: v.title as string,
      source: v.source as VideoSource,
      url: v.url as string,
      providerId: (v.provider_id as string | null) ?? null,
      thumbnailUrl: (v.thumbnail_url as string | null) ?? null,
      durationSeconds: (v.duration_seconds as number | null) ?? null,
      startSeconds: (v.start_seconds as number | null) ?? null,
      endSeconds: (v.end_seconds as number | null) ?? null,
      note: (v.note as string | null) ?? "",
      skipMode: v.skip_mode as SkipMode,
      maxSpeed: Number(v.max_speed),
      captionsOn: Boolean(v.captions_on),
      archived: v.archived_at !== null,
    },
    unitId: placed.unitId,
    activityId: placed.activityId,
    periods,
    students,
    started: (progress.data ?? []).length > 0,
  };
}

const empty = () => Promise.resolve({ data: [] as never[], error: null });
