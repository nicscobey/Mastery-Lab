"use client";

import { useActionState, useId } from "react";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { login, signup } from "@/lib/auth-actions";

const inputClass =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/30";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <AuthFormFields key={generation} mode={mode} onSubmit={markSubmitted} />;
}

function AuthFormFields({
  mode,
  onSubmit,
}: {
  mode: "login" | "signup";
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
        className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
      >
        {state.message}
      </p>
    );
  }

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4" noValidate>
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
        disabled={pending}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
      >
        {pending
          ? isLogin
            ? "Signing in…"
            : "Creating account…"
          : isLogin
            ? "Sign in"
            : "Create account"}
      </button>
    </form>
  );
}
