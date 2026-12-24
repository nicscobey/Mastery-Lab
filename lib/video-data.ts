import { io } from "next/cache";
import type { ClassContent } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { notGivenIn } from "@/lib/not-given";
import { hasPictures, plainText } from "@/lib/question-pictures";
import { videoEditorPictures } from "@/lib/question-pictures-data";
import { getStudentEmails } from "@/lib/student-emails";
import { createClient } from "@/lib/supabase/server";
import type { VideoAnswer } from "@/lib/video-results";
import type { NumberAnswer, NumberSpec } from "@/lib/number-answer";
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
  /** It was a Canvas Studio video: whether it had questions there, and what it was worth. */
  fromCanvas: { quiz: boolean; points: number | null } | null;
  /** V3: when a student's player first couldn't play it (null: no problem reported). */
  problemAt: string | null;
  /** V3: "what a later try earns", changed but not applied yet. */
  pendingCredit: LaterTryCredit | null;
};

/** A class skill with its active bank questions, for "Pick from question bank" and the skill tag. */
export type VideoSkill = { id: string; title: string; questions: { id: string; prompt: string; number?: boolean }[] };

export type VideoPeriodRow = {
  id: string;
  periodId: string;
  label: string;
  opensAt: string;
  dueAt: string | null;
  archived: boolean;
  /** V3: "Excuse it": everyone who hadn't finished there is excused. */
  excused: boolean;
};

export type VideoStudentRow = {
  studentId: string;
  name: string;
  /** Their sign-in email, for "Message N" (null if it can't be read). */
  email: string | null;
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
  /** V3: excused by the teacher (themselves; `gradeStatus` is 'excused' for "Excuse it" too). */
  ownExcused: boolean;
  excused: boolean;
  effectiveDueAt: string | null;
  lateDeduction: number;
  lateWaived: boolean;
  policyOn: boolean;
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
  /** V3: every try, for Results (teachers may read their own classes' answers). */
  answers: VideoAnswer[];
  /** V3: each student's watch counts per 5-second part, for the rewatch strip. */
  watchCounts: number[][];
  /** V3: changes waiting to be applied, and whose scores they'd change. */
  pending: { waiting: number; students: number };
  /** When this was loaded (for "due within 2 days"). */
  now: number;
};

export async function getVideoPage(content: ClassContent, videoId: string): Promise<VideoPage | null> {
  if (!isUuid(videoId)) return null;
  const placed = content.videos.find((v) => v.videoId === videoId);
  if (!placed) return null;
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const [video, assignments] = await Promise.all([
    supabase
      .from("videos")
      .select(
        "id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds, note, skip_mode, max_speed, captions_on, archived_at, tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers, from_canvas, problem_at, pending_settings",
      )
      .eq("id", videoId)
      .maybeSingle(),
    supabase.from("video_assignments").select("id, class_id, opens_at, due_at, archived_at, excused_at").eq("video_id", videoId),
  ]);
  if (video.error || assignments.error) throw new Error("Could not load this video.");
  const skillIds = content.skills.filter((sk) => !sk.archived).map((sk) => sk.id);
  const [qRows, choiceRows, keyRows, answerRows, activity, categories, bank, defaults, numberKeyRows] = await Promise.all([
    supabase
      .from("video_questions")
      .select("id, at_seconds, kind, graded, prompt, prompt_html, points, objective_id, rewatch_from, feedback, feedback_html, bank_question_id, created_at, pending")
      .eq("video_id", videoId)
      .order("at_seconds")
      .order("created_at"),
    supabase.from("video_question_choices").select("id, question_id, body, body_html, position, video_questions!inner(video_id)").eq("video_questions.video_id", videoId),
    supabase.from("video_question_keys").select("question_id, correct_choice_id, video_questions!inner(video_id)").eq("video_questions.video_id", videoId),
    supabase
      .from("video_answers")
      .select("assignment_id, question_id, student_id, try_number, choice_id, text_answer, typed_unit, correct, answered_at, video_questions!inner(video_id)")
      .eq("video_questions.video_id", videoId)
      .order("answered_at")
      .limit(50000),
    supabase.from("activities").select("category_id").eq("id", placed.activityId).maybeSingle(),
    supabase.from("gradebook_categories").select("id, name, position").eq("course_id", content.course.id).order("position"),
    skillIds.length
      ? supabase.from("questions").select("id, objective_id, prompt, answer_type").in("objective_id", skillIds).eq("status", "active").order("created_at").limit(5000)
      : empty(),
    supabase.rpc("course_defaults_of", { p_course_id: content.course.id }),
    supabase.from("video_question_number_keys").select("question_id, spec, video_questions!inner(video_id)").eq("video_questions.video_id", videoId),
  ]);
  if (qRows.error || choiceRows.error || keyRows.error || answerRows.error || activity.error || categories.error || bank.error || numberKeyRows.error) {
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
      excused: a.excused_at !== null,
    }))
    .sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }));

  const assignmentIds = periods.map((p) => p.id);
  const periodIds = periods.map((p) => p.periodId);
  const startedIn = (table: "video_progress" | "video_answers") =>
    assignmentIds.length ? everyone.from(table).select("assignment_id").in("assignment_id", assignmentIds).limit(1) : empty();
  const [watchedByAny, answeredByAny, enrollments, progress, own, cells, notGiven] = await Promise.all([
    startedIn("video_progress"),
    startedIn("video_answers"),
    periodIds.length
      ? supabase.from("class_enrollments").select("class_id, student_id").eq("status", "active").in("class_id", periodIds).limit(20000)
      : empty(),
    assignmentIds.length
      ? supabase
          .from("video_progress")
          .select("assignment_id, student_id, position_seconds, furthest_seconds, updated_at, completed_at, watch_counts")
          .in("assignment_id", assignmentIds)
          .limit(20000)
      : empty(),
    assignmentIds.length
      ? supabase.from("video_student_settings").select("assignment_id, student_id, due_at, excused").in("assignment_id", assignmentIds).limit(20000)
      : empty(),
    assignmentIds.length
      ? supabase
          .from("video_gradebook_cells")
          .select(
            "video_assignment_id, student_id, questions_done, points_earned, points_possible, finished_at, extra_tries, status, grade_pct, excused, effective_due_at, late_deduction, late_waived, policy_on",
          )
          .in("video_assignment_id", assignmentIds)
          .limit(20000)
      : empty(),
    notGivenIn(supabase, assignmentIds),
  ]);
  if (watchedByAny.error || answeredByAny.error || enrollments.error || progress.error || own.error || cells.error || notGiven.error) throw new Error("Could not load this video's students.");
  const hasPending = (qRows.data ?? []).some((q) => q.pending !== null) || v?.pending_settings != null;
  const pendingRes = hasPending && v ? await supabase.rpc("video_pending_of", { p_video_id: videoId }) : null;
  if (pendingRes?.error) throw new Error("Could not load this video's changes.");
  const cellFor = new Map((cells.data ?? []).map((c) => [`${c.video_assignment_id}:${c.student_id}`, c]));

  const choicesFor = new Map<string, { id: string; body: string; body_html?: string | null; position: number }[]>();
  for (const c of choiceRows.data ?? []) {
    const list = choicesFor.get(c.question_id as string) ?? [];
    list.push({ id: c.id as string, body: c.body as string, body_html: (c.body_html as string | null) ?? null, position: c.position as number });
    choicesFor.set(c.question_id as string, list);
  }
  const keyFor = new Map((keyRows.data ?? []).map((k) => [k.question_id as string, k.correct_choice_id as string]));
  const numberFor = new Map((numberKeyRows.data ?? []).map((k) => [k.question_id as string, numberSpecOf(k.spec)]));
  const answeredBy = new Map<string, Set<string>>();
  for (const a of answerRows.data ?? []) {
    const set = answeredBy.get(a.question_id as string) ?? new Set<string>();
    set.add(a.student_id as string);
    answeredBy.set(a.question_id as string, set);
  }
  // Pictures only for questions whose text points at one.
  const pictured = (qRows.data ?? [])
    .filter((q) => hasPictures(q.prompt as string) || hasPictures(q.feedback as string | null) || (choicesFor.get(q.id as string) ?? []).some((c) => hasPictures(c.body)))
    .map((q) => q.id as string);
  const picturesOf = await videoEditorPictures(supabase, pictured);
  const questions: TeacherQuestion[] = (qRows.data ?? []).map((q) => {
    const choices = (choicesFor.get(q.id as string) ?? []).sort((a, b) => a.position - b.position).map(({ id, body, body_html }) => ({ id, body, body_html }));
    const key = keyFor.get(q.id as string);
    const at = choices.findIndex((c) => c.id === key);
    return {
      id: q.id as string,
      at: q.at_seconds as number,
      kind: q.kind as TeacherQuestion["kind"],
      graded: Boolean(q.graded),
      prompt: q.prompt as string,
      promptHtml: (q.prompt_html as string | null) ?? null,
      points: Number(q.points),
      objectiveId: (q.objective_id as string | null) ?? null,
      rewatchFrom: (q.rewatch_from as number | null) ?? null,
      feedback: (q.feedback as string | null) ?? "",
      feedbackHtml: (q.feedback_html as string | null) ?? null,
      choices,
      correctIndex: at >= 0 ? at : null,
      number: numberFor.get(q.id as string) ?? null,
      bankQuestionId: (q.bank_question_id as string | null) ?? null,
      answered: answeredBy.get(q.id as string)?.size ?? 0,
      pending: pendingOf(q.pending as Record<string, unknown> | null),
      pictures: picturesOf[q.id as string] ?? [],
    };
  });

  const ids = [...new Set([...(enrollments.data ?? []).map((e) => e.student_id as string), ...(progress.data ?? []).map((p) => p.student_id as string)])];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", ids);
    if (error) throw new Error("Could not load student names.");
    for (const p of data ?? []) names.set(p.id as string, (p.display_name as string) || "A student");
  }
  const emails = await getStudentEmails(supabase, ids);
  const assignmentFor = new Map(periods.map((p) => [p.periodId, p.id]));
  const progressFor = new Map((progress.data ?? []).map((p) => [`${p.assignment_id}:${p.student_id}`, p]));
  const ownFor = new Map((own.data ?? []).map((o) => [`${o.assignment_id}:${o.student_id}`, (o.due_at as string | null) ?? null]));
  const ownExcused = new Set((own.data ?? []).filter((o) => o.excused === true).map((o) => `${o.assignment_id}:${o.student_id}`));

  const students: VideoStudentRow[] = (enrollments.data ?? [])
    .filter((e) => !notGiven.data.has(`${assignmentFor.get(e.class_id as string)}:${e.student_id}`))
    .map((e) => {
      const assignmentId = assignmentFor.get(e.class_id as string)!;
      const p = progressFor.get(`${assignmentId}:${e.student_id}`);
      return {
        studentId: e.student_id as string,
        name: names.get(e.student_id as string) ?? "A student",
        email: emails.get(e.student_id as string) ?? null,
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
            ownExcused: ownExcused.has(`${assignmentId}:${e.student_id}`),
            excused: c?.excused === true,
            effectiveDueAt: (c?.effective_due_at as string | null | undefined) ?? null,
            lateDeduction: Number(c?.late_deduction ?? 0),
            lateWaived: c?.late_waived === true,
            policyOn: c?.policy_on === true,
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
      url: (v.url as string | null) ?? "",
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
      fromCanvas: v.from_canvas ? { quiz: Boolean((v.from_canvas as { quiz?: boolean }).quiz), points: (v.from_canvas as { points?: number }).points ?? null } : null,
      problemAt: (v.problem_at as string | null) ?? null,
      pendingCredit: ((v.pending_settings as Record<string, unknown> | null)?.later_try_credit as LaterTryCredit | undefined) ?? null,
    },
    unitId: placed.unitId,
    activityId: placed.activityId,
    periods,
    students,
    started: (watchedByAny.data ?? []).length > 0 || (answeredByAny.data ?? []).length > 0,
    questions,
    skills: content.skills
      .filter((sk) => !sk.archived)
      .map((sk) => ({
        id: sk.id,
        title: sk.title,
        // All that apply can't go in a video yet (K2), so it isn't offered.
        questions: (bank.data ?? []).filter((q) => q.objective_id === sk.id && (q.answer_type === "choice" || q.answer_type === "number")).map((q) => ({ id: q.id as string, prompt: plainText(q.prompt as string), number: q.answer_type === "number" })),
      })),
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    defaultCategoryId: ((defaults.data as Record<string, Record<string, unknown>> | null)?.video?.category_id as string | null | undefined) ?? null,
    answers: (answerRows.data ?? []).map((a) => ({
      assignmentId: a.assignment_id as string,
      questionId: a.question_id as string,
      studentId: a.student_id as string,
      try: a.try_number as number,
      choiceId: (a.choice_id as string | null) ?? null,
      text: (a.text_answer as string | null) ?? null,
      unit: (a.typed_unit as string | null) ?? null,
      correctThen: a.correct === true,
      at: a.answered_at as string,
    })),
    watchCounts: (progress.data ?? []).map((p) => ((p.watch_counts as number[] | null) ?? []).map(Number)),
    pending: pendingRes ? (pendingRes.data as { waiting: number; students: number }) : { waiting: 0, students: 0 },
    now: Date.now(),
  };
}

/** The question's waiting changes as the editor shows them (correct_index is 1-based in the database). */
function pendingOf(raw: Record<string, unknown> | null): TeacherQuestion["pending"] {
  if (!raw) return null;
  const out: NonNullable<TeacherQuestion["pending"]> = {};
  if (raw.points !== undefined) out.points = Number(raw.points);
  if (raw.graded !== undefined) out.graded = raw.graded === true;
  if (raw.correct_index !== undefined) out.correctIndex = Number(raw.correct_index) - 1;
  return out;
}

const empty = () => Promise.resolve({ data: [] as never[], error: null });

/** A stored number key (video_question_number_keys.spec) as the editor's NumberSpec. */
function numberSpecOf(raw: unknown): NumberSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.answers)) return null;
  const str = (v: unknown) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
  const answers: NumberAnswer[] = (r.answers as Record<string, unknown>[]).map((a) =>
    a.kind === "range"
      ? { kind: "range", low: str(a.low), high: str(a.high) }
      : a.kind === "exact"
        ? { kind: "exact", written: str(a.written) }
        : { kind: a.kind === "absolute" ? "absolute" : "percent", written: str(a.written), tolerance: str(a.tolerance) },
  );
  return {
    answers,
    sig_figs: typeof r.sig_figs === "number" ? r.sig_figs : null,
    unit: typeof r.unit === "string" ? r.unit : null,
    unit_aliases: Array.isArray(r.unit_aliases) ? r.unit_aliases.filter((x): x is string => typeof x === "string") : [],
    convert_units: r.convert_units === true,
  };
}
