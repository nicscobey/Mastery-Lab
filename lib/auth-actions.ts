"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TRY_AGAIN } from "@/lib/db-errors";
import { safeJoinPath } from "@/lib/observers";
import { isTestEmail } from "@/lib/student-view";
import { endStudentView } from "@/lib/student-view-server";
import { whileBusy } from "@/lib/supabase/busy";
import { createClient, createTeacherClient } from "@/lib/supabase/server";

export type AuthFormState =
  | { error?: string; message?: string; email?: string }
  | undefined;

export type InviteFormState = { error?: string } | undefined;

/** Sign-up refusals, by Supabase's error code (its own message for a weak password says how long it has to be). */
const SIGN_UP: Record<string, string> = {
  email_address_invalid: "That email address doesn't look right. Check it, then try again.",
  validation_failed: "That email address doesn't look right. Check it, then try again.",
  user_already_exists: "That email address already has an account. Sign in instead.",
  email_exists: "That email address already has an account. Sign in instead.",
  signup_disabled: "New accounts can't be made right now. Ask your teacher.",
};

/** Not about what was typed: too many tries, or the sign-in service can't be reached. */
function signInTrouble(error: { code?: string; status?: number }): string | null {
  if (error.status === 429 || error.code?.startsWith("over_")) return "Too many tries. Wait a few minutes, then try again.";
  if (!error.status || error.status >= 500) return TRY_AGAIN;
  return null;
}

function readCredentials(formData: FormData) {
  return {
    email: String(formData.get("email") ?? "").trim(),
    password: String(formData.get("password") ?? ""),
  };
}

export async function login(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const { email, password } = readCredentials(formData);
  if (!email || !password) {
    return { error: "Enter your email and password.", email };
  }
  // A Test student is only ever opened from its class.
  if (isTestEmail(email)) return { error: "Incorrect email or password.", email };

  const supabase = await createClient();
  // A whole class signing in at once: wait for a place, don't refuse.
  const { error } = await whileBusy(
    () => supabase.auth.signInWithPassword({ email, password }),
    (r) => r.error?.status === 429,
  );
  if (error) {
    // Deliberately vague: don't reveal which accounts exist.
    return {
      error:
        error.code === "email_not_confirmed"
          ? "Confirm your email address first. Check your inbox for the link."
          : error.code === "user_banned"
            ? "Your sign-in is turned off. Ask the school office."
            : (signInTrouble(error) ?? "Incorrect email or password."),
      email,
    };
  }
  // Someone with an invitation goes back to it.
  redirect(safeJoinPath(formData.get("next")) ?? "/");
}

export async function signup(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const { email, password } = readCredentials(formData);
  if (!email || !password) {
    return { error: "Enter an email address and a password.", email };
  }

  // Confirmation links come back to /auth/confirm on this site. The origin
  // must be listed in Supabase Auth's allowed redirect URLs.
  const origin = (await headers()).get("origin");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: origin ? { emailRedirectTo: `${origin}/auth/confirm?next=/` } : undefined,
  });
  if (error) {
    if (error.code === "weak_password") return { error: error.message, email };
    return { error: SIGN_UP[error.code ?? ""] ?? signInTrouble(error) ?? "That didn't work. Check the email address, then try again.", email };
  }

  // Email confirmation off (local development): signed in immediately.
  if (data.session) {
    redirect("/");
  }
  return {
    message:
      "Check your email for a confirmation link to finish creating your account.",
    email,
  };
}

// The caller then does a full page load of /login (see SignOutButton), so no
// page from the signed-out session stays mounted in the browser.
export async function signOut() {
  // In student view, Sign out ends that and the teacher's own sign-in too.
  await endStudentView();
  const supabase = await createTeacherClient();
  // This computer only: left out, the scope is "global", which would end their sign-in everywhere (a quiz open on another one too).
  await supabase.auth.signOut({ scope: "local" });
}

export async function redeemInvite(
  _previous: InviteFormState,
  formData: FormData,
): Promise<InviteFormState> {
  const code = String(formData.get("code") ?? "").trim();
  if (!code) {
    return { error: "Enter your invitation code." };
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) {
    redirect("/login");
  }

  // All checks (email match, expiry, rate limit) happen in the database.
  const { data, error } = await supabase.rpc("redeem_teacher_invite", {
    p_code: code,
  });
  if (error) {
    return {
      error: error.message.includes("already a teacher")
        ? "Your account already has teacher access."
        : TRY_AGAIN,
    };
  }

  switch ((data as { status?: string } | null)?.status) {
    case "redeemed":
      // The role changed: re-render everything under the root layout,
      // including the sidebar, instead of reusing the client's copy.
      revalidatePath("/", "layout");
      redirect("/");
    case "rate_limited":
      return { error: "Too many attempts. Wait 15 minutes and try again." };
    default:
      return {
        error:
          "That code isn't valid for this account. Check the code, and make sure you're signed in with the email address the invitation was sent to.",
      };
  }
}

export type ProfileFormState = { error?: string; saved?: boolean; name?: string } | undefined;

export async function updateDisplayName(
  _previous: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const name = String(formData.get("displayName") ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { error: "Enter your name.", name };
  if (name.length > 80) return { error: "Keep your name to 80 characters or fewer.", name };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_profile", { p_display_name: name });
  if (error) return { error: "Your name couldn't be saved. Please try again.", name };
  // The name appears in the sidebar and on every page under the root layout.
  revalidatePath("/", "layout");
  return { saved: true, name };
}
