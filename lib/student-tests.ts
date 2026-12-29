import { isGraded } from "@/lib/graded-answers";
import { isPlaced, type PlacedMarks } from "@/lib/placed-answers";
import { toAnswerType, type AnswerType } from "@/lib/question-types";
import { resultPassages, type ShownPassage } from "@/lib/passages";
import { io } from "next/cache";
import type { BlankLayout } from "@/lib/blanks-answer";
import type { PictureMap } from "@/lib/question-pictures";
import { resultPictures } from "@/lib/question-pictures-data";
import { isUuid } from "@/lib/classes";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";
import { plainToRichText } from "@/lib/rich-text";
import { toAttemptCounts, type AttemptCounts } from "@/lib/gradebook";
import { readRubric, type Rubric } from "@/lib/rubric";
import { toFinished, toScoreParts, toSoFar, type FinishedAttempt, type ScoreParts, type SoFar } from "@/lib/score-so-far";
import type { HandGraded } from "@/lib/test-sitting";
import { createClient } from "@/lib/supabase/server";
import { filesFor } from "@/lib/content-files-data";
import { resourcesBeside, type LinkedResource } from "@/lib/resources-data";
import type { FileMap } from "@/lib/rich-render";
import type { ReleaseRule, TestKind } from "@/lib/test-rules";
import type { OffPart, ShownAnswer } from "@/lib/number-answer";

// The signed-in student's tests (docs/redesign-phase-8-plan.md, 8a), from the
// my_tests view (their active periods only; scores only once released). Call
// after requireUser(), inside a <Suspense> boundary.

export type MyTestStatus = "upcoming" | "open" | "in_progress" | "submitted" | "closed";

export type MyTest = {
  periodTestId: string;
  courseId: string;
  unitId: string | null;
  activityPosition: number;
  title: string;
  kind: TestKind;
  testId: string;
  /** The time limit with their extra time. */
  minutes: number;
  /** Whether they have extra time on it. */
  extraTime: boolean;
  /** Questions each student gets (a random block counts as its N). */
  questions: number;
  graded: boolean;
  opensAt: string;
  /** Their own close time (with extra time); null: open until the teacher closes it. */
  closesAt: string | null;
  sheets: SheetId[];
  release: ReleaseRule;
  status: MyTestStatus;
  attemptId: string | null;
  submittedAt: string | null;
  released: boolean;
  scorePercent: number | null;
  pointsEarned: number | null;
  pointsPossible: number | null;
  /** Attempts used (practice retakes aren't counted). */
  attemptsUsed: number;
  /** The period's attempts, or more for this student (8c); null = unlimited. */
  attemptsAllowed: number | null;
  /** Another attempt is left and their window is open (maybe after a wait: nextAttemptAt). */
  anotherAttempt: boolean;
  /** The wait between attempts ends then (null: no wait). */
  nextAttemptAt: string | null;
  /** After the lock: they may retake it for practice (not counted). */
  practiceRetake: boolean;
  /** Their latest attempt is a practice retake. */
  practice: boolean;
  attemptCounts: AttemptCounts;
  /** The attempt whose score counts: null until the results are released. */
  countedAttemptId: string | null;
  /** Points the class's late policy took off the counted attempt (once released; step 6). */
  lateDeduction: number;
  /** Their teacher excused them: nothing to take, and it doesn't count. */
  excused: boolean;
};

const COLUMNS =
  "assessment_assignment_id, assessment_id, course_id, unit_id, activity_position, title, kind, time_limit_minutes, my_time_limit_minutes, graded, opens_at, my_close_at, reference_sheet_ids, results_release, status, attempt_id, submitted_at, released, score_percent, points_earned, points_possible, question_count, attempts_used, attempts_allowed, another_attempt, attempt_counts, counted_attempt_id, late_deduction, next_attempt_at, practice_retake, practice, excused";

type Row = Record<string, unknown>;

function toMyTest(r: Row): MyTest {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    periodTestId: r.assessment_assignment_id as string,
    courseId: r.course_id as string,
    unitId: r.unit_id as string | null,
    activityPosition: r.activity_position as number,
    title: r.title as string,
    kind: r.kind as TestKind,
    testId: r.assessment_id as string,
    minutes: r.my_time_limit_minutes as number,
    extraTime: (r.my_time_limit_minutes as number) > (r.time_limit_minutes as number),
    questions: Number(r.question_count ?? 0),
    graded: Boolean(r.graded),
    opensAt: r.opens_at as string,
    closesAt: (r.my_close_at as string | null) ?? null,
    sheets: allowedSheets(r.reference_sheet_ids),
    release: r.results_release as ReleaseRule,
    status: r.status as MyTestStatus,
    attemptId: r.attempt_id as string | null,
    submittedAt: r.submitted_at as string | null,
    released: Boolean(r.released),
    scorePercent: num(r.score_percent),
    pointsEarned: num(r.points_earned),
    pointsPossible: num(r.points_possible),
    attemptsUsed: Number(r.attempts_used ?? 0),
    attemptsAllowed: r.attempts_allowed === null ? null : Number(r.attempts_allowed ?? 1),
    anotherAttempt: Boolean(r.another_attempt),
    nextAttemptAt: (r.next_attempt_at as string | null) ?? null,
    practiceRetake: Boolean(r.practice_retake),
    practice: Boolean(r.practice),
    attemptCounts: toAttemptCounts(r.attempt_counts),
    countedAttemptId: (r.counted_attempt_id as string | null) ?? null,
    lateDeduction: Number(r.late_deduction ?? 0),
    excused: r.excused === true,
  };
}

/** Every test in the student's active periods (from a week before it opens is up to the caller). */
export async function getMyTests(): Promise<MyTest[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("my_tests").select(COLUMNS);
  if (error) throw new Error("Could not load your tests.");
  return (data ?? []).map(toMyTest);
}

/** One of the student's tests, or null. */
export async function getMyTest(periodTestId: string): Promise<MyTest | null> {
  if (!isUuid(periodTestId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("my_tests").select(COLUMNS).eq("assessment_assignment_id", periodTestId).maybeSingle();
  if (error) throw new Error("Could not load this test.");
  return data ? toMyTest(data) : null;
}

/** An attempt's page is on its way to them. The id lets this page, and no other, take a little longer to load. */
export async function pageAskedFor(attemptId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("assessment_page_asked", { p_attempt_id: attemptId });
  return typeof data === "string" ? data : null;
}

/** The test's instructions for the start page (students may read a test in their period). */
/** What the start page says before the clock starts: the instructions, one question at a time, and whether an access code is asked. */
export type TestStartInfo = {
  instructionsHtml: string | null;
  instructionsFiles: FileMap;
  oneAtATime: boolean;
  allowBack: boolean;
  needsCode: boolean;
  /** Whether the teacher grades none, some or all of its questions. */
  handGraded: HandGraded;
  /** Leaving locks them out until the teacher lets them back in. */
  lockOnLeave: boolean;
  /** Visible resources shown with it (R3): "Study first: …". */
  resources: LinkedResource[];
};

export async function getTestStartInfo(testId: string, periodTestId: string): Promise<TestStartInfo> {
  await io();
  const supabase = await createClient();
  const [{ data }, code, hand, resources] = await Promise.all([
    supabase.from("assessments").select("instructions, instructions_html, one_at_a_time, allow_back, lock_on_leave").eq("id", testId).maybeSingle(),
    supabase.rpc("assessment_needs_code", { p_assignment_id: periodTestId }),
    supabase.rpc("my_test_hand_graded", { p_assignment_id: periodTestId }),
    resourcesBeside(supabase, "assessment_id", testId),
  ]);
  const html = (data?.instructions_html as string | null | undefined) ?? null;
  const plain = (data?.instructions as string | null | undefined) ?? null;
  return {
    instructionsHtml: html && html.trim() !== "" ? html : plain ? plainToRichText(plain) : null,
    instructionsFiles: await filesFor(supabase, html),
    oneAtATime: Boolean(data?.one_at_a_time),
    allowBack: data?.allow_back !== false,
    needsCode: code.data === true,
    handGraded: hand.data === "some" || hand.data === "all" ? hand.data : "none",
    lockOnLeave: data?.lock_on_leave !== false,
    resources,
  };
}

/** Whether the teacher shows the answers in this period (they still wait until it has closed for everyone). */
export async function getShowsAnswers(periodTestId: string): Promise<boolean> {
  if (!isUuid(periodTestId)) return false;
  await io();
  const supabase = await createClient();
  const { data } = await supabase.from("assessment_assignments").select("show_answers").eq("id", periodTestId).maybeSingle();
  return Boolean(data?.show_answers);
}

export type MyResult = {
  status: "in_progress" | "submitted" | "submitted_by_timer" | "submitted_by_teacher";
  submittedAt: string | null;
  released: boolean;
  /** Submitted, and the teacher still has answers to grade. */
  beingGraded: boolean;
  /** Then, their points on the questions scored right away (when the score itself could be shown). */
  soFar?: SoFar | null;
  /** Their other attempts still being graded, newest first, when one could still change the score. */
  othersSoFar?: SoFar[];
  /** The average counts: their finished attempts, newest first. */
  finished?: FinishedAttempt[];
  /** Which attempt counts (with a released result). */
  attemptCounts?: AttemptCounts | null;
  /** A final score with answers the teacher graded: its two parts. */
  parts?: ScoreParts | null;
  attemptNumber?: number | null;
  pointsEarned: number | null;
  pointsPossible: number | null;
  scorePercent: number | null;
  /** The teacher set this score. */
  overridden: boolean;
  /** Percent off for being late: the points and percent here are before it. */
  lateDeduction: number;
  /** Its class has ended and the teacher keeps the questions. */
  questionsPutAway?: boolean;
  /** Then, what the teacher wrote on each answer. */
  notes?: { position: number; comment: string }[];
  /** Answers scored with a rubric, by position: these come with the score, whether or not the answers are shown. */
  rubrics?: { position: number; points: number; earned: number | null; comment: string | null; rubric: Rubric; rows: unknown; comments: unknown }[];
  answers:
    | {
        position: number;
        prompt: string;
        promptHtml?: string | null;
        points: number;
        choices: { id: string; body: string; body_html?: string | null }[];
        choiceId: string | null;
        /** Null for a number question. */
        correctChoiceId: string | null;
        correct: boolean;
        answerType: AnswerType;
        /** A question the teacher grades: what it asked for, what they gave, and the comment. */
        ask?: unknown;
        given?: unknown;
        /** Matching, order, sort, click the picture: each part right or wrong, and the right answers. */
        placed?: PlacedMarks | null;
        comment?: string | null;
        /** What the choices they picked say, by choice, and the explanation (shown with the answers). */
        choiceFeedback?: Record<string, string> | null;
        explanation?: string | null;
        explanationHtml?: string | null;
        /** No points for it (a practice retake). */
        ungraded?: boolean;
        /** Fill in the blanks: the boxes, what was written, each blank right or wrong, the right answers. */
        blanks?: BlankLayout[];
        blankAnswers?: string[] | null;
        blankResults?: boolean[] | null;
        blanksShown?: string[] | null;
        /** All that apply: the boxes ticked, the right ones, and the points this answer earned (part points). */
        choiceIds?: string[] | null;
        correctChoiceIds?: string[] | null;
        earned?: number | null;
        /** A number question: what was typed (the plain form), its unit, the first part that was off, and the answer shown. */
        typedAnswer: string | null;
        typedUnit: string | null;
        offPart: OffPart | null;
        numberAnswer: ShownAnswer | null;
        /** The question's pictures, by picture id. */
        pictures?: PictureMap;
        /** Its shared passage (K5), as the student saw it. */
        passage?: ShownPassage;
      }[]
    | null;
};

/** The student's result for an attempt: the score once released; each answer when the teacher shows them. */
export async function getMyResult(attemptId: string): Promise<MyResult | null> {
  if (!isUuid(attemptId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_result", { p_attempt_id: attemptId });
  if (error || !data) return null;
  return withResultPictures(supabase, attemptId, toResult(data as Row));
}

/** Adds each answer's pictures (when the result shows answers and they have any). */
export async function withResultPictures(supabase: Awaited<ReturnType<typeof createClient>>, attemptId: string, result: MyResult): Promise<MyResult> {
  if (!result.answers) return result;
  const [pictures, passages] = await Promise.all([
    resultPictures(supabase, attemptId, result.answers),
    resultPassages(supabase, attemptId),
  ]);
  for (const a of result.answers) {
    if (pictures[a.position]) a.pictures = pictures[a.position];
    if (passages[a.position]) a.passage = passages[a.position];
  }
  return result;
}

export function toResult(r: Row): MyResult {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const answers = r.answers as Row[] | null | undefined;
  return {
    status: r.status as MyResult["status"],
    submittedAt: (r.submitted_at as string | null) ?? null,
    released: Boolean(r.released),
    beingGraded: r.being_graded === true,
    soFar: toSoFar(r.so_far),
    othersSoFar: ((r.others_so_far as unknown[] | null | undefined) ?? []).flatMap((x) => toSoFar(x) ?? []),
    finished: toFinished(r.finished),
    attemptCounts: r.attempt_counts ? toAttemptCounts(r.attempt_counts) : null,
    parts: toScoreParts(r.parts),
    attemptNumber: num(r.attempt_number),
    pointsEarned: num(r.points_earned),
    pointsPossible: num(r.points_possible),
    scorePercent: num(r.score_percent),
    overridden: Boolean(r.overridden),
    lateDeduction: num(r.late_deduction) ?? 0,
    questionsPutAway: r.questions_put_away === true,
    notes: ((r.notes as Row[] | null | undefined) ?? []).map((n) => ({ position: Number(n.position), comment: String(n.comment) })),
    rubrics: ((r.rubrics as Row[] | undefined) ?? []).flatMap((x) => {
      const rubric = readRubric(x.rubric);
      return rubric ? [{ position: x.position as number, points: Number(x.points), earned: num(x.points_earned), comment: (x.comment as string | null) || null, rubric, rows: x.earned, comments: x.comments }] : [];
    }),
    answers: answers
      ? answers.map((a) => ({
          position: a.position as number,
          prompt: a.prompt as string,
          promptHtml: (a.prompt_html as string | null | undefined) ?? null,
          points: Number(a.points),
          choices: a.choices as { id: string; body: string; body_html?: string | null }[],
          choiceId: (a.choice_id as string | null) ?? null,
          correctChoiceId: (a.correct_choice_id as string | null) ?? null,
          correct: Boolean(a.correct),
          choiceFeedback: (a.choice_feedback as Record<string, string> | null | undefined) ?? null,
          explanation: (a.explanation as string | null | undefined) ?? null,
          explanationHtml: (a.explanation_html as string | null | undefined) ?? null,
          answerType: toAnswerType(a.answer_type),
          ...(isGraded(a.answer_type as string) ? { ask: a.ask, given: a.given, comment: (a.comment as string | null) ?? null, ungraded: a.ungraded === true } : {}),
          ...(isPlaced(a.answer_type as string) ? { ask: a.ask, given: a.given, placed: (a.placed as PlacedMarks | null) ?? null } : {}),
          choiceIds: (a.choice_ids as string[] | null | undefined) ?? null,
          correctChoiceIds: (a.correct_choice_ids as string[] | null | undefined) ?? null,
          earned: num(a.earned),
          typedAnswer: (a.typed_answer as string | null) ?? null,
          typedUnit: (a.typed_unit as string | null) ?? null,
          offPart: a.off_part === "number" || a.off_part === "sig_figs" || a.off_part === "units" ? a.off_part : null,
          numberAnswer: (a.number_answer as ShownAnswer | null) ?? null,
          ...(a.answer_type === "blanks"
            ? {
                answerType: "blanks" as const,
                blanks: (a.blanks as BlankLayout[] | null) ?? [],
                blankAnswers: (a.blank_answers as string[] | null) ?? null,
                blankResults: (a.blank_results as boolean[] | null) ?? null,
                blanksShown: (a.blanks_shown as string[] | null) ?? null,
              }
            : {}),
        }))
      : null,
  };
}
