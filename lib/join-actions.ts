"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SIGNED_OUT, TRY_AGAIN, explain } from "@/lib/db-errors";
import { phoneClient } from "@/lib/hand-in/phone-db";
import { joinPath, NEW_PASSWORD, readCode, safeJoinPath } from "@/lib/observers";
import { signInProviders, type SignInProvider } from "@/lib/sign-in-with";
import { createClient } from "@/lib/supabase/server";

// Getting in as an observer (docs/observers-design.md): an invitation's code,
// a new account or the one they have, and the office's one-time sign-in link.
// The database checks each code and link, and limits wrong ones.

/** What each answer about a code says. Shown on the page and after a button. */
const CODE_PROBLEM: Record<string, string> = {
  invalid: "That code doesn't work. Check the letter or message and try again. If it was a while ago, the school office can make you a new one.",
  used: "That invitation was already used. If it was you, sign in. If not, tell the school office.",
  expired: "That invitation has expired. Ask the school office for a new one.",
  rate_limited: "Too many codes that didn't work. Wait 15 minutes, then try again.",
  own_student: "This invitation is for following you, so it can't be used from your own account. Give it to the person it's for.",
};

export type CodeState = { error?: string; typed?: string };

/** "/join": opens the invitation the code is for. */
export async function openCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  const typed = String(form.get("code") ?? "").slice(0, 40);
  const code = readCode(typed);
  if (!code) return { error: "Codes have 8 letters and numbers. Check the letter and try again.", typed };
  const { data, error } = await phoneClient().rpc("observer_invitation_info", { p_code: code });
  if (error) return { error: TRY_AGAIN, typed };
  const status = (data as { status: string }).status;
  if (status !== "ok") return { error: CODE_PROBLEM[status] ?? TRY_AGAIN, typed };
  redirect(joinPath(code));
}

export type JoinState = { error?: string; field?: "name" | "email" | "password" | "taken"; name?: string; email?: string };

const JOIN_PROBLEM: Record<string, JoinState> = {
  no_name: { error: "Enter your name.", field: "name" },
  bad_email: { error: "That email address doesn't look right.", field: "email" },
  short_password: { error: "Choose a longer password: at least 10 characters.", field: "password" },
  long_password: { error: "That password is too long. Keep it to 70 letters or fewer.", field: "password" },
  email_taken: { error: "That email already has an account. Sign in and your students are added to it.", field: "taken" },
};

/** A new account with an email and a password, already signed in and linked. */
export async function joinWithPassword(_prev: JoinState, form: FormData): Promise<JoinState> {
  const code = readCode(String(form.get("code") ?? ""));
  const name = String(form.get("name") ?? "").slice(0, 200);
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 400);
  const password = String(form.get("password") ?? "");
  if (!code) return { error: CODE_PROBLEM.invalid, name, email };
  const { data, error } = await phoneClient().rpc("join_as_observer", { p_code: code, p_name: name, p_email: email, p_password: password });
  if (error) return { error: explain(error), name, email };
  const { status } = data as { status: string };
  if (status !== "joined") return { ...(JOIN_PROBLEM[status] ?? { error: CODE_PROBLEM[status] ?? TRY_AGAIN }), name, email };
  const supabase = await createClient();
  const signedIn = await supabase.auth.signInWithPassword({ email, password });
  // The account is there: only this sign-in didn't go through.
  if (signedIn.error) redirect("/login");
  revalidatePath("/", "layout");
  redirect("/joined");
}

/** Adds the invitation's students to the account that's signed in. */
export async function joinWithThisAccount(typed: string): Promise<{ error?: string }> {
  const code = readCode(String(typed ?? ""));
  if (!code) return { error: CODE_PROBLEM.invalid };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return { error: SIGNED_OUT };
  const { data, error } = await supabase.rpc("accept_observer_invitation", { p_code: code });
  if (error) return { error: explain(error) };
  const { status } = data as { status: string };
  if (status !== "joined") return { error: CODE_PROBLEM[status] ?? TRY_AGAIN };
  revalidatePath("/", "layout");
  redirect("/joined");
}

/** The code box on an observer's Home when they follow nobody yet. */
export async function addWithCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  const typed = String(form.get("code") ?? "").slice(0, 40);
  if (!readCode(typed)) return { error: "Codes have 8 letters and numbers. Check the letter and try again.", typed };
  return { ...(await joinWithThisAccount(typed)), typed };
}

// Google and Microsoft --------------------------------------------------------

export async function signInWith(provider: SignInProvider, back: string | null): Promise<{ error: string }> {
  if (!signInProviders().includes(provider)) return { error: TRY_AGAIN };
  const origin = (await headers()).get("origin");
  if (!origin) return { error: TRY_AGAIN };
  const supabase = await createClient();
  const next = safeJoinPath(back) ?? "/";
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`, queryParams: { prompt: "select_account" }, ...(provider === "azure" && { scopes: "email" }) },
  });
  if (error || !data.url) return { error: TRY_AGAIN };
  redirect(data.url);
}

// The office's one-time sign-in link -------------------------------------------

const TOKEN = /^[0-9a-f]{64}$/;

export async function openSignInLink(token: string): Promise<{ error: string }> {
  const gone = { error: "This link has stopped working. Each one works once, for 24 hours. Ask the school office for a new one." };
  if (typeof token !== "string" || !TOKEN.test(token)) return gone;
  const { data, error } = await phoneClient().rpc("use_observer_sign_in_link", { p_token: token });
  if (error) return { error: explain(error) };
  if (!data) return gone;
  const { email, password } = data as { email: string; password: string };
  const supabase = await createClient();
  const signedIn = await supabase.auth.signInWithPassword({ email, password });
  if (signedIn.error) return { error: "You couldn't be signed in just now. Ask the school office for a new link." };
  // They asked because they couldn't get in: whoever else was signed in as them is out.
  await supabase.auth.signOut({ scope: "others" }).catch(() => null);
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(NEW_PASSWORD, "1", { httpOnly: true, sameSite: "lax", secure, maxAge: 60 * 60, path: "/" });
  revalidatePath("/", "layout");
  redirect("/new-password");
}

export async function chooseNewPassword(_prev: { error?: string }, form: FormData): Promise<{ error?: string }> {
  if (!(await cookies()).has(NEW_PASSWORD)) redirect("/");
  const password = String(form.get("password") ?? "");
  if (password.length < 10) return JOIN_PROBLEM.short_password;
  if (new TextEncoder().encode(password).length > 72) return JOIN_PROBLEM.long_password;
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.code === "weak_password" ? "That password is easy to guess. Choose another." : error.status && error.status < 500 ? "That password didn't work. Choose another." : TRY_AGAIN };
  (await cookies()).delete(NEW_PASSWORD);
  redirect("/");
}

export async function skipNewPassword(): Promise<void> {
  (await cookies()).delete(NEW_PASSWORD);
  redirect("/");
}
