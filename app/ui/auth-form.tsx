"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { login, signup } from "@/lib/auth-actions";

export function AuthForm({ mode, next }: { mode: "login" | "signup"; /** Where to go after signing in: an invitation (lib/observers.ts, safeJoinPath). */ next?: string | null }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <AuthFormFields key={generation} mode={mode} next={next} onSubmit={markSubmitted} />;
}

function AuthFormFields({
  mode,
  next,
  onSubmit,
}: {
  mode: "login" | "signup";
  next?: string | null;
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(
    mode === "login" ? login : signup,
    undefined,
  );
  const isLogin = mode === "login";

  if (state?.message) {
    return (
      <p
        role="status"
        className="rounded-lg border border-accent-200 bg-accent-50 p-4 text-sm text-accent-800"
      >
        {state.message}
      </p>
    );
  }

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <div>
        <label htmlFor={`${id}-email`} className="block text-sm font-medium text-slate-700">
          Email
        </label>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state?.email}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-password`} className="block text-sm font-medium text-slate-700">
          Password
        </label>
        <input
          id={`${id}-password`}
          name="password"
          type="password"
          autoComplete={isLogin ? "current-password" : "new-password"}
          required
          className={inputClass}
        />
      </div>

      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending} aria-busy={pending}
        className="btn btn-main w-full"
      >
        {pending
          ? isLogin
            ? "Signing in…"
            : "Creating account…"
          : isLogin
            ? "Sign in"
            : "Create account"}
      </button>
      {isLogin && pending && <LongWait />}
    </form>
  );
}

/** Said only when signing in is slow, as when a whole class signs in at once. */
function LongWait() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="text-center text-sm text-slate-600">
      {long && "Lots of people are signing in. Keep this page open and you’ll be in soon."}
    </p>
  );
}
