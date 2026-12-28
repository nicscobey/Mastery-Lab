"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { PasswordField } from "@/app/ui/password-field";
import { SignInWith } from "@/app/ui/sign-in-with";
import { signOut } from "@/lib/auth-actions";
import { joinWithPassword, joinWithThisAccount, type JoinState } from "@/lib/join-actions";
import { joinPath } from "@/lib/observers";
import type { SignInProvider } from "@/lib/sign-in-with";

const link = "font-semibold text-brand-700 underline underline-offset-2";
const signInHref = (code: string) => `/login?next=${encodeURIComponent(joinPath(code))}`;

/** Someone with no account here: pick how to sign in, or make one with an email and a password. */
export function JoinChoices({ code, name, email, providers }: { code: string; name: string; email: string | null; providers: SignInProvider[] }) {
  const [choosing, setChoosing] = useState(providers.length > 0);
  if (!choosing) return <CreateAccount code={code} name={name} email={email} back={providers.length > 0 ? () => setChoosing(true) : null} />;
  return (
    <>
      <div className="space-y-2.5">
        <p className="font-semibold">How do you want to sign in?</p>
        <SignInWith providers={providers} back={joinPath(code)} />
        <button type="button" className="btn btn-plain w-full" onClick={() => setChoosing(false)}>
          Use an email and password
        </button>
      </div>
      <HaveOne code={code} />
    </>
  );
}

function HaveOne({ code }: { code: string }) {
  return (
    <p className="text-slate-600">
      Already have an account?{" "}
      <Link href={signInHref(code)} className={link}>
        Sign in
      </Link>{" "}
      and these students are added to it.
    </p>
  );
}

function CreateAccount({ code, name, email, back }: { code: string; name: string; email: string | null; back: (() => void) | null }) {
  const id = useId();
  const [state, action, pending] = useActionState<JoinState, FormData>(joinWithPassword, {});
  const problem = (field: JoinState["field"]) => (state.field === field ? state.error : undefined);
  const said = (text: string | undefined, of: string) =>
    text && (
      <p id={of} role="alert" className="mt-1 font-semibold text-red-800">
        {text}
      </p>
    );
  return (
    <>
      <form action={action} className="space-y-4 border-t border-itemline pt-4" noValidate data-testid="create-observer">
        <h2 className="text-base font-bold">Create your account</h2>
        <input type="hidden" name="code" value={code} />
        <div>
          <label htmlFor={`${id}-name`} className="block font-semibold text-slate-900">
            Your name
          </label>
          <p className="mt-0.5 text-slate-600">Teachers and your students see this.</p>
          <input id={`${id}-name`} name="name" autoComplete="name" maxLength={80} defaultValue={state.name ?? name} key={`n${state.name}`} className="box-input mt-1 w-full px-3" aria-describedby={problem("name") && `${id}-name-e`} />
          {said(problem("name"), `${id}-name-e`)}
        </div>
        <div>
          <label htmlFor={`${id}-email`} className="block font-semibold text-slate-900">
            Email
          </label>
          <input id={`${id}-email`} name="email" type="email" autoComplete="username" defaultValue={state.email ?? email ?? ""} key={`e${state.email}`} className="box-input mt-1 w-full px-3" aria-describedby={problem("email") && `${id}-email-e`} />
          {said(problem("email"), `${id}-email-e`)}
        </div>
        <PasswordField error={pending ? undefined : problem("password")} />
        {state.error && !["name", "email", "password"].includes(state.field ?? "") && (
          <p role="alert" className="font-semibold text-red-800">
            {state.error}{" "}
            {state.field === "taken" && (
              <Link href={signInHref(code)} className={link}>
                Sign in
              </Link>
            )}
          </p>
        )}
        <button type="submit" className="btn btn-main w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Creating your account…" : "Create account"}
        </button>
        {back && (
          <button type="button" className={`min-h-11 ${link}`} onClick={back}>
            Back
          </button>
        )}
      </form>
      <HaveOne code={code} />
    </>
  );
}

/** Someone signed in here already: their account, or another one. */
export function JoinSignedIn({ code, who }: { code: string; who: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 border-t border-itemline pt-4" data-testid="join-signed-in">
      <p>
        Signed in as <strong className="wrap-anywhere">{who}</strong>
      </p>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn btn-main w-full"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await joinWithThisAccount(code);
            if (r?.error) setError(r.error);
          })
        }
      >
        Add them to this account
      </button>
      <button
        type="button"
        className="btn btn-plain w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await signOut();
            // A full load, as Sign out does: nothing of the other account stays.
            window.location.href = joinPath(code);
          })
        }
      >
        That’s not me: sign out
      </button>
    </div>
  );
}
