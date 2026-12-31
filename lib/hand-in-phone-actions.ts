"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { plainError, type HandInResult } from "@/lib/hand-in/errors";
import { phoneClient } from "@/lib/hand-in/phone-db";
import { isSomeoneElses, SOMEONE_ELSE } from "@/lib/whose-page";
import { createClient } from "@/lib/supabase/server";

// The phone handoff (docs/hand-in-grader-calendar-design.md, "Computer: scan
// a QR code (or type a short code) with a phone"): the student's computer
// makes and stops a code; a phone with no sign-in turns a typed short code
// into its link. The checks are in the database (migration 20270115120000).

export type PhoneCode = { token: string; code: string; expiresAt: string };

/** "Use your phone": a new code for 15 minutes (any earlier one stops). */
export async function startHandInPhone(assignmentId: string, me: string): Promise<HandInResult & { phone?: PhoneCode }> {
  await requireUser();
  if (!isUuid(assignmentId)) return { error: "This page is out of date. Reload it and try again.", retry: false };
  if (await isSomeoneElses(me)) return { error: SOMEONE_ELSE, retry: false, someoneElse: true };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_hand_in_phone", { p_assignment_id: assignmentId });
  if (error || !data) {
    if (error?.code === "42501") return { error: "This hand-in isn't open for you any more. Go back to Home to see what's due.", retry: false };
    return error ? plainError(error) : { error: "Couldn't make a code. Try again.", retry: true };
  }
  const r = data as { token: string; code: string; expires_at: string };
  return { ok: true, phone: { token: r.token, code: r.code, expiresAt: r.expires_at } };
}

/** "Stop using the phone" (or the panel closed). */
export async function stopHandInPhone(assignmentId: string, me: string): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(assignmentId)) return { ok: true };
  // Checks who is signed in before it stops the code.
  if (await isSomeoneElses(me)) return { error: SOMEONE_ELSE, retry: false, someoneElse: true };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stop_hand_in_phone", { p_assignment_id: assignmentId });
  return error ? plainError(error) : { ok: true };
}

export type CodeFormState = { error?: string; code?: string } | undefined;

/** The phone's "Type the code": its link, or a plain message. No sign-in. */
export async function redeemHandInPhoneCode(_prev: CodeFormState, form: FormData): Promise<CodeFormState> {
  const typed = String(form.get("code") ?? "").slice(0, 40);
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) return { error: "Type the 6 letters and numbers shown on your computer, like KX4 29P.", code: typed };
  const { data, error } = await phoneClient().rpc("redeem_hand_in_phone_code", { p_code: code });
  if (error) {
    if (error.code !== "55000") console.error("redeem_hand_in_phone_code failed", error.code, error.message);
    return {
      error: error.code === "55000" ? "Too many tries. Wait a few minutes, or scan the QR code on your computer instead." : "STEMwise couldn't check the code just now. Try again. If it happens again, use your computer's camera or choose files there instead.",
      code: typed,
    };
  }
  if (typeof data !== "string") {
    return { error: "That code doesn't work. Check it on your computer; a code stops after 15 minutes or once you hand in.", code: typed };
  }
  redirect(`/h/${data}`);
}
