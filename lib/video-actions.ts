"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { classUnitsPath, videoPath } from "@/lib/paths";
import { safeFetchText } from "@/lib/safe-fetch";
import { createClient } from "@/lib/supabase/server";
import { lookupVideo, type VideoLookup } from "@/lib/video-lookup";
import { parseVideoLink, SPEEDS, type VideoLink } from "@/lib/videos";

// Unit videos (docs/unit-videos-design.md): checking a pasted link, adding a
// video to a unit, its settings (saved as the teacher edits), replacing the
// link, and its periods. Every write is an RPC that checks the video is the
// teacher's (migration 20270105120000).

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type VideoResult = { error?: string; retry?: boolean; ok?: boolean; message?: string };

const invalid: VideoResult = { error: "Something on this page is out of date. Reload the page and try again.", retry: false };

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/** A test run can't reach YouTube or Vimeo: STEMWISE_VIDEO_LOOKUP=off skips the lookup (as if it couldn't be checked). */
const fetchForLookup = (url: string) =>
  process.env.STEMWISE_VIDEO_LOOKUP === "off"
    ? Promise.resolve({ ok: false as const, reason: "off" })
    : safeFetchText(url, { timeoutMs: 6000, maxBytes: 256 * 1024 });

/** "Add video" dialog: what STEMwise can tell about a pasted link. */
export async function checkVideoLink(input: string): Promise<VideoLookup> {
  await requireTeacher();
  if (typeof input !== "string" || input.length > 2000) return { ok: false, error: "That link is too long. Paste the video's address." };
  const parsed = parseVideoLink(input);
  if (!parsed.ok) return parsed;
  return lookupVideo(parsed.link, fetchForLookup);
}

const isSeconds = (v: unknown, min = 0) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= min && v <= 86400);

/** Re-reads a link the dialog sent, so only links STEMwise built are stored. */
function relink(link: VideoLink): VideoLink | null {
  if (!link || typeof link.url !== "string") return null;
  const parsed = parseVideoLink(link.url);
  return parsed.ok && parsed.link.source === link.source ? parsed.link : null;
}

export type NewVideo = {
  link: VideoLink;
  title: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  startSeconds: number | null;
  endSeconds: number | null;
  /** 1-based place in the unit; null = at the end. */
  position: number | null;
};

/** "Add video and open it". */
export async function addVideo(courseId: string, unitId: string | null, video: NewVideo): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || !video) return invalid;
  const link = relink(video.link);
  if (!link) return { error: "That video link can't be used. Paste it again.", retry: false };
  const title = typeof video.title === "string" ? video.title.trim().replace(/\s+/g, " ") : "";
  if (!title) return { error: "Give the video a title students will see.", retry: false };
  if (title.length > 200) return { error: "Keep the title to 200 characters or fewer.", retry: false };
  if (!isSeconds(video.durationSeconds, 1) || !isSeconds(video.startSeconds) || !isSeconds(video.endSeconds, 1)) return invalid;
  if (video.position !== null && (!Number.isInteger(video.position) || video.position < 1)) return invalid;
  const thumb = typeof video.thumbnailUrl === "string" && /^https:\/\/[^\s]+$/.test(video.thumbnailUrl) ? video.thumbnailUrl : null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_video", {
    p_course_id: courseId,
    p_unit_id: unitId,
    p_position: video.position,
    p_source: link.source,
    p_url: link.url,
    p_provider_id: link.providerId,
    p_title: title,
    p_thumbnail_url: thumb,
    p_duration: video.durationSeconds,
    p_start: video.startSeconds,
    p_end: video.endSeconds,
  });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Couldn't add the video. Try again." };
  refresh(courseId);
  redirect(`${videoPath(courseId, data)}?new=1`);
}

/** Any of the video's settings (database keys), checked here first, then by the database. */
export async function saveVideoSettings(courseId: string, videoId: string, settings: Record<string, unknown>): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || !settings || typeof settings !== "object" || Object.keys(settings).length === 0) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "note") {
      if (typeof value !== "string") return invalid;
      if (value.length > 5000) return { error: "Keep the note to 5000 characters or fewer.", retry: false };
      clean.note = value;
    } else if (key === "start_seconds") {
      if (!isSeconds(value)) return { error: "Use a time like 1:30.", retry: false };
      clean[key] = value;
    } else if (key === "end_seconds") {
      if (!isSeconds(value, 1)) return { error: "Use a time like 4:05.", retry: false };
      clean[key] = value;
    } else if (key === "skip_mode") {
      if (value !== "watched" && value !== "free") return invalid;
      clean[key] = value;
    } else if (key === "max_speed") {
      if (!(SPEEDS as readonly number[]).includes(value as number)) return invalid;
      clean[key] = value;
    } else if (key === "captions_on" || key === "show_answer_after" || key === "rewatch_with_answers") {
      if (typeof value !== "boolean") return invalid;
      clean[key] = value;
    } else if (key === "tries_per_question") {
      if (value !== null && value !== 1 && value !== 2 && value !== 3) return invalid;
      clean[key] = value;
    } else if (key === "later_try_credit") {
      if (value !== "full" && value !== "half" && value !== "none") return invalid;
      clean[key] = value;
    } else {
      return invalid;
    }
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_video_settings", { p_video_id: videoId, p_settings: clean });
  if (error) return plain(error);
  if ("title" in clean) revalidatePath(`/classes/${courseId}/units`);
  // Once students have answered, a credit change waits as "Not applied yet":
  // reload the page so the bar at the top shows it.
  if ("later_try_credit" in clean) revalidatePath(`/classes/${courseId}/videos/${videoId}`);
  return { ok: true };
}

/** The length, as the teacher's player reports it (no page refresh). */
export async function saveVideoLength(courseId: string, videoId: string, seconds: number): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || !Number.isFinite(seconds)) return invalid;
  const whole = Math.round(seconds);
  if (whole < 1 || whole > 86400) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_duration", { p_video_id: videoId, p_seconds: whole });
  return error ? plain(error) : { ok: true };
}

/** "Replace the video": a new link for the same item. */
export async function replaceVideo(
  courseId: string,
  videoId: string,
  video: { link: VideoLink; thumbnailUrl: string | null; durationSeconds: number | null },
): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || !video) return invalid;
  const link = relink(video.link);
  if (!link) return { error: "That video link can't be used. Paste it again.", retry: false };
  if (!isSeconds(video.durationSeconds, 1)) return invalid;
  const thumb = typeof video.thumbnailUrl === "string" && /^https:\/\/[^\s]+$/.test(video.thumbnailUrl) ? video.thumbnailUrl : null;
  const supabase = await createClient();
  const { error } = await supabase.rpc("replace_video_link", {
    p_video_id: videoId,
    p_source: link.source,
    p_url: link.url,
    p_provider_id: link.providerId,
    p_thumbnail_url: thumb,
    p_duration: video.durationSeconds,
  });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: "Video replaced" };
}

type FormState = { error?: string } | undefined;

export async function setVideoArchived(courseId: string, videoId: string, archived: boolean): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || typeof archived !== "boolean") return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_archived", { p_video_id: videoId, p_archived: archived });
  if (error) return { error: plain(error).error };
  refresh(courseId);
  return undefined;
}

/** Removes a video nobody has watched, then goes back to the Units tab. */
export async function removeVideo(courseId: string, videoId: string): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId)) return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_video", { p_video_id: videoId });
  if (error) return { error: plain(error).error };
  refresh(courseId);
  redirect(classUnitsPath(courseId));
}

/** "Duplicate": opens the copy. */
export async function duplicateVideo(courseId: string, videoId: string): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId)) return { error: invalid.error };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_video", { p_video_id: videoId });
  if (error || typeof data !== "string") return { error: error ? plain(error).error : "Couldn't duplicate it. Try again." };
  refresh(courseId);
  redirect(`${videoPath(courseId, data)}?new=1`);
}

// ---------------------------------------------------------------------------
// Periods & dates

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

export type VideoPeriodInput = { periodId: string; opensAt: string; dueAt: string | null };

/** "Assign to N periods": one row per period; the ones that fail are named. */
export async function assignVideo(courseId: string, videoId: string, rows: VideoPeriodInput[]): Promise<VideoResult & { assigned?: number; assignedIds?: string[] }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(videoId) || !Array.isArray(rows) || rows.length === 0 || rows.length > 50) return invalid;
  for (const r of rows) {
    if (!r || !isUuid(r.periodId) || !isIso(r.opensAt) || (r.dueAt !== null && !isIso(r.dueAt))) return invalid;
    if (r.dueAt !== null && Date.parse(r.dueAt) <= Date.parse(r.opensAt)) {
      return { error: "The due time has to be after it opens.", retry: false };
    }
  }
  const supabase = await createClient();
  const failed: string[] = [];
  const assignedIds: string[] = [];
  for (const r of rows) {
    const { data: id, error } = await supabase.rpc("assign_video", {
      p_video_id: videoId,
      p_class_id: r.periodId,
      p_opens_at: r.opensAt,
      p_due_at: r.dueAt,
    });
    if (error) failed.push(plain(error).error);
    else if (typeof id === "string") assignedIds.push(id);
  }
  const assigned = assignedIds.length;
  refresh(courseId);
  if (failed.length > 0) {
    return { error: assigned > 0 ? `Assigned to ${assigned}; the rest didn't work: ${failed[0]}` : failed[0], retry: false, assigned, assignedIds };
  }
  return { ok: true, assigned, assignedIds, message: `Assigned to ${assigned} ${assigned === 1 ? "period" : "periods"}` };
}

/** One period's dates, saved as the teacher edits. */
export async function saveVideoPeriod(courseId: string, assignmentId: string, row: { opensAt: string; dueAt: string | null }): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !row || !isIso(row.opensAt) || (row.dueAt !== null && !isIso(row.dueAt))) return invalid;
  if (row.dueAt !== null && Date.parse(row.dueAt) <= Date.parse(row.opensAt)) {
    return { error: "The due time has to be after it opens.", retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_video_assignment", {
    p_assignment_id: assignmentId,
    p_opens_at: row.opensAt,
    p_due_at: row.dueAt,
  });
  if (error) return plain(error);
  revalidatePath("/");
  return { ok: true };
}

export async function setVideoPeriodArchived(courseId: string, assignmentId: string, archived: boolean): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || typeof archived !== "boolean") return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_assignment_archived", { p_assignment_id: assignmentId, p_archived: archived });
  if (error) return { error: plain(error).error };
  refresh(courseId);
  return undefined;
}

/** One student's later due time (null puts the period's back). */
export async function setVideoStudentDue(courseId: string, assignmentId: string, studentId: string, dueAt: string | null): Promise<VideoResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId) || (dueAt !== null && !isIso(dueAt))) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_video_student_due", { p_assignment_id: assignmentId, p_student_id: studentId, p_due_at: dueAt });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true, message: dueAt ? "Due time saved" : "Back to the period's due time" };
}
