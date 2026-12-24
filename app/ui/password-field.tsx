"use client";

import { useId, useState } from "react";

/** The shortest a new password can be (the database checks it too). */
export const PASSWORD_MIN = 10;

/** A new password, with Show, and a word when it's still too short. */
export function PasswordField({ label = "Password", error, onReady }: { label?: string; error?: string; /** Told as it's typed: long enough or not. */ onReady: (ok: boolean) => void }) {
  const id = useId();
  const [show, setShow] = useState(false);
  const [length, setLength] = useState(0);
  const short = length > 0 && length < PASSWORD_MIN;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-900">
        {label}
      </label>
      <p id={`${id}-hint`} className="mt-0.5 text-slate-600">
        At least {PASSWORD_MIN} characters.
      </p>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          name="password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={`${id}-hint ${id}-short`}
          aria-invalid={error ? true : undefined}
          className="box-input min-w-0 flex-1 px-3"
          onChange={(e) => {
            setLength(e.target.value.length);
            onReady(e.target.value.length >= PASSWORD_MIN);
          }}
        />
        <button type="button" className="btn btn-plain" aria-pressed={show} aria-label={show ? "Hide the password" : "Show the password"} onClick={() => setShow(!show)}>
          {show ? "Hide" : "Show"}
        </button>
      </div>
      <p id={`${id}-short`} className="mt-1 font-semibold text-red-800 empty:hidden" role={error ? "alert" : undefined}>
        {error ?? (short ? `A little longer: at least ${PASSWORD_MIN} characters.` : null)}
      </p>
    </div>
  );
}
