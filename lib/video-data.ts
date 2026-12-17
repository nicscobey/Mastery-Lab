import { io } from "next/cache";
import type { ClassContent } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";
import type { LaterTryCredit, TeacherQuestion } from "@/lib/video-questions";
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
  /** null: unlimited. */
  triesPerQuestion: number | null;
  laterTryCredit: LaterTryCredit;
  showAnswerAfter: boolean;
  rewatchWithAnswers: boolean;
  /** Its gradebook category (null: none). */
  categoryId: string | null;
};

/** A class skill with its active bank questions, for "Pick from question bank" and the skill tag. */
export type VideoSkill = { id: string; title: string; questions: { id: string; prompt: string }[] };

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
  /** V2: from video_gradebook_cells. */
  questionsDone: number;
  pointsEarned: number;
  pointsPossible: number;
  finishedAt: string | null;
  extraTries: number;
  /** The gradebook's status and grade once past due (see lib/grades.ts). */
  gradeStatus: string;
  gradePct: number | null;
};

export type VideoPage = {
  video: TeacherVideo;
  unitId: string | null;
  activityId: string;
  periods: VideoPeriodRow[];
  students: VideoStudentRow[];
  /** Someone has watched it: Remove gives way to Archive. */
  started: boolean;
  questions: TeacherQuestion[];
  skills: VideoSkill[];
  categories: { id: string; name: string }[];
  /** The class's video default category, for "not the default". */
  defaultCategoryId: string | null;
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
      .select(
        "id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds, note, skip_mode, max_speed, captions_on, archived_at, tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers",
      )
      .eq("id", videoId)
      .maybeSingle(),
    supabase.from("video_assignments").select("id, class_id, opens_at, due_at, archived_at").eq("video_id", videoId),
  ]);
  if (video.error || assignments.error) throw new Error("Could not load this video.");
  const skillIds = content.skills.filter((sk) => !sk.archived).map((sk) => sk.id);
  const [qRows, choiceRows, keyRows, answerRows, activity, categories, bank, defaults] = await Promise.all([
    supabase
      .from("video_questions")
      .select("id, at_seconds, kind, graded, prompt, points, objective_id, rewatch_from, feedback, bank_question_id, created_at")
      .eq("video_id", videoId)
      .order("at_seconds")
      .order("created_at"),
    supabase.from("video_question_choices").select("id, question_id, body, position, video_questions!inner(video_id)").eq("video_questions.video_id", videoId),
    supabase.from("video_question_keys").select("question_id, correct_choice_id, video_questions!inner(video_id)").eq("video_questions.video_id", videoId),
    supabase.from("video_answers").select("question_id, student_id, video_questions!inner(video_id)").eq("video_questions.video_id", videoId).limit(50000),
    supabase.from("activities").select("category_id").eq("id", placed.activityId).maybeSingle(),
    supabase.from("gradebook_categories").select("id, name, position").eq("course_id", content.course.id).order("position"),
    skillIds.length
      ? supabase.from("questions").select("id, objective_id, prompt").in("objective_id", skillIds).eq("status", "active").order("created_at").limit(5000)
      : empty(),
    supabase.rpc("course_defaults_of", { p_course_id: content.course.id }),
  ]);
  if (qRows.error || choiceRows.error || keyRows.error || answerRows.error || activity.error || categories.error || bank.error) {
    throw new Error("Could not load this video's questions.");
  }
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
  const [enrollments, progress, own, cells] = await Promise.all([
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
    assignmentIds.length
      ? supabase
          .from("video_gradebook_cells")
          .select("video_assignment_id, student_id, questions_done, points_earned, points_possible, finished_at, extra_tries, status, grade_pct")
          .in("video_assignment_id", assignmentIds)
          .limit(20000)
      : empty(),
  ]);
  if (enrollments.error || progress.error || own.error || cells.error) throw new Error("Could not load this video's students.");
  const cellFor = new Map((cells.data ?? []).map((c) => [`${c.video_assignment_id}:${c.student_id}`, c]));

  const choicesFor = new Map<string, { id: string; body: string; position: number }[]>();
  for (const c of choiceRows.data ?? []) {
    const list = choicesFor.get(c.question_id as string) ?? [];
    list.push({ id: c.id as string, body: c.body as string, position: c.position as number });
    choicesFor.set(c.question_id as string, list);
  }
  const keyFor = new Map((keyRows.data ?? []).map((k) => [k.question_id as string, k.correct_choice_id as string]));
  const answeredBy = new Map<string, Set<string>>();
  for (const a of answerRows.data ?? []) {
    const set = answeredBy.get(a.question_id as string) ?? new Set<string>();
    set.add(a.student_id as string);
    answeredBy.set(a.question_id as string, set);
  }
  const questions: TeacherQuestion[] = (qRows.data ?? []).map((q) => {
    const choices = (choicesFor.get(q.id as string) ?? []).sort((a, b) => a.position - b.position).map(({ id, body }) => ({ id, body }));
    const key = keyFor.get(q.id as string);
    const at = choices.findIndex((c) => c.id === key);
    return {
      id: q.id as string,
      at: q.at_seconds as number,
      kind: q.kind as TeacherQuestion["kind"],
      graded: Boolean(q.graded),
      prompt: q.prompt as string,
      points: Number(q.points),
      objectiveId: (q.objective_id as string | null) ?? null,
      rewatchFrom: (q.rewatch_from as number | null) ?? null,
      feedback: (q.feedback as string | null) ?? "",
      choices,
      correctIndex: at >= 0 ? at : null,
      bankQuestionId: (q.bank_question_id as string | null) ?? null,
      answered: answeredBy.get(q.id as string)?.size ?? 0,
    };
  });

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
        ...(() => {
          const c = cellFor.get(`${assignmentId}:${e.student_id}`);
          return {
            questionsDone: Number(c?.questions_done ?? 0),
            pointsEarned: Number(c?.points_earned ?? 0),
            pointsPossible: Number(c?.points_possible ?? 0),
            finishedAt: (c?.finished_at as string | null | undefined) ?? null,
            extraTries: Number(c?.extra_tries ?? 0),
            gradeStatus: (c?.status as string | undefined) ?? "not_started",
            gradePct: c?.grade_pct === null || c?.grade_pct === undefined ? null : Number(c.grade_pct),
          };
        })(),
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
      triesPerQuestion: (v.tries_per_question as number | null) ?? null,
      laterTryCredit: v.later_try_credit as LaterTryCredit,
      showAnswerAfter: Boolean(v.show_answer_after),
      rewatchWithAnswers: Boolean(v.rewatch_with_answers),
      categoryId: (activity.data?.category_id as string | null) ?? null,
    },
    unitId: placed.unitId,
    activityId: placed.activityId,
    periods,
    students,
    started: (progress.data ?? []).length > 0 || (answerRows.data ?? []).length > 0,
    questions,
    skills: content.skills
      .filter((sk) => !sk.archived)
      .map((sk) => ({
        id: sk.id,
        title: sk.title,
        questions: (bank.data ?? []).filter((q) => q.objective_id === sk.id).map((q) => ({ id: q.id as string, prompt: q.prompt as string })),
      })),
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    defaultCategoryId: ((defaults.data as Record<string, Record<string, unknown>> | null)?.video?.category_id as string | null | undefined) ?? null,
  };
}

const empty = () => Promise.resolve({ data: [] as never[], error: null });
