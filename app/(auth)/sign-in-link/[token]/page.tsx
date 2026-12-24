import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { OfficeLine } from "@/app/ui/observers/office-contact";
import { UseSignInLink } from "@/app/ui/observers/sign-in-link";
import { getCurrentUser } from "@/lib/auth";
import { phoneClient } from "@/lib/hand-in/phone-db";

export const metadata: Metadata = {
  title: "Sign in",
  referrer: "no-referrer",
  robots: { index: false },
};

// The office's one-time way in for an observer who can't sign in
// (docs/observers-design.md). It works once, for 24 hours, and only once the
// button is pressed.
export default function SignInLinkPage({ params }: PageProps<"/sign-in-link/[token]">) {
  return (
    <Suspense
      fallback={
        <AuthCard title="Sign in">
          <p aria-busy="true">One moment…</p>
        </AuthCard>
      }
    >
      {params.then(({ token }) => (
        <SignInLink token={token} />
      ))}
    </Suspense>
  );
}

async function SignInLink({ token }: { token: string }) {
  const [asked, user] = await Promise.all([phoneClient().rpc("observer_sign_in_link_name", { p_token: token.slice(0, 200) }), getCurrentUser()]);
  const name = asked.data as string | null;
  if (!name) {
    return (
      <AuthCard title={asked.error ? "Try again in a moment" : "This link has stopped working"} testId="sign-in-link-dead">
        <p>{asked.error ? "STEMwise couldn’t check this link just now. Reload the page." : "Each link works once, for 24 hours."}</p>
        <OfficeLine before="Need a new one?" />
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Sign in" testId="sign-in-link">
      <p>The school office made this link for {name}. It works once.</p>
      {user && (
        <p>
          You’re signed in as <strong className="wrap-anywhere">{user.displayName}</strong> now. This changes to {name}.
        </p>
      )}
      <UseSignInLink token={token} name={name} />
      <p className="text-slate-600">Not {name}? Close this page and tell the school office.</p>
    </AuthCard>
  );
}
