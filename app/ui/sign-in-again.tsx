"use client";

import { useEffect, useId, useRef, useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { createClient } from "@/lib/supabase/client";
import { isTestEmail } from "@/lib/student-view";

/** Who was signed in. `password`: their account has one (not Google or Microsoft only). */
export type Who = { email: string; password: boolean };

/** What to say, from the sign-in service's answer. */
function trouble(error: { code?: string; status?: number }): string {
  if (error.code === "user_banned") return "Your sign-in is turned off. Tell your teacher.";
  if (error.status === 429) return "Too many tries. Wait a minute, then try again.";
  if (!error.status || error.status >= 500) return "Couldn’t reach STEMwise. Check your connection, then try again.";
  return "That password isn’t right. Try again.";
}

/**
 * Signed out in the middle of a quiz or test: signing in here, without leaving
 * the page, so nothing on it is lost. It signs in from the browser: the page's
 * own address can't be used, since the server answers it with the Sign in page.
 */
export function SignInAgain({ who, work, clock, onSignedIn, onClose }: { who: Who | null; work: string; /** Time is still running. */ clock: boolean; onSignedIn: () => void; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const id = useId();
  // Straight to the first box (the pop-up itself starts on its X).
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector("input")?.focus(), []);
  const view = who !== null && isTestEmail(who.email);
  const withPassword = !view && (who?.password ?? true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const r = await createClient()
      .auth.signInWithPassword({ email: who?.email ?? email.trim(), password })
      .catch(() => ({ error: {} as { code?: string; status?: number } }));
    setPending(false);
    if (r.error) return setError(trouble(r.error));
    onSignedIn();
  }

  return (
    <PopUp
      title="You’ve been signed out"
      size="question"
      role="alertdialog"
      testId="sign-in-again"
      describedBy={`${id}-why`}
      onClose={onClose}
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Not now
          </button>
          {withPassword && (
            <button type="submit" form={`${id}-form`} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Signing in…" : "Sign in"}
            </button>
          )}
          {!view && !withPassword && (
            <a href="/login" target="_blank" className={primaryButtonClass}>
              Sign in
            </a>
          )}
        </>
      }
    >
      <p id={`${id}-why`}>
        {view
          ? "Student view has ended. Go back to your class and open it again to keep going."
          : `Sign in to keep going with your ${work}. Stay on this page: your answers are still here, and any that haven’t saved will save once you’re in.${clock ? " The clock is still running." : ""}`}
      </p>
      {withPassword && (
        <form ref={form} id={`${id}-form`} onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
          {who ? (
            <p className="[overflow-wrap:anywhere]">
              Signing in as <strong>{who.email}</strong>
            </p>
          ) : (
            <label className="block font-medium">
              Email
              <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </label>
          )}
          <label className="block font-medium">
            Password
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </label>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </PopUp>
  );
}
