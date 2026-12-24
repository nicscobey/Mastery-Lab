import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { AuthForm } from "@/app/ui/auth-form";
import { Message } from "@/app/ui/message";
import { OfficeBox } from "@/app/ui/observers/office-contact";
import { SignInWith } from "@/app/ui/sign-in-with";
import { safeJoinPath } from "@/lib/observers";
import { signInProviders } from "@/lib/sign-in-with";

export const metadata: Metadata = {
  title: "Sign in",
};

const link = "inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-2";

// Everyone's way back in. The school's Google accounts and an observer's own
// Google or Microsoft show once they're set up (lib/sign-in-with.ts); until
// then everyone signs in with an email and a password.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard title="Sign in">
      {/* What depends on the address arrives by itself, so the form is there from the first moment and keeps what's typed. */}
      <Suspense fallback={null}>{searchParams.then((q) => safeJoinPath(q.next) && <p>Sign in, and your new students are added to your account.</p>)}</Suspense>
      <Suspense fallback={null}>
        {/* After an admin ended the sign-in (/auth/signed-out). */}
        {searchParams.then(
          (q) =>
            q.ended && (
              <Message kind="info" title="You’ve been signed out" className="text-sm">
                <p>Sign in again to keep going. If that doesn’t work, ask the school office.</p>
              </Message>
            ),
        )}
      </Suspense>
      <OtherWays />
      <AuthForm mode="login">
        <Suspense fallback={null}>
          {searchParams.then((q) => {
            const next = safeJoinPath(q.next);
            return next && <input type="hidden" name="next" value={next} />;
          })}
        </Suspense>
      </AuthForm>
      <div className="border-t border-itemline pt-2">
        <Link href="/join" className={link}>
          I have an invitation code
        </Link>
        <details>
          <summary className={`${link} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>I can’t get in</summary>
          <Suspense fallback={<div className="h-24" />}>
            <OfficeBox />
          </Suspense>
        </details>
      </div>
      <p className="text-slate-600">
        New to STEMwise?{" "}
        <Link href="/signup" className="font-semibold text-brand-700 underline underline-offset-2">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}

/** Google and Microsoft. Each goes back to an invitation in the address, if there is one. */
function OtherWays() {
  const providers = signInProviders();
  if (providers.length === 0) return null;
  return (
    <>
      {providers.includes("google") && (
        <div className="space-y-2.5">
          <p className="font-semibold">Students and teachers</p>
          <SignInWith providers={["google"]} label="Sign in with your school account" main />
        </div>
      )}
      <div className="space-y-2.5 border-t border-itemline pt-4 first:border-0 first:pt-0">
        <p className="font-semibold">
          Observers <span className="font-normal text-slate-600">(following a student)</span>
        </p>
        <SignInWith providers={providers} />
      </div>
      <p className="text-slate-600">or with your email</p>
    </>
  );
}
