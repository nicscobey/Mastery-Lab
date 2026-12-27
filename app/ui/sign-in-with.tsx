"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { signInWith } from "@/lib/join-actions";
import { PROVIDER_NAMES, type SignInProvider } from "@/lib/sign-in-with";

/** "Continue with Google", for each one that's set up (lib/sign-in-with.ts). */
export function SignInWith({ providers, back, label, main = false }: { providers: SignInProvider[]; /** An invitation to go back to; else the one in the address (/login?next=), if any. */ back?: string; /** Other words for the button. */ label?: string; main?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [going, setGoing] = useState<SignInProvider | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {providers.map((p) => (
        <button
          key={p}
          type="button"
          className={`btn ${main ? "btn-main" : "btn-plain"} w-full`}
          disabled={pending}
          aria-busy={pending && going === p}
          onClick={() => {
            setGoing(p);
            setError(null);
            start(async () => {
              const r = await signInWith(p, back ?? new URLSearchParams(window.location.search).get("next"));
              if (r?.error) setError(r.error);
            });
          }}
        >
          {label ?? `Continue with ${PROVIDER_NAMES[p]}`}
        </button>
      ))}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </>
  );
}
