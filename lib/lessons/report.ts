import { io } from "next/cache";
import { getAttempt } from "@/lib/labs/core/attempt-server";
import { createClient } from "@/lib/supabase/server";
import { lessonLab, parsePlace, type LessonEvent } from "./attempt";
import { getLesson } from "./catalog";
import { markAnswers, type AnswerResult, type SavedAnswer } from "./final";
import { FINAL_COUNT } from "./types";

// A student's finished work in a lesson, for their score page and their
// teacher (docs/lessons-design.md). Read as the signed-in user: the database
// decides whose attempts they can see. Server code only: marking needs the answers.

export type LessonTry = {
  attemptId: string;
  number: number;
  status: "in_progress" | "handed_in";
  startedAt: string;
  endedAt: string | null;
  results: AnswerResult[];
  right: number;
  why: { text: string; help: boolean; asked: string } | null;
  minutes: number;
  /** What they did on the way: parts skipped with a quick check, where they were shown a step. */
  shown: string[];
  jumped: string[];
  /** Skills missed twice in practice. */
  hard: string[];
};

const PAUSE = 5 * 60_000;
/** Time spent: gaps between what they did, leaving out any longer than five minutes. */
export function minutesSpent(startedAt: string, events: readonly LessonEvent[], endedAt: string | null): number {
  const times = [startedAt, ...events.map((e) => e.at), endedAt]
    .map((t) => Date.parse(t ?? ""))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => a - b);
  let total = 0;
  for (let k = 1; k < times.length; k++) if (times[k] - times[k - 1] <= PAUSE) total += times[k] - times[k - 1];
  return Math.round(total / 60_000);
}

const partsOf = (events: readonly LessonEvent[], type: string) => [
  ...new Set(events.filter((e) => e.type === type).map((e) => String(e.detail.part ?? "")).filter(Boolean)),
];

/** What a question about someone's mistake asked, from the sixth question's own prompt. */
export function whyAsked(lessonId: string, results: readonly AnswerResult[]): string {
  const last = results.find((r) => r.number === FINAL_COUNT);
  return last?.who ? `Why was ${last.who} wrong?` : "Why was that wrong?";
}

/** One attempt, marked. Loading it also stores a score that didn't get stored. */
export async function getTry(lessonId: string, attemptId: string, number = 1): Promise<(LessonTry & { studentId: string }) | null> {
  if (!getLesson(lessonId)) return null;
  const r = await getAttempt(lessonLab(lessonId), attemptId);
  if ("error" in r || r.attempt.status === "abandoned") return null;
  const a = r.attempt;
  const results = markAnswers(lessonId, a.answers);
  return {
    attemptId: a.attemptId,
    studentId: a.studentId,
    number,
    status: a.status as LessonTry["status"],
    startedAt: a.startedAt,
    endedAt: a.endedAt,
    results,
    right: results.filter((x) => x.right).length,
    why: a.why && { ...a.why, asked: whyAsked(lessonId, results) },
    minutes: minutesSpent(a.startedAt, a.events, a.endedAt),
    shown: partsOf(a.events, "show_me"),
    jumped: partsOf(a.events, "jump"),
    hard: a.place?.hard ?? [],
  };
}

/** Every try one student has made at one assigned lesson, oldest first. */
export async function getTries(lessonId: string, assignmentId: string, studentId: string): Promise<LessonTry[]> {
  await io();
  const supabase = await createClient({ showTestStudent: true });
  const { data, error } = await supabase
    .from("lab_attempts")
    .select("id")
    .eq("assignment_id", assignmentId)
    .eq("student_id", studentId)
    .neq("status", "abandoned")
    .order("started_at");
  if (error) throw new Error("Could not load this lesson's work.");
  const tries = await Promise.all((data ?? []).map((r, k) => getTry(lessonId, r.id as string, k + 1)));
  return tries.filter((t): t is NonNullable<typeof t> => t !== null);
}

export type ClassTry = { attemptId: string; studentId: string; number: number; status: "in_progress" | "handed_in"; lastAt: string; place: string | null; results: AnswerResult[]; right: number; why: { text: string; help: boolean; asked: string } | null; minutes: number };

/** Everyone's tries at a lesson in one period, for its results. */
export async function getClassTries(lessonId: string, assignmentId: string): Promise<ClassTry[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lab_attempts")
    .select("id, student_id, status, started_at, last_saved_at, ended_at, resume_state")
    .eq("assignment_id", assignmentId)
    .neq("status", "abandoned")
    .order("started_at")
    .limit(1000);
  if (error) throw new Error("Could not load this lesson's results.");
  const ids = (data ?? []).map((r) => r.id as string);
  if (ids.length === 0) return [];
  const answers = new Map<string, SavedAnswer[]>();
  const events = new Map<string, LessonEvent[]>();
  // In groups: an address can only be so long, and an answer only so many rows.
  await Promise.all(
    Array.from({ length: Math.ceil(ids.length / 40) }, (_, k) => ids.slice(k * 40, k * 40 + 40)).map(async (some) => {
      const { data: rows, error: failed } = await supabase.from("lesson_answers").select("attempt_id, number, question, answer").in("attempt_id", some);
      if (failed) throw new Error("Could not load this lesson's answers.");
      for (const r of rows ?? []) answers.set(r.attempt_id, [...(answers.get(r.attempt_id) ?? []), { number: r.number, question: r.question, answer: r.answer as Record<string, unknown> }]);
      for (let from = 0; ; from += 1000) {
        const { data: seen, error: lost } = await supabase
          .from("lab_attempt_events")
          .select("attempt_id, client_at, seq")
          .in("attempt_id", some)
          .order("attempt_id")
          .order("seq")
          .range(from, from + 999);
        if (lost) throw new Error("Could not load this lesson's times.");
        for (const e of seen ?? []) events.set(e.attempt_id, [...(events.get(e.attempt_id) ?? []), { seq: e.seq, at: e.client_at, type: "", detail: {} }]);
        if ((seen ?? []).length < 1000) break;
      }
    }),
  );
  const count = new Map<string, number>();
  return (data ?? []).map((r) => {
    const number = (count.get(r.student_id) ?? 0) + 1;
    count.set(r.student_id, number);
    const mine = answers.get(r.id) ?? [];
    const results = markAnswers(lessonId, mine);
    const why = mine.find((a) => a.number === FINAL_COUNT + 1)?.answer;
    return {
      attemptId: r.id,
      studentId: r.student_id,
      number,
      status: r.status as ClassTry["status"],
      lastAt: r.last_saved_at,
      place: parsePlace(r.resume_state)?.part ?? null,
      results,
      right: results.filter((x) => x.right).length,
      why: why && typeof why.text === "string" ? { text: why.text, help: why.help === true, asked: whyAsked(lessonId, results) } : null,
      minutes: minutesSpent(r.started_at, events.get(r.id) ?? [], r.ended_at),
    };
  });
}

export type SkillResult = { skill: string; right: number; of: number; common: string | null };

/** The hardest first: how many got each skill right on their first try, and a wrong answer several gave. */
export function skillResults(tries: readonly Pick<ClassTry, "number" | "status" | "results">[]): SkillResult[] {
  const first = tries.filter((t) => t.number === 1 && t.status === "handed_in").flatMap((t) => t.results);
  const skills = [...new Set(first.map((r) => r.skill))].filter(Boolean);
  return skills
    .map((skill) => {
      const all = first.filter((r) => r.skill === skill);
      const wrong = all.filter((r) => !r.right);
      const gave = new Map<string, number>();
      for (const r of wrong) if (r.gave) gave.set(`${r.title}\n${r.gave}`, (gave.get(`${r.title}\n${r.gave}`) ?? 0) + 1);
      const top = [...gave].sort((a, b) => b[1] - a[1])[0];
      const [title, answer] = top?.[0].split("\n") ?? [];
      return { skill, right: all.length - wrong.length, of: all.length, common: top && top[1] > 1 ? `${top[1]} answered ${answer} to “${title}”` : null };
    })
    .sort((a, b) => a.right / a.of - b.right / b.of);
}
