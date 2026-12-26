import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { AuthForm } from "@/app/ui/auth-form";
import { Message } from "@/app/ui/message";
import { OfficeBox } from "@/app/ui/observers/office-contact";
import { OtherWays } from "@/app/ui/other-ways";
import { safeJoinPath } from "@/lib/observers";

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
              <Message kind="info" title={q.ended === "school" ? "Your school’s STEMwise is turned off" : "You’ve been signed out"} className="text-sm">
                <p>{q.ended === "school" ? "Nothing is deleted. Ask the school office when it will be back." : "Sign in again to keep going. If that doesn’t work, ask the school office."}</p>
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
