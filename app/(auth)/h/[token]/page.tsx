import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PhoneHandIn } from "@/app/ui/hand-in/phone-hand-in";
import { isPhoneToken, phoneClient, toPhoneInfo } from "@/lib/hand-in/phone-db";

export const metadata: Metadata = {
  title: "Hand in from your phone",
  referrer: "no-referrer",
};

// The phone's page for one student's hand-in, from the QR code
// (docs/hand-in-grader-calendar-design.md). No sign-in: the link is the key,
// and it stops after 15 minutes or once they hand in.
export default function PhoneHandInPage({ params }: PageProps<"/h/[token]">) {
  return (
    <div className="panel p-5">
    <Suspense fallback={<p className="text-center text-sm text-slate-600">Loading…</p>}>
      {params.then(({ token }) => (
        <Phone token={token} />
      ))}
    </Suspense>
    </div>
  );
}

async function Phone({ token }: { token: string }) {
  const r = isPhoneToken(token) ? await phoneClient().rpc("hand_in_phone_info", { p_token: token }) : { data: null, error: null };
  if (r.error) {
    // The phone reached this page, so its connection works: the trouble is
    // between this server and the database. Logged (never the token).
    console.error("hand_in_phone_info failed", r.error.code, r.error.message);
    return (
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="phone-info-error">
        STEMwise couldn&rsquo;t check this code just now. Reload the page. If it happens again, go back to your computer and use its camera or choose files instead.
      </p>
    );
  }
  const info = toPhoneInfo(r.data as Record<string, unknown> | null);
  if (!info) {
    return (
      <div className="space-y-3 text-center" data-testid="phone-dead">
        <h1 className="text-lg font-semibold text-slate-900">This code has stopped working</h1>
        <p className="text-sm text-slate-700">
          A code works for 15 minutes, until you hand in. On your computer, choose <strong>Use your phone</strong> again for a new one.
        </p>
        <Link href="/h" className="text-sm font-medium text-brand-700 hover:underline">
          Type a code instead
        </Link>
      </div>
    );
  }
  return <PhoneHandIn token={token} info={info} />;
}
