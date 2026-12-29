import { pointsWord, pts } from "@/lib/after-score";
import { gradeText } from "@/lib/class-grade";
import { toAttemptCounts, type AttemptCounts } from "@/lib/gradebook";

// The score so far (docs/review/score-so-far.md): while a teacher still has
// answers to grade on a quiz or test, the student's points on the questions
// scored right away, and how many are left. The database works it out
// (private.score_so_far) and sends nothing else about the paper. Points only:
// a percent or a letter would look like a grade. Pure, safe in client code.

export type SoFar = {
  kind: "quiz" | "test";
  earned: number;
  possible: number;
  /** Questions scored right away, and questions the teacher grades. */
  scored: number;
  waiting: number;
  waitingPoints: number;
  /** The numbers of the ones still being graded. */
  numbers: number[];
  attempt: number;
  attempts: number;
  attemptCounts: AttemptCounts;
  teacher: string | null;
  /** It will count in the class grade. */
  counts: boolean;
  /** Handed in late, in a class that takes points off. */
  late: boolean;
};

type Row = Record<string, unknown>;

/** Null when there's none to show, or it isn't as expected. */
export function toSoFar(raw: unknown): SoFar | null {
  const r = raw as Row | null | undefined;
  if (!r || typeof r !== "object" || !(Number(r.scored) > 0) || !(Number(r.waiting) > 0)) return null;
  return {
    kind: r.kind === "test" ? "test" : "quiz",
    earned: Number(r.earned),
    possible: Number(r.possible),
    scored: Number(r.scored),
    waiting: Number(r.waiting),
    waitingPoints: Number(r.waiting_points),
    numbers: ((r.waiting_numbers as unknown[] | null) ?? []).map(Number),
    attempt: Number(r.attempt_number ?? 1),
    attempts: Number(r.attempts ?? 1),
    attemptCounts: toAttemptCounts(r.attempt_counts),
    teacher: (r.teacher as string | null) || null,
    counts: r.counts === true,
    late: r.late === true,
  };
}

const questions = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;
/** More numbers than this are a wall of digits. */
const MOST_NUMBERS = 8;

/** "36 of 40 points". */
export const soFarPoints = (s: Pick<SoFar, "earned" | "possible">) => `${pts(s.earned)} of ${pointsWord(s.possible)}`;
/** "2 questions still being graded", for a row on Grades. */
export const stillGrading = (s: Pick<SoFar, "waiting">) => `${questions(s.waiting)} still being graded`;

/** The two lines under it: what's scored, and what isn't yet. */
export function soFarLines(s: SoFar): { scored: [string, string]; waiting: [string, string] } {
  const which = s.numbers.length > 0 && s.numbers.length <= MOST_NUMBERS ? ` (${new Intl.ListFormat("en-US").format(s.numbers.map(String))})` : "";
  return {
    scored: [`${questions(s.scored)} scored:`, soFarPoints(s)],
    waiting: [`${stillGrading(s)}${which}:`, pointsWord(s.waitingPoints)],
  };
}

/** "Your score so far", or "Attempt 2 so far". `your`: "your", or "Kim’s" for an observer. */
export const soFarTitle = (s: Pick<SoFar, "attempt" | "attempts">, your = "your") => (s.attempts > 1 ? `Attempt ${s.attempt} so far` : `${your[0].toUpperCase()}${your.slice(1)} score so far`);

/** What happens next, in a sentence or two. */
export function soFarNext(s: SoFar, your = "your"): string {
  const then =
    s.attempts > 1 && s.attemptCounts === "highest"
      ? `, and then the ${s.attempts === 2 ? "higher of the two scores" : "highest score"} counts`
      : s.attempts > 1 && s.attemptCounts === "average"
        ? `, and then the average of ${your} attempts counts`
        : s.counts
          ? `, and the ${s.kind} counts in ${your} class grade after that`
          : "";
  return `This isn’t ${your} final score. ${s.teacher ?? "The teacher"} is grading the rest${then}.${s.late ? " It was handed in late, so points may come off the final score." : ""}`;
}

/** A finished attempt, when the average counts: one part of it. */
export type FinishedAttempt = { attempt: number; earned: number; possible: number; percent: number; overridden: boolean; lateDeduction: number };

export const toFinished = (raw: unknown): FinishedAttempt[] =>
  ((raw as Row[] | null | undefined) ?? []).map((r) => ({
    attempt: Number(r.attempt_number),
    earned: Number(r.points_earned),
    possible: Number(r.points_possible),
    percent: Number(r.score_percent),
    overridden: r.overridden === true,
    lateDeduction: Number(r.late_deduction ?? 0),
  }));

/** One attempt's score as the database gives it, before `lateDeduction` percent comes off for being late. */
export type AttemptScore = Omit<FinishedAttempt, "attempt">;

const scoreWords = (earned: number, possible: number, percent: number) => `${pts(earned)} / ${pts(possible)} points · ${gradeText(percent)}`;

/** "7.2 / 8 points · 90%": what counts, after anything taken off for being late. The same meaning wherever a score is shown big. */
export function finishedText(f: AttemptScore): string {
  if (f.overridden) return `${gradeText(f.percent)} (set by your teacher)`;
  if (!(f.lateDeduction > 0)) return scoreWords(f.earned, f.possible, f.percent);
  const percent = f.percent - f.lateDeduction;
  return scoreWords((f.possible * percent) / 100, f.possible, percent);
}

/** Under it: "Handed in late: 10% off. Before that, it was 8 / 8 points · 100%." Null when nothing came off. */
export const lateLine = (f: AttemptScore) =>
  f.lateDeduction > 0 ? `Handed in late: ${gradeText(f.lateDeduction)} off. Before that, it was ${scoreWords(f.earned, f.possible, f.percent)}.` : null;

/** The same in a list: " (100% before 10% off for being late)", or nothing. */
export const lateAside = (f: AttemptScore) => (f.lateDeduction > 0 ? ` (${gradeText(f.percent)} before ${gradeText(f.lateDeduction)} off for being late)` : "");

/** The final score's two parts, once the grading is done. */
export type ScoreParts = { earned: number; possible: number; hand: number; handEarned: number; handPossible: number; teacher: string | null };

export function toScoreParts(raw: unknown): ScoreParts | null {
  const r = raw as Row | null | undefined;
  if (!r || typeof r !== "object") return null;
  return { earned: Number(r.earned), possible: Number(r.possible), hand: Number(r.hand), handEarned: Number(r.hand_earned), handPossible: Number(r.hand_possible), teacher: (r.teacher as string | null) || null };
}

export const partsText = (p: ScoreParts) =>
  `${pts(p.earned)} of ${pts(p.possible)} on the questions scored right away, and ${pts(p.handEarned)} of ${pts(p.handPossible)} on the ${p.hand === 1 ? "one" : p.hand} ${p.teacher ?? "your teacher"} graded.`;

// ---------------------------------------------------------------------------
// News: a score is there, never what it is

/** "so_far": part of it, the rest is being graded. "final": the grading being finished is what made it ready. "graded": the same, with another attempt they can still take, so it isn't final. "now": another attempt that could change it is still being graded. */
export type ScorePart = "so_far" | "final" | "graded" | "now" | null;
/** For "now": the attempt the score is from (null for an average), and the one still being graded. */
type News = { teacher: string; hasNote: boolean; feedback: boolean; part: ScorePart; fromAttempt?: number | null; waitingAttempt?: number | null };

/** Under the title on Home. */
export function scoreNewsLine(s: News): string {
  if (s.feedback) return `${s.teacher} gave you feedback`;
  if (s.part === "so_far") return `Part of your score is ready. ${s.teacher} is still grading the rest.`;
  if (s.part === "final" || s.part === "graded") return `${s.teacher} finished grading${s.hasNote ? " and left you a note" : ""}. Your ${s.part === "final" ? "final " : ""}score is ready.`;
  if (s.part === "now")
    return `Your score now${s.fromAttempt ? `, from attempt ${s.fromAttempt},` : ""} is ready${s.hasNote ? `, and ${s.teacher} left you a note` : ""}. ${s.waitingAttempt ? `Attempt ${s.waitingAttempt}` : "Another attempt"} is still being graded.`;
  return s.hasNote ? `Your score is ready, and ${s.teacher} left you a note` : "Your score is ready";
}

/** In the News list. */
export function scoreNewsTitle(s: News & { title: string }): string {
  if (s.feedback) return `${s.teacher} gave you feedback on ${s.title}`;
  if (s.part === "so_far") return `Part of your score is ready: ${s.title}`;
  if (s.hasNote) return `${s.teacher} left a note on ${s.title}`;
  if (s.part === "now") return `Your score now is ready: ${s.title}`;
  return s.part === "final" ? `Your final score is ready: ${s.title}` : `Your score is ready: ${s.title}`;
}

// ---------------------------------------------------------------------------
// For the teacher (test_scores_so_far)

export type Waiting = {
  assignmentId: string;
  studentId: string;
  earned: number;
  possible: number;
  /** Questions scored right away; 0 when the teacher grades them all. */
  scored: number;
  /** Answers without points yet, and what they're worth. */
  answers: number;
  points: number;
  /** The student sees the score so far now. */
  shown: boolean;
  /** False for the Test student, and anyone removed or excused. */
  inClass: boolean;
};

export const toWaiting = (rows: unknown): Waiting[] =>
  ((rows as Row[] | null) ?? []).map((r) => ({
    assignmentId: r.assignment_id as string,
    studentId: r.student_id as string,
    earned: Number(r.earned),
    possible: Number(r.possible),
    scored: Number(r.scored),
    answers: Number(r.waiting),
    points: Number(r.waiting_points),
    shown: r.shown === true,
    inClass: r.in_class === true,
  }));

/** "2 answers to grade, 10 points". */
export const answersToGrade = (w: Pick<Waiting, "answers" | "points">) => `${w.answers} ${w.answers === 1 ? "answer" : "answers"} to grade, ${pointsWord(w.points)}`;

/** Over the students on a period's results; null when nobody sees a score so far. */
export function seeSoFarText(shown: number): string | null {
  if (shown === 0) return null;
  return shown === 1
    ? "1 student sees a score so far. Their final score shows as soon as you finish grading them."
    : `${shown} students see a score so far. Each one’s final score shows as soon as you finish grading that student.`;
}

/** Under "Show scores" in an assessment's settings; null without questions of both kinds. */
export function settingText(hand: number, other: number): string | null {
  if (hand === 0 || other === 0) return null;
  return `You grade ${hand} of these questions. Until you finish a student’s, they see a score so far for the other ${other === 1 ? "one" : other}.`;
}
