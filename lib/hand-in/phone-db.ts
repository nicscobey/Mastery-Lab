import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "@/lib/supabase/env";

// The phone for a hand-in has no sign-in (docs/hand-in-grader-calendar-design.md):
// it talks to the database as a signed-out visitor, and the code is its only
// key. A plain client with no session, even if this browser is signed in to
// STEMwise, so the phone's rights never depend on who used it last.

export function phoneClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

/** The QR link's token. */
export const isPhoneToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);

export type PhoneInfo = {
  firstName: string;
  title: string;
  photoCheck: "normal" | "relaxed" | "off";
  pages: number;
  maxPages: number;
  expiresAt: string;
  /** Photos of paper answers after a quiz or test: which questions. */
  questions: number[] | null;
};

export function toPhoneInfo(r: Record<string, unknown> | null): PhoneInfo | null {
  if (!r) return null;
  return {
    firstName: String(r.first_name ?? "you"),
    title: String(r.title ?? ""),
    photoCheck: (r.photo_check as PhoneInfo["photoCheck"]) ?? "normal",
    pages: Number(r.pages ?? 0),
    maxPages: Number(r.max_pages ?? 20),
    expiresAt: String(r.expires_at),
    questions: Array.isArray(r.questions) ? r.questions.map(Number) : null,
  };
}
