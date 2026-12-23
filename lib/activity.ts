import { io } from "next/cache";
import { plainText } from "@/lib/question-pictures";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// A student's practice activity on one assignment, for its teacher (RLS: the
// teacher's classes). Times come from the server's clock.

export type ActivityEntry = {
  id: number;
  at: string;
  kind: string;
  /** Human-readable description. */
  text: string;
  /** First line of the question, for card events. */
  question: string | null;
  tone: "normal" | "good" | "bad" | "warn";
};

export type ActivitySession = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  status: "in_progress" | "completed" | "abandoned";
  /** In progress but idle for 30+ minutes. */
  inactiveSince: string | null;
  answered: number;
  correct: number;
  voided: number;
  entries: ActivityEntry[];
};

const LEFT_REASON: Record<string, string> = {
  tab_hidden: "switched tabs or minimized the window",
  window_blur: "clicked into another window or app",
  fullscreen_exit: "left full screen",
  page_left: "closed or left the page",
};
const COPY_ACTION: Record<string, string> = {
  copy: "Tried to copy (blocked)",
  cut: "Tried to cut (blocked)",
  context_menu: "Tried to right-click (blocked)",
  drag: "Tried to drag text (blocked)",
  select: "Tried to select text (blocked)",
};
const ENDED: Record<string, string> = {
  ended_by_student: "Ended the session",
  inactive: "Session ended after 30 minutes without activity",
  student_removed: "Session ended: removed from the class",
  assignment_archived: "Session ended: review closed for this class",
  class_archived: "Session ended: class archived",
};

function seconds(ms: number) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export async function getActivityLog(assignmentId: string, studentId: string): Promise<ActivitySession[]> {
  if (!isUuid(assignmentId) || !isUuid(studentId)) return [];
  await io();
  const supabase = await createClient({ showTestStudent: true });
  const [attempts, events, items] = await Promise.all([
    supabase
      .from("practice_attempts")
      .select("id, started_at, ended_at, status")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId)
      .order("started_at", { ascending: false }),
    supabase
      .from("practice_events")
      .select("id, attempt_id, attempt_item_id, kind, occurred_at, detail")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId)
      .order("id"),
    supabase
      .from("attempt_items")
      .select("id, question_id")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId),
  ]);
  if (attempts.error || events.error || items.error) throw new Error("Could not load the activity log.");

  const questionIds = [...new Set((items.data ?? []).map((i) => i.question_id))];
  const { data: questions } = questionIds.length
    ? await supabase.from("questions").select("id, prompt").in("id", questionIds)
    : { data: [] };
  const promptFor = new Map((questions ?? []).map((q) => [q.id, plainText(q.prompt).split("\n")[0].slice(0, 160)]));
  const questionFor = new Map((items.data ?? []).map((i) => [i.id, promptFor.get(i.question_id) ?? null]));

  // Practice that doesn't need full screen: leaving only swapped the question.
  const swapped = new Set(
    (events.data ?? [])
      .filter((e) => e.kind === "card_voided" && (e.detail as { swapped?: boolean } | null)?.swapped)
      .map((e) => e.attempt_item_id),
  );

  const now = Date.now();
  return (attempts.data ?? []).map((a) => {
    const entries: ActivityEntry[] = (events.data ?? [])
      .filter((e) => e.attempt_id === a.id)
      .map((e) => {
        const d = (e.detail ?? {}) as Record<string, unknown>;
        const question = e.attempt_item_id ? questionFor.get(e.attempt_item_id) ?? null : null;
        let text = e.kind;
        let tone: ActivityEntry["tone"] = "normal";
        switch (e.kind) {
          case "session_started":
            text = "Started the session";
            break;
          case "session_resumed":
            text = "Came back to the session";
            break;
          case "card_dealt":
            text = "Question shown";
            break;
          case "answered":
            text = `Answered ${d.is_correct ? "correctly" : "incorrectly"}${typeof d.response_ms === "number" ? ` in ${seconds(d.response_ms)}` : ""}`;
            tone = d.is_correct ? "good" : "bad";
            break;
          case "left":
            if (d.excused) {
              // Left full screen with the reference panel open and came back within 5 seconds (practice §4.5).
              const back = typeof d.away_ms === "number" ? ` ${seconds(d.away_ms)} later` : "";
              text = `Left full screen with a reference sheet open and came back${back}. The question still counts`;
              break;
            }
            text = `Left the review: ${LEFT_REASON[String(d.reason)] ?? "left the page"}${d.during_card ? ", while a question was showing" : ""}`;
            // A card_voided entry beside it says whether leaving mattered.
            tone = d.during_card && !swapped.has(e.attempt_item_id) ? "warn" : "normal";
            break;
          case "card_voided":
            text = d.swapped ? "Switched away, so got a new question" : "Question voided (won't count)";
            tone = d.swapped ? "normal" : "warn";
            break;
          case "returned":
            text = "Came back to the review";
            break;
          case "copy_blocked":
            text = COPY_ACTION[String(d.action)] ?? "Tried to copy (blocked)";
            tone = "warn";
            break;
          case "page_modified":
            text = `Page changed by something else, possibly a browser extension${Array.isArray(d.tags) ? ` (${d.tags.join(", ")})` : ""}`;
            tone = "warn";
            break;
          case "fullscreen_unavailable":
            text = "Tried to practice on a device without full screen";
            break;
          case "session_ended":
            text = ENDED[String(d.reason)] ?? "Session ended";
            break;
        }
        return { id: e.id, at: e.occurred_at, kind: e.kind, text, question, tone };
      });
    const answered = entries.filter((e) => e.kind === "answered");
    const last = entries.length ? Date.parse(entries[entries.length - 1].at) : Date.parse(a.started_at);
    return {
      id: a.id,
      startedAt: a.started_at,
      endedAt: a.ended_at,
      status: a.status,
      inactiveSince: a.status === "in_progress" && now - last > 30 * 60 * 1000 ? new Date(last).toISOString() : null,
      answered: answered.length,
      correct: answered.filter((e) => e.tone === "good").length,
      voided: entries.filter((e) => e.kind === "card_voided").length,
      entries,
    };
  });
}
