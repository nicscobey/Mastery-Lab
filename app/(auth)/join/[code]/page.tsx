import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { OpenCode } from "@/app/ui/observers/code-form";
import { JoinChoices, JoinSignedIn } from "@/app/ui/observers/join";
import { OfficeLine } from "@/app/ui/observers/office-contact";
import { getCurrentUser } from "@/lib/auth";
import { phoneClient } from "@/lib/hand-in/phone-db";
import { followedNames, readCode } from "@/lib/observers";
import { signInProviders } from "@/lib/sign-in-with";

export const metadata: Metadata = {
  title: "Your invitation",
  referrer: "no-referrer",
  robots: { index: false },
};

// An observer's invitation, from the office's link or the square on its letter
// (docs/observers-design.md). Opening it uses nothing up.
export default function JoinCodePage({ params }: PageProps<"/join/[code]">) {
  return (
    <Suspense
      fallback={
        <AuthCard title="Your invitation">
          <p aria-busy="true" className="text-slate-600">
            Getting it ready…
          </p>
        </AuthCard>
      }
    >
      {params.then(({ code }) => (
        <Invitation code={readCode(decodeURIComponent(code))} />
      ))}
    </Suspense>
  );
}

type Info = { status: "ok"; name: string; email: string | null; students: string[]; waiting: number } | { status: "used" | "expired" | "invalid" | "rate_limited" };

const PROBLEM: Record<Exclude<Info["status"], "ok">, { title: string; say: string }> = {
  used: { title: "Already used", say: "This invitation was already used. If it was you, sign in. If not, tell the school office." },
  expired: { title: "This invitation has expired", say: "Invitations work for 30 days. Ask the school office for a new one." },
  invalid: { title: "That code doesn’t work", say: "Check the letter or message and type the code again. If the office made you a newer one, use that." },
  rate_limited: { title: "Too many tries", say: "There were too many codes that didn’t work. Wait 15 minutes, then try again." },
};

async function Invitation({ code }: { code: string | null }) {
  const [asked, user] = await Promise.all([code ? phoneClient().rpc("observer_invitation_info", { p_code: code }) : null, getCurrentUser()]);
  if (asked?.error) {
    // Never the code.
    console.error("observer_invitation_info failed", asked.error.code, asked.error.message);
    return (
      <AuthCard title="Your invitation">
        <p role="alert">STEMwise couldn’t check this invitation just now. Wait a moment, then reload the page.</p>
      </AuthCard>
    );
  }
  const info: Info = (asked?.data as Info | undefined) ?? { status: "invalid" };
  if (info.status !== "ok") {
    const { title, say } = PROBLEM[info.status];
    return (
      <AuthCard title={title} testId="join-problem">
        <p>{say}</p>
        {info.status === "invalid" && <OpenCode />}
        {info.status === "used" && (
          // Signed in, /login goes Home.
          <a href="/login" className="btn btn-main w-full">
            {user ? "Go to Home" : "Sign in"}
          </a>
        )}
        <OfficeLine before="Need help?" />
      </AuthCard>
    );
  }
  const names = followedNames(info);
  return (
    <AuthCard title={`Welcome, ${info.name}`} testId="join-welcome">
      <p>The school office invited you to follow {info.students.length + info.waiting === 1 ? "your student" : "your students"} in STEMwise.</p>
      <div className="rounded-lg border border-itemline px-4 py-3">
        <p className="text-slate-600">You’ll be able to see</p>
        <p className="mt-0.5 text-base font-semibold">{names.charAt(0).toUpperCase() + names.slice(1)}</p>
      </div>
      <ul className="list-disc space-y-1 pl-5">
        <li>See classes, grades, what’s due and class news.</li>
        <li>You can look, not change anything.</li>
      </ul>
      {user?.isTestStudent ? (
        <p>You’re in student view. Leave it first, then open this invitation again.</p>
      ) : user ? (
        <JoinSignedIn code={code!} who={user.email && user.email !== user.displayName ? `${user.displayName} (${user.email})` : user.displayName} />
      ) : (
        <JoinChoices code={code!} name={info.name} email={info.email} providers={signInProviders()} />
      )}
      <p className="text-slate-600">Not {info.name}? Close this page and tell the school office.</p>
    </AuthCard>
  );
}
