import { cache } from "react";
import { io } from "next/cache";
import { reportedQuestions, type HelpNote, type HelpRole, type HelpStatus, type HelpKind, type MyHelpNote, type ReportedQuestion } from "@/lib/help";
import { createClient } from "@/lib/supabase/server";

// Reads for Help (docs/help-design.md). Each RPC keeps to the signed-in
// person: their own messages, an admin's list, a teacher's own questions.

type Row = Record<string, unknown>;

/** What the signed-in person has sent, newest first. */
export async function getMyHelp(): Promise<MyHelpNote[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_help");
  if (error) throw new Error("Could not load what you've sent.");
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id as string,
    kind: r.kind as HelpKind,
    body: r.body as string,
    sentAt: r.created_at as string,
    status: r.status as HelpStatus,
    reply: r.reply as string,
    changedAt: (r.changed_at as string | null) ?? null,
  }));
}

/** Admins: everything people sent. */
export async function getHelpInbox(): Promise<HelpNote[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("help_inbox");
  if (error) throw new Error("Could not load the problems and ideas.");
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id as string,
    from: r.from as string,
    role: r.role as HelpRole,
    studentView: r.student_view === true,
    kind: r.kind as HelpKind,
    body: r.body as string,
    pagePath: r.page_path as string,
    pageTitle: r.page_title as string,
    browser: r.browser as string,
    screen: r.screen as string,
    picture: (r.picture_path as string | null) ?? null,
    status: r.status as HelpStatus,
    reply: r.reply as string,
    sentAt: r.created_at as string,
    passedAt: (r.passed_at as string | null) ?? null,
    staffDoneAt: (r.staff_done_at as string | null) ?? null,
    same: (r.same as Row[]).map((o) => ({
      id: o.id as string,
      from: o.from as string,
      role: o.role as HelpRole,
      body: o.body as string,
      picture: (o.picture_path as string | null) ?? null,
      sentAt: o.created_at as string,
    })),
  }));
}

export type HelpWaiting = Record<"new" | HelpKind, number> & { latest: string | null };

/** Admins: how many are new, of each kind. */
export async function getHelpWaiting(): Promise<HelpWaiting> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("help_waiting");
  if (error) throw new Error("Could not count the problems and ideas.");
  return data as HelpWaiting;
}

/** The teacher's reported questions, those they dismissed among them; null when they couldn't be read. */
export const getReportedQuestions = cache(async (): Promise<ReportedQuestion[] | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("teacher_question_notes");
  if (error) {
    console.error("Reported questions:", error.message);
    return null;
  }
  return reportedQuestions(data);
});
