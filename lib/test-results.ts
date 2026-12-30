import { io } from "next/cache";
import { BLANK_KEY_COLUMNS, blankKeyLine, blankText, checkBlanks, foldText, layoutOf, shownAnswer, specFromKey, type BlankKey, type BlankLayout } from "@/lib/blanks-answer";
import { hasPictures, type PictureMap } from "@/lib/question-pictures";
import { picturesFor } from "@/lib/question-pictures-data";
import { passagesFor, type ShownPassage } from "@/lib/passages";
import { isUuid } from "@/lib/classes";
import type { ClassWork, ClassTest } from "@/lib/class-content";
import { attemptLabel, countedNote, countingIds, type CountedAttempt } from "@/lib/attempt-counting";
import { toAttemptCounts, type AttemptCounts } from "@/lib/gradebook";
import { createClient } from "@/lib/supabase/server";
import { testLast, testStudentIds } from "@/lib/test-students-data";
import { checkNumber, numberKeySummary, showNumber, type NumberSpec, type OffPart } from "@/lib/number-answer";
import { loadNumberSpecs } from "@/lib/question-bank";
import { toWaiting, type Waiting } from "@/lib/score-so-far";
import { hiddenByReload } from "@/lib/test-live";
import type { AnswerPage } from "@/lib/answer-files";
import { answerPagesOf } from "@/lib/answer-files-data";
import { isGraded, paperAsk, writtenAsk, type Given, type PaperAsk, type WrittenAsk } from "@/lib/graded-answers";
import { checkPlaced, isPlaced, placedAsk, type PlacedAsk, type PlacedGiven, type PlacedMarks, type PlacedSpec } from "@/lib/placed-answers";
import { toAnswerType, type AnswerType } from "@/lib/question-types";
import type { ReleaseRule, TestStudentStatus } from "@/lib/test-rules";

// A test's results in one period (docs/redesign-phase-8-plan.md, 8a): each
// student's score, time used and departures; item analysis (hardest first)
// and the share right by skill; and one student's paper with its timeline.
// Teacher reads (RLS: their own rows). Call after requireTeacher() and
// getClassWork(), inside a <Suspense> boundary.

export type ResultRow = {
  /** Student view's Test student: last, in no count. */
  isTest: boolean;
  studentId: string;
  name: string;
  removed: boolean;
  status: TestStudentStatus;
  byTimer: boolean;
  attemptId: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  pointsEarned: number | null;
  pointsPossible: number | null;
  scorePercent: number | null;
  /** Times they left (excused exits not counted: a reference-sheet blip, a reload). */
  departures: number;
  extraTime: number | null;
  /** 8c: submitted by the teacher (Submit for student). */
  byTeacher: boolean;
  /** Paused by the teacher since then. */
  pausedAt: string | null;
  attemptsUsed: number;
  /** The period's attempts, or more for this student (8c); null = unlimited. */
  attemptsAllowed: number | null;
  /** The attempt whose score counts (the highest or the latest). */
  countedAttemptId: string | null;
  /** With more than one attempt, which score counts: "Attempt 3 (on paper) counts (the highest)". */
  countedNote: string | null;
  /** The counted score was set by the teacher. */
  overridden: boolean;
  /** Their own close time (their window and extra time). */
  /** Their own close; null while the test has no close time. */
  closeAt: string | null;
  pastClose: boolean;
  /** This test's settings for them: extra time (null = their usual), attempts allowed, their own window. */
  settings: { multiplier: number | null; attemptsAllowed: number; opensAt: string | null; closesAt: string | null } | null;
  /** Locked out by wrong access codes until the teacher lets them try again. */
  codeLocked: boolean;
  /** Their result has shown them the right answers ("Allow another attempt" warns). */
  answersSeen: boolean;
  /** The grade (late deduction applied; the missing grade for missing work); null until it has one. */
  gradePct: number | null;
  /** Points the class's late policy took off the counted attempt (step 6). */
  lateDeduction: number;
  /** Handed in after Due, under a class policy. */
  late: boolean;
  lateWaived: boolean;
  /** The class has a late and missing policy applied. */
  policyOn: boolean;
  /** Points earned back by practicing, already in the score. */
  earnedBack: number;
  /** Still being graded: the points so far, and what's left. */
  waiting: Waiting | null;
};

export type ItemRow = {
  questionId: string;
  prompt: string;
  answerType: string;
  skill: string;
  onPaper: number;
  answered: number;
  right: number;
  shareRight: number;
  topWrong: string | null;
  topWrongCount: number;
  /** A number question: its top wrong answer is a typed value. */
  typed: boolean;
  /** Fill in the blanks: each blank's most common wrong answer (blanks nobody got wrong are left out). */
  blankWrong?: { n: number; answer: string; count: number }[];
};

export type SkillRow = {
  /** Null for "Only on this assessment", which isn't a skill. */
  id: string | null;
  /** "Practice what you missed": students who lost points on it, who have started and who have finished. */
  lost: number;
  started: number;
  finished: number;
  skill: string;
  onPaper: number;
  right: number;
  shareRight: number | null;
};

export type TestResults = {
  test: ClassTest;
  periodTestId: string;
  periodLabel: string;
  release: ReleaseRule;
  releasedAt: string | null;
  /** The teacher hid the scores: nobody sees one until they're shared again. */
  hidden: boolean;
  /** null: no close time (open until "Close now"). */
  closesAt: string | null;
  attemptCounts: AttemptCounts;
  showAnswers: boolean;
  /** Students whose answers wait for a grade (the Test student left out). */
  toGrade: number;
  rows: ResultRow[];
  items: ItemRow[];
  skills: SkillRow[];
  /** "Practice what you missed" (docs/after-score-design.md); null if it couldn't be read. */
  missed: { practice: boolean; share: number; lost: number; practiced: number } | null;
};

/** assessment_missed_stats: counts only, the Test student left out. */
type MissedStats = {
  practice: boolean;
  share: number;
  lost: number;
  practiced: number;
  skills: { id: string; lost: number; started: number; finished: number }[];
  students: { id: string; back: number }[];
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Departures per attempt, leaving out exits the database excused (a
 * reference-sheet blip or a reload: the "returned" or "reloaded" that follows
 * names the "left" in excuses_event_id). The same rule as test_gradebook_cells and the live view.
 */
async function departuresFor(supabase: Awaited<ReturnType<typeof createClient>>, attemptIds: string[]) {
  const out = new Map<string, number>();
  if (attemptIds.length === 0) return out;
  const { data, error } = await supabase
    .from("assessment_events")
    .select("id, attempt_id, kind, excuses_event_id")
    .in("kind", ["left", "returned", "reloaded"])
    .in("attempt_id", attemptIds);
  if (error) throw new Error("Could not load departures.");
  const excused = new Set((data ?? []).flatMap((e) => (e.excuses_event_id ? [String(e.excuses_event_id)] : [])));
  for (const e of data ?? []) {
    if (e.kind !== "left" || excused.has(String(e.id))) continue;
    out.set(e.attempt_id as string, (out.get(e.attempt_id as string) ?? 0) + 1);
  }
  return out;
}

export async function getTestResults(content: ClassWork, testId: string, periodId: string): Promise<TestResults | null> {
  if (!isUuid(testId) || !isUuid(periodId)) return null;
  const test = content.tests.find((t) => t.testId === testId);
  const placed = test?.assignments.find((a) => a.periodId === periodId);
  const period = content.periods.find((p) => p.id === periodId);
  if (!test || !placed || !period) return null;
  await io();
  // `supabase` leaves the Test student out (the statistics); `all` also lists it, last.
  const [supabase, all] = await Promise.all([createClient(), createClient({ showTestStudent: true })]);
  const [testIds, aa, allCells, itemStats, skillStats, own, settings, locks, seen, everyAttempt, missedStats, waitingRows] = await Promise.all([
    testStudentIds(supabase),
    supabase.from("assessment_assignments").select("results_release, results_released_at, results_hidden_at, closes_at, attempt_counts, show_answers").eq("id", placed.id).maybeSingle(),
    all
      .from("test_gradebook_cells")
      .select(
        "student_id, enrollment_status, status, attempt_id, attempt_status, started_at, submitted_at, points_earned, points_possible, score_percent, attempts_used, attempts_allowed, counted_attempt_id, overridden, paused_at, effective_close_at, past_close, grade_pct, late_deduction, late_waived, late_policy_status, policy_on",
      )
      .eq("assessment_assignment_id", placed.id),
    supabase
      .from("assessment_item_stats")
      .select("question_id, objective_id, on_paper, answered, right_count, share_right, top_wrong_choice_id, top_wrong_count, top_wrong_value, top_wrong_value_count")
      .eq("assessment_assignment_id", placed.id),
    supabase.from("assessment_skill_stats").select("objective_id, on_paper, right_count, share_right").eq("assessment_assignment_id", placed.id),
    supabase.from("assessments").select("test_only_objective_id").eq("id", testId).maybeSingle(),
    all.from("assessment_student_settings").select("student_id, time_multiplier, attempts_allowed, opens_at, closes_at").eq("assignment_id", placed.id),
    supabase.rpc("assessment_code_locks", { p_assessment_id: testId }),
    supabase.rpc("test_answers_seen", { p_assignment_id: placed.id }),
    all
      .from("assessment_attempts")
      .select("id, student_id, attempt_number, status, practice, paper, paper_version")
      .eq("assignment_id", placed.id)
      .order("attempt_number"),
    supabase.rpc("assessment_missed_stats", { p_assignment_id: placed.id }),
    all.rpc("test_scores_so_far", { p_assessment_id: testId }),
  ]);
  if (aa.error || !aa.data || allCells.error || itemStats.error || skillStats.error || own.error || settings.error || locks.error || seen.error || everyAttempt.error) {
    throw new Error("Could not load the results.");
  }

  // The Test student only once it has started, or been excused.
  const cells = { data: (allCells.data ?? []).filter((c) => !testIds.has(c.student_id as string) || c.attempt_id || c.status === "excused") };
  const studentIds = (cells.data ?? []).map((c) => c.student_id as string);
  const attemptIds = (cells.data ?? []).flatMap((c) => (c.attempt_id ? [c.attempt_id as string] : []));
  const questionIds = (itemStats.data ?? []).map((i) => i.question_id as string);
  const wrongIds = (itemStats.data ?? []).flatMap((i) => (i.top_wrong_choice_id ? [i.top_wrong_choice_id as string] : []));
  const objectiveIds = [...new Set([...(itemStats.data ?? []), ...(skillStats.data ?? [])].map((r) => r.objective_id as string))];
  const empty = Promise.resolve({ data: [] as Record<string, unknown>[], error: null });
  const [names, attempts, departures, prompts, wrong, objectives] = await Promise.all([
    studentIds.length ? all.from("profiles").select("id, display_name").in("id", studentIds) : empty,
    attemptIds.length ? all.from("assessment_attempts").select("id, time_multiplier").in("id", attemptIds) : empty,
    departuresFor(all, attemptIds),
    questionIds.length ? supabase.from("questions").select("id, prompt, answer_type").in("id", questionIds) : empty,
    wrongIds.length ? supabase.from("question_choices").select("id, body").in("id", wrongIds) : empty,
    objectiveIds.length ? supabase.from("learning_objectives").select("id, title").in("id", objectiveIds) : empty,
  ]);
  if (names.error || attempts.error || prompts.error || wrong.error || objectives.error) throw new Error("Could not load the results.");

  const byId = <T extends Record<string, unknown>>(rows: T[] | null, key: string) =>
    new Map((rows ?? []).map((r) => [r.id as string, r[key]]));
  const nameFor = byId(names.data, "display_name");
  const multiplierFor = byId(attempts.data, "time_multiplier");
  const promptFor = byId(prompts.data, "prompt");
  const typeFor = byId(prompts.data, "answer_type");
  const wrongFor = byId(wrong.data, "body");
  const ownSkill = own.data?.test_only_objective_id as string | undefined;
  const settingFor = new Map((settings.data ?? []).map((x) => [x.student_id as string, x]));
  const locked = new Set(((locks.data ?? []) as { assignment_id: string; student_id: string }[]).filter((l) => l.assignment_id === placed.id).map((l) => l.student_id));
  const sawAnswers = new Set(((seen.data ?? []) as { student_id: string }[]).map((r) => r.student_id));
  const skillName = (id: string) => (id === ownSkill ? "Only on this assessment" : ((byId(objectives.data, "title").get(id) as string) ?? "Skill"));

  // The results still show if this can't be read.
  const stats = missedStats.error ? null : (missedStats.data as MissedStats | null);
  const waitingFor = new Map((waitingRows.error ? [] : toWaiting(waitingRows.data)).filter((w) => w.assignmentId === placed.id).map((w) => [w.studentId, w]));
  const statFor = new Map((stats?.skills ?? []).map((s) => [s.id, s]));
  const backFor = new Map((stats?.students ?? []).map((s) => [s.id, Number(s.back)]));

  const rule = toAttemptCounts(aa.data.attempt_counts);
  const attemptsOf = new Map<string, CountedAttempt[]>();
  for (const x of everyAttempt.data ?? []) {
    const list = attemptsOf.get(x.student_id as string) ?? [];
    list.push(toCountedAttempt(x));
    attemptsOf.set(x.student_id as string, list);
  }

  const rows: ResultRow[] = (cells.data ?? [])
    .map((c) => {
      const multiplier = c.attempt_id ? num(multiplierFor.get(c.attempt_id as string)) : null;
      const st = settingFor.get(c.student_id as string);
      return {
        studentId: c.student_id as string,
        isTest: testIds.has(c.student_id as string),
        name: (nameFor.get(c.student_id as string) as string) ?? "Unknown student",
        removed: c.enrollment_status !== "active",
        status: c.status as TestStudentStatus,
        byTimer: c.attempt_status === "submitted_by_timer",
        attemptId: (c.attempt_id as string | null) ?? null,
        startedAt: (c.started_at as string | null) ?? null,
        submittedAt: (c.submitted_at as string | null) ?? null,
        pointsEarned: num(c.points_earned),
        pointsPossible: num(c.points_possible),
        scorePercent: num(c.score_percent),
        departures: c.attempt_id ? (departures.get(c.attempt_id as string) ?? 0) : 0,
        extraTime: multiplier !== null && multiplier > 1 ? multiplier : null,
        byTeacher: c.attempt_status === "submitted_by_teacher",
        pausedAt: (c.paused_at as string | null) ?? null,
        attemptsUsed: Number(c.attempts_used ?? 0),
        attemptsAllowed: c.attempts_allowed === null ? null : Number(c.attempts_allowed ?? 1),
        countedAttemptId: (c.counted_attempt_id as string | null) ?? null,
        countedNote: countedNote(rule, attemptsOf.get(c.student_id as string) ?? [], (c.counted_attempt_id as string | null) ?? null),
        overridden: Boolean(c.overridden),
        closeAt: (c.effective_close_at as string | null) ?? null,
        pastClose: Boolean(c.past_close),
        settings: st
          ? {
              multiplier: num(st.time_multiplier),
              attemptsAllowed: Number(st.attempts_allowed),
              opensAt: (st.opens_at as string | null) ?? null,
              closesAt: (st.closes_at as string | null) ?? null,
            }
          : null,
        codeLocked: locked.has(c.student_id as string),
        answersSeen: sawAnswers.has(c.student_id as string),
        gradePct: num(c.grade_pct),
        lateDeduction: Number(c.late_deduction ?? 0),
        late: c.policy_on === true && c.late_policy_status === "late",
        lateWaived: Boolean(c.late_waived),
        policyOn: Boolean(c.policy_on),
        earnedBack: backFor.get(c.student_id as string) ?? 0,
        waiting: waitingFor.get(c.student_id as string) ?? null,
      };
    })
    .sort((a, b) => testLast(a, b) || Number(a.removed) - Number(b.removed) || a.name.localeCompare(b.name));

  const toGrade = rows.filter((r) => !r.isTest && r.status === "submitted" && r.scorePercent === null).length;
  const submitted = (cells.data ?? []).flatMap((c) => (!testIds.has(c.student_id as string) && c.attempt_id && c.attempt_status && c.attempt_status !== "in_progress" ? [c.attempt_id as string] : []));
  const blankWrong = await blankWrongs(supabase, questionIds, submitted);
  const items: ItemRow[] = (itemStats.data ?? [])
    .map((i) => ({
      questionId: i.question_id as string,
      prompt: (promptFor.get(i.question_id as string) as string) ?? "",
      answerType: (typeFor.get(i.question_id as string) as string) ?? "choice",
      skill: skillName(i.objective_id as string),
      onPaper: i.on_paper as number,
      answered: i.answered as number,
      right: i.right_count as number,
      shareRight: Number(i.share_right),
      // A number question's most common wrong answer is grouped by value (0.25 and 2.5e-1 are one).
      topWrong: i.top_wrong_choice_id
        ? ((wrongFor.get(i.top_wrong_choice_id as string) as string) ?? null)
        : i.top_wrong_value
          ? showNumber(String(i.top_wrong_value))
          : null,
      topWrongCount: i.top_wrong_choice_id ? (i.top_wrong_count as number) : ((i.top_wrong_value_count as number | null) ?? 0),
      typed: !i.top_wrong_choice_id && Boolean(i.top_wrong_value),
      ...(blankWrong.has(i.question_id as string) ? { blankWrong: blankWrong.get(i.question_id as string) } : {}),
    }))
    .sort((a, b) => a.shareRight - b.shareRight || b.onPaper - a.onPaper || a.prompt.localeCompare(b.prompt));

  const skills: SkillRow[] = (skillStats.data ?? [])
    .map((s) => ({
      id: s.objective_id === ownSkill ? null : (s.objective_id as string),
      lost: Number(statFor.get(s.objective_id as string)?.lost ?? 0),
      started: Number(statFor.get(s.objective_id as string)?.started ?? 0),
      finished: Number(statFor.get(s.objective_id as string)?.finished ?? 0),
      skill: skillName(s.objective_id as string),
      onPaper: s.on_paper as number,
      right: s.right_count as number,
      shareRight: num(s.share_right),
    }))
    .sort((a, b) => (a.shareRight ?? 0) - (b.shareRight ?? 0) || a.skill.localeCompare(b.skill));

  return {
    test,
    periodTestId: placed.id,
    periodLabel: period.label,
    release: aa.data.results_release as ReleaseRule,
    releasedAt: aa.data.results_hidden_at ? null : ((aa.data.results_released_at as string | null) ?? null),
    hidden: aa.data.results_hidden_at !== null,
    closesAt: (aa.data.closes_at as string | null) ?? null,
    attemptCounts: toAttemptCounts(aa.data.attempt_counts),
    showAnswers: Boolean(aa.data.show_answers),
    toGrade,
    rows,
    items,
    skills,
    missed: stats && { practice: stats.practice === true, share: Number(stats.share), lost: Number(stats.lost), practiced: Number(stats.practiced) },
  };
}

export type WrongAnswer = { position: number; answer: string; unit: string | null; students: number; accepted: boolean };

export type WrongAnswersView = {
  test: ClassTest;
  periodLabel: string;
  /** Its place in the assessment, when it's a picked question. */
  number: number | null;
  prompt: string;
  promptHtml: string | null;
  pictures: PictureMap;
  answerType: "blanks" | "number";
  /** The right answers in words, one line for each blank. */
  key: string[];
  /** More than one blank: each answer says which blank it was in. */
  manyBlanks: boolean;
  answers: WrongAnswer[];
};

/** A blanks or number question's answers marked wrong in this assessment, every period together. */
export async function getWrongAnswers(content: ClassWork, testId: string, periodId: string, questionId: string): Promise<WrongAnswersView | null> {
  if (!isUuid(testId) || !isUuid(periodId) || !isUuid(questionId)) return null;
  const test = content.tests.find((t) => t.testId === testId);
  const placed = test?.assignments.find((a) => a.periodId === periodId);
  const period = content.periods.find((p) => p.id === periodId);
  if (!test || !placed || !period) return null;
  await io();
  const supabase = await createClient();
  const [question, given, blanks, items] = await Promise.all([
    supabase.from("questions").select("id, prompt, prompt_html, answer_type").eq("id", questionId).maybeSingle(),
    supabase.rpc("test_wrong_answers", { p_assessment_id: testId, p_question_id: questionId }),
    supabase.from("question_blank_keys").select(BLANK_KEY_COLUMNS).eq("question_id", questionId).order("position"),
    supabase.from("assessment_items").select("question_id, position").eq("assessment_id", testId).order("position"),
  ]);
  const q = question.data;
  if (!q || (q.answer_type !== "blanks" && q.answer_type !== "number")) return null;
  if (given.error || blanks.error || items.error) throw new Error("Could not load the answers.");
  const [numbers, pictures] = await Promise.all([
    q.answer_type === "number" ? loadNumberSpecs(supabase, [questionId]) : Promise.resolve(new Map<string, NumberSpec>()),
    hasPictures(q.prompt as string) ? picturesFor(supabase, [questionId]) : Promise.resolve({} as Record<string, PictureMap>),
  ]);
  if (!numbers) throw new Error("Could not load the answers.");
  const keys = (blanks.data ?? []) as BlankKey[];
  const spec = numbers.get(questionId);
  const place = (items.data ?? []).findIndex((i) => i.question_id === questionId);
  // A random block before it can hold several questions, so its number would be a guess.
  const fixed = place >= 0 && (items.data ?? []).slice(0, place).every((i) => i.question_id);
  return {
    test,
    periodLabel: period.label,
    number: fixed ? place + 1 : null,
    prompt: q.prompt as string,
    promptHtml: (q.prompt_html as string | null) ?? null,
    pictures: pictures[questionId] ?? {},
    answerType: q.answer_type,
    key: q.answer_type === "number" ? (spec ? [numberKeySummary(spec)] : []) : keys.map(blankKeyLine),
    manyBlanks: keys.length > 1,
    answers: (given.data ?? []) as WrongAnswer[],
  };
}

export type PaperView = {
  attemptId: string;
  studentName: string;
  status: "in_progress" | "submitted" | "submitted_by_timer" | "submitted_by_teacher";
  pausedAt: string | null;
  attemptNumber: number;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  extraTime: number | null;
  pointsEarned: number | null;
  pointsPossible: number | null;
  scorePercent: number | null;
  /** The graded score, when the teacher set another. */
  computedPercent: number | null;
  /** Files, and photos of the paper answers. */
  pages: AnswerPage[];
  /** Answers still to grade: no score until they have their points. */
  toGrade: number;
  studentId: string;
  assignmentId: string;
  /** The teacher's newest score for it (null percent: back to the computed one). */
  override: { percent: number | null; note: string; at: string } | null;
  /** Scored on a printed copy (no answers online); its version, if typed. */
  paper: boolean;
  paperVersion: number | null;
  /** The period's rule for the score that counts. */
  attemptCounts: AttemptCounts;
  /** Which score counts, once there's more than one attempt (see countedNote). */
  countedNote: string | null;
  /** Every attempt by this student in this period, oldest first; which count ("Attempt 3 (on paper)"). */
  attempts: { id: string; number: number; label: string; status: string; scorePercent: number | null; counts: boolean }[];
  questions: {
    questionId: string;
    position: number;
    prompt: string;
    promptHtml?: string | null;
    points: number;
    choices: { id: string; body: string; body_html?: string | null }[];
    choiceId: string | null;
    correctChoiceId: string | null;
    flagged: boolean;
    /** This answer arrived after they were locked out, held up by the connection. */
    late: boolean;
    /** A number question: what was typed, the grade's verdict and the part that was off (once graded), and its key. */
    answerType: AnswerType;
    /** A question the teacher grades: what it asked, what they gave, whether it waits, and the comment. */
    ask?: WrittenAsk | PaperAsk;
    given?: Given | null;
    /** Matching, order, sort, click the picture: what was asked and given, and each part right or wrong. */
    placed?: { ask: PlacedAsk; given: PlacedGiven | null; marks: PlacedMarks & { part: number }; allOrNothing: boolean };
    waiting?: boolean;
    comment?: string | null;
    /**
     * Fill in the blanks: the boxes, what was written, each blank right or
     * wrong (the grade's once submitted, else checked on what's saved), the
     * right answers, and the key in words.
     */
    blanks?: BlankLayout[];
    blankAnswers?: string[] | null;
    blankResults?: boolean[] | null;
    blanksShown?: string[];
    blankKey?: string[];
    /** All that apply: the boxes ticked, the right ones, and the points earned (once graded). */
    choiceIds: string[] | null;
    correctChoiceIds: string[] | null;
    earned: number | null;
    typedAnswer: string | null;
    typedUnit: string | null;
    correct: boolean | null;
    offPart: OffPart | null;
    numberKey: string | null;
    /** Its pictures (the teacher's own question), by picture id. */
    pictures: PictureMap;
    /** Its shared passage (K5), as the student was given it. */
    passage?: ShownPassage;
  }[];
  /**
   * excused: shown greyed, not counted: a "left" the database excused
   * (reference-sheet blip), or a "reloaded". The "left" a reload excused is
   * left out; its "reloaded" stands for it.
   */
  events: { id: number; kind: string; at: string; detail: Record<string, unknown>; excused: boolean }[];
};

/** One student's paper: their answers with right and wrong, and the event timeline. */
export async function getTestPaper(content: ClassWork, testId: string, attemptId: string): Promise<PaperView | null> {
  if (!isUuid(testId) || !isUuid(attemptId)) return null;
  const test = content.tests.find((t) => t.testId === testId);
  if (!test) return null;
  await io();
  const supabase = await createClient({ showTestStudent: true });
  const { data: at, error } = await supabase
    .from("assessment_attempts")
    .select("id, assignment_id, student_id, status, started_at, deadline_at, submitted_at, time_multiplier, paused_at, attempt_number, paper, paper_version")
    .eq("id", attemptId)
    .maybeSingle();
  if (error) throw new Error("Could not load this paper.");
  if (!at || !test.assignments.some((a) => a.id === at.assignment_id)) return null;
  const [items, answers, score, events, name, overrides, siblings, cell, period] = await Promise.all([
    supabase.from("assessment_attempt_items").select("position, question_id, choice_order, points").eq("attempt_id", attemptId).order("position"),
    supabase.from("assessment_answers").select("question_id, choice_id, choice_ids, typed_answer, typed_unit, blank_answers, given, flagged").eq("attempt_id", attemptId),
    supabase.from("assessment_attempt_scores").select("points_earned, points_possible, score_percent, item_results, to_grade").eq("attempt_id", attemptId).maybeSingle(),
    supabase.from("assessment_events").select("id, kind, occurred_at, detail, excuses_event_id").eq("attempt_id", attemptId).order("id"),
    supabase.from("profiles").select("display_name").eq("id", at.student_id).maybeSingle(),
    supabase
      .from("assessment_score_overrides")
      .select("attempt_id, score_percent, note, created_at, id")
      .eq("student_id", at.student_id)
      .order("id", { ascending: false }),
    supabase
      .from("assessment_attempts")
      .select("id, student_id, attempt_number, status, practice, paper, paper_version")
      .eq("assignment_id", at.assignment_id)
      .eq("student_id", at.student_id)
      .order("attempt_number"),
    supabase
      .from("test_gradebook_cells")
      .select("counted_attempt_id")
      .eq("assessment_assignment_id", at.assignment_id)
      .eq("student_id", at.student_id)
      .maybeSingle(),
    supabase.from("assessment_assignments").select("attempt_counts").eq("id", at.assignment_id).maybeSingle(),
  ]);
  if (items.error || answers.error || score.error || events.error || overrides.error || siblings.error || cell.error || period.error) {
    throw new Error("Could not load this paper.");
  }
  const siblingIds = (siblings.data ?? []).map((x) => x.id as string);
  const siblingScores = siblingIds.length
    ? await supabase.from("assessment_attempt_scores").select("attempt_id, score_percent, to_grade").in("attempt_id", siblingIds)
    : { data: [] as Record<string, unknown>[], error: null };
  if (siblingScores.error) throw new Error("Could not load this paper.");
  // The newest override per attempt (null percent: the computed score again).
  const newest = new Map<string, Record<string, unknown>>();
  for (const o of overrides.data ?? []) if (!newest.has(o.attempt_id as string)) newest.set(o.attempt_id as string, o);
  const effective = (attempt: string, computed: number | null) => {
    const o = newest.get(attempt);
    return o && o.score_percent !== null ? Number(o.score_percent) : computed;
  };
  const computedFor = new Map((siblingScores.data ?? []).map((x) => [x.attempt_id as string, Number(x.to_grade ?? 0) > 0 ? null : num(x.score_percent)]));
  const mine = newest.get(attemptId);
  const rule = toAttemptCounts(period.data?.attempt_counts);
  const countedId = (cell.data?.counted_attempt_id as string | null) ?? null;
  const all = (siblings.data ?? []).map(toCountedAttempt);
  const counting = countingIds(rule, all, countedId);
  const questionIds = (items.data ?? []).map((i) => i.question_id as string);
  const [prompts, choices, keys, choiceKeys, blankKeys, specs, notes] = await Promise.all([
    supabase.from("questions").select("id, prompt, prompt_html, answer_type").in("id", questionIds),
    supabase.from("question_choices").select("id, question_id, body, body_html").in("question_id", questionIds),
    supabase.from("question_answer_keys").select("question_id, correct_choice_id, part_points").in("question_id", questionIds),
    supabase.from("question_choice_keys").select("question_id, choice_id").in("question_id", questionIds),
    supabase
      .from("question_blank_keys")
      .select(BLANK_KEY_COLUMNS)
      .in("question_id", questionIds)
      .order("position"),
    supabase.from("question_specs").select("question_id, spec").in("question_id", questionIds),
    supabase.from("assessment_answer_grades").select("question_id, comment").eq("attempt_id", attemptId),
  ]);
  if (prompts.error || choices.error || keys.error || choiceKeys.error || blankKeys.error || specs.error || notes.error) throw new Error("Could not load this paper.");
  const typeOf = new Map((prompts.data ?? []).map((q) => [q.id as string, toAnswerType(q.answer_type)]));
  const specOf = new Map((specs.data ?? []).map((x) => [x.question_id as string, x.spec]));
  const noteOf = new Map((notes.data ?? []).map((x) => [x.question_id as string, x.comment as string | null]));
  const blankRows = (blankKeys.data ?? []) as (BlankKey & { question_id: string })[];
  const blanksOf = new Map<string, BlankKey[]>();
  for (const q of prompts.data ?? []) if (q.answer_type === "blanks") blanksOf.set(q.id as string, blankRows.filter((k) => k.question_id === q.id));
  const numberIds = new Set((prompts.data ?? []).filter((q) => q.answer_type === "number").map((q) => q.id as string));
  const multiIds = new Set((prompts.data ?? []).filter((q) => q.answer_type === "choices").map((q) => q.id as string));
  const rightSet = (q: string) => (choiceKeys.data ?? []).filter((k) => k.question_id === q).map((k) => k.choice_id as string);
  const numbers = await loadNumberSpecs(supabase, [...numberIds]);
  if (!numbers) throw new Error("Could not load this paper.");
  const graded = new Map(
    (((score.data?.item_results as Record<string, unknown>[] | null) ?? []) as Record<string, unknown>[]).map((r) => [r.question_id as string, r]),
  );
  const prompt = new Map((prompts.data ?? []).map((q) => [q.id as string, q.prompt as string]));
  const choice = new Map((choices.data ?? []).map((c) => [c.id as string, c.body as string]));
  const promptHtml = new Map((prompts.data ?? []).map((q) => [q.id as string, (q.prompt_html as string | null) ?? null]));
  const choiceHtml = new Map((choices.data ?? []).map((c) => [c.id as string, (c.body_html as string | null) ?? null]));
  const key = new Map((keys.data ?? []).map((k) => [k.question_id as string, k.correct_choice_id as string]));
  // The last word on each answer: did it come in after the lock?
  const lateAnswers = new Map(
    (events.data ?? []).filter((e) => e.kind === "answered").map((e) => {
      const d = (e.detail ?? {}) as { question_id?: string; held_up?: boolean };
      return [d.question_id, d.held_up === true] as const;
    }),
  );
  const answer = new Map((answers.data ?? []).map((a) => [a.question_id as string, a]));
  const pictured = (items.data ?? [])
    .filter((i) => hasPictures(prompt.get(i.question_id as string)) || typeOf.get(i.question_id as string) === "click" || (i.choice_order as string[]).some((id) => hasPictures(choice.get(id))))
    .map((i) => i.question_id as string);
  const [pictures, passages] = await Promise.all([
    picturesFor(supabase, pictured),
    passagesFor(supabase, (items.data ?? []).map((i) => i.question_id as string)),
  ]);
  const placedView = (id: string, saved: unknown) => {
    const type = typeOf.get(id);
    const spec = specOf.get(id) as PlacedSpec | undefined;
    if (!isPlaced(type) || !spec) return {};
    const given = (saved as PlacedGiven | null | undefined) ?? null;
    const allOrNothing = (keys.data ?? []).some((k) => k.question_id === id && k.part_points === false);
    return { placed: { ask: placedAsk(type, spec, attemptId), given, marks: checkPlaced(type, spec, given), allOrNothing } };
  };
  const multiplier = Number(at.time_multiplier);
  return {
    attemptId,
    studentName: (name.data?.display_name as string | undefined) ?? "Unknown student",
    status: at.status as PaperView["status"],
    pausedAt: (at.paused_at as string | null) ?? null,
    attemptNumber: Number(at.attempt_number),
    startedAt: at.started_at as string,
    deadlineAt: at.deadline_at as string,
    submittedAt: (at.submitted_at as string | null) ?? null,
    extraTime: multiplier > 1 ? multiplier : null,
    pointsEarned: num(score.data?.points_earned),
    pointsPossible: num(score.data?.points_possible),
    pages: (await answerPagesOf(supabase, [attemptId], 3600)).get(attemptId) ?? [],
    toGrade: Number(score.data?.to_grade ?? 0),
    studentId: at.student_id as string,
    assignmentId: at.assignment_id as string,
    scorePercent: effective(attemptId, Number(score.data?.to_grade ?? 0) > 0 ? null : num(score.data?.score_percent)),
    computedPercent: num(score.data?.score_percent),
    override: mine ? { percent: num(mine.score_percent), note: mine.note as string, at: mine.created_at as string } : null,
    paper: Boolean(at.paper),
    paperVersion: at.paper_version === null || at.paper_version === undefined ? null : Number(at.paper_version),
    attemptCounts: rule,
    countedNote: countedNote(rule, all, countedId),
    attempts: all.map((x) => ({
      id: x.id,
      number: x.number,
      label: attemptLabel(x),
      status: x.status,
      scorePercent: effective(x.id, computedFor.get(x.id) ?? null),
      counts: counting.has(x.id),
    })),
    questions: (items.data ?? []).map((i) => {
      const a = answer.get(i.question_id as string);
      return {
        position: i.position as number,
        prompt: prompt.get(i.question_id as string) ?? "",
        promptHtml: promptHtml.get(i.question_id as string) ?? null,
        points: Number(i.points),
        choices: (i.choice_order as string[]).map((id) => ({ id, body: choice.get(id) ?? "", body_html: choiceHtml.get(id) ?? null })),
        choiceId: (a?.choice_id as string | null | undefined) ?? null,
        correctChoiceId: key.get(i.question_id as string) ?? null,
        flagged: Boolean(a?.flagged),
        late: lateAnswers.get(i.question_id as string) ?? false,
        questionId: i.question_id as string,
        answerType: typeOf.get(i.question_id as string) ?? "choice",
        ...(isGraded(typeOf.get(i.question_id as string))
          ? {
              ask: (typeOf.get(i.question_id as string) === "written" ? writtenAsk : paperAsk)(specOf.get(i.question_id as string)),
              given: (a?.given as Given | null | undefined) ?? null,
              waiting: graded.get(i.question_id as string)?.waiting === true,
              comment: noteOf.get(i.question_id as string) ?? null,
            }
          : {}),
        ...placedView(i.question_id as string, a?.given),
        choiceIds: (a?.choice_ids as string[] | null | undefined) ?? null,
        correctChoiceIds: multiIds.has(i.question_id as string) ? rightSet(i.question_id as string) : null,
        earned: (() => {
          const g = graded.get(i.question_id as string);
          return g && g.points !== undefined && g.points !== null ? Number(g.points) : null;
        })(),
        typedAnswer: (a?.typed_answer as string | null | undefined) ?? null,
        typedUnit: (a?.typed_unit as string | null | undefined) ?? null,
        ...numberVerdict(graded.get(i.question_id as string), numbers.get(i.question_id as string), a),
        numberKey: numbers.has(i.question_id as string) ? numberKeySummary(numbers.get(i.question_id as string)!) : null,
        ...blanksView(blanksOf.get(i.question_id as string), graded.get(i.question_id as string), a),
        pictures: pictures[i.question_id as string] ?? {},
        ...(passages.has(i.question_id as string) ? { passage: passages.get(i.question_id as string) } : {}),
      };
    }),
    events: (() => {
      const excused = new Set((events.data ?? []).flatMap((e) => (e.excuses_event_id ? [String(e.excuses_event_id)] : [])));
      return (events.data ?? [])
        .filter(
          (e) =>
            e.kind !== "answered" &&
            !hiddenByReload({ kind: e.kind, reason: (e.detail as Record<string, unknown> | null)?.reason, excused: excused.has(String(e.id)) }),
        )
        .map((e) => ({
          id: e.id as number,
          kind: e.kind as string,
          at: e.occurred_at as string,
          detail: (e.detail ?? {}) as Record<string, unknown>,
          excused: excused.has(String(e.id)) || e.kind === "reloaded",
        }));
    })(),
  };
}

/**
 * Fill in the blanks on the results page: each blank's most common wrong
 * answer on the submitted papers (the same answer with other spaces, or
 * other capitals where capitals don't matter, counts as one).
 */
async function blankWrongs(
  supabase: Awaited<ReturnType<typeof createClient>>,
  questionIds: string[],
  attemptIds: string[],
): Promise<Map<string, { n: number; answer: string; count: number }[]>> {
  const out = new Map<string, { n: number; answer: string; count: number }[]>();
  if (!questionIds.length || !attemptIds.length) return out;
  const keys = await supabase
    .from("question_blank_keys")
    .select(BLANK_KEY_COLUMNS)
    .in("question_id", questionIds)
    .order("position");
  if (keys.error) throw new Error("Could not load the results.");
  const rows = (keys.data ?? []) as (BlankKey & { question_id: string })[];
  const blankQs = [...new Set(rows.map((k) => k.question_id))];
  if (!blankQs.length) return out;
  const answers = await supabase
    .from("assessment_answers")
    .select("question_id, blank_answers")
    .in("attempt_id", attemptIds)
    .in("question_id", blankQs)
    .not("blank_answers", "is", null);
  const accepted = await supabase.from("question_accepted_answers").select("question_id, position, match_key").in("question_id", blankQs);
  if (answers.error || accepted.error) throw new Error("Could not load the results.");
  const isAccepted = new Set((accepted.data ?? []).map((a) => `${a.question_id} ${a.position} ${a.match_key}`));
  for (const q of blankQs) {
    const specs = rows.filter((k) => k.question_id === q).map(specFromKey);
    const tally = specs.map(() => new Map<string, { answer: string; count: number }>());
    for (const a of answers.data ?? []) {
      if (a.question_id !== q) continue;
      const written = (a.blank_answers as string[]) ?? [];
      const { results } = checkBlanks(specs, written);
      specs.forEach((b, i) => {
        const text = blankText(written[i]);
        if (results[i] || !text) return;
        const folded = foldText(text);
        const group = b.matchCase ? folded : folded.toLowerCase();
        // Accepted after the test: it counts as right now.
        if (isAccepted.has(`${q} ${i + 1} ${group}`)) return;
        const seen = tally[i].get(group);
        tally[i].set(group, { answer: seen?.answer ?? text, count: (seen?.count ?? 0) + 1 });
      });
    }
    const top = tally.flatMap((t, i) => {
      const best = [...t.values()].sort((x, y) => y.count - x.count || x.answer.localeCompare(y.answer))[0];
      return best ? [{ n: i + 1, ...best }] : [];
    });
    if (top.length) out.set(q, top);
  }
  return out;
}

/** A Fill in the blanks question on the teacher's paper (nothing for other questions). */
function blanksView(keys: BlankKey[] | undefined, graded: Record<string, unknown> | undefined, answer: Record<string, unknown> | undefined) {
  if (!keys) return {};
  const specs = keys.map(specFromKey);
  const written = (answer?.blank_answers as string[] | null | undefined) ?? null;
  const gradedResults = graded?.blank_results as boolean[] | null | undefined;
  const results = Array.isArray(gradedResults) ? gradedResults : written ? checkBlanks(specs, written).results : null;
  return {
    blanks: layoutOf(specs),
    blankAnswers: written,
    blankResults: results,
    blanksShown: specs.map(shownAnswer),
    blankKey: keys.map(blankKeyLine),
    ...(graded && typeof graded.correct === "boolean" ? {} : written ? { correct: checkBlanks(specs, written).isCorrect } : {}),
  };
}

/** An attempt row (id, attempt_number, status, practice, paper, paper_version) for counting. */
function toCountedAttempt(x: Record<string, unknown>): CountedAttempt {
  return {
    id: x.id as string,
    number: Number(x.attempt_number),
    status: x.status as string,
    practice: Boolean(x.practice),
    paper: Boolean(x.paper),
    paperVersion: x.paper_version === null || x.paper_version === undefined ? null : Number(x.paper_version),
  };
}

const offPartOf = (v: unknown): OffPart | null => (v === "number" || v === "sig_figs" || v === "units" ? v : null);

/**
 * A number answer's verdict: the grade's once submitted (what counted), or,
 * while the attempt is in progress, the same check run on what's saved so
 * far. Null when there's nothing to judge.
 */
function numberVerdict(
  graded: Record<string, unknown> | undefined,
  spec: NumberSpec | undefined,
  answer: Record<string, unknown> | undefined,
): { correct: boolean | null; offPart: OffPart | null } {
  if (graded && typeof graded.correct === "boolean") return { correct: graded.correct, offPart: offPartOf(graded.off_part) };
  const typed = (answer?.typed_answer as string | null | undefined) ?? null;
  if (!spec || !typed) return { correct: null, offPart: null };
  const r = checkNumber(spec, typed, (answer?.typed_unit as string | null | undefined) ?? null);
  return { correct: r.isCorrect, offPart: r.offPart };
}
