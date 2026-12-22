import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Link problem",
};

export default function AuthErrorPage() {
  return (
    <Card>
      <h1 className="bar px-5 py-3 text-xl font-bold">That link didn&rsquo;t work</h1>
      <div className="p-5 sm:p-6">
      <p className="mt-2 text-sm text-slate-600">
        The confirmation link may have expired or already been used. Try
        signing in; if your email still needs confirming, sign up again to get
        a new link.
      </p>
      <Link
        href="/login"
        className="mt-6 inline-block text-sm font-semibold text-brand-700 underline"
      >
        Go to sign in &rarr;
      </Link>
      </div>
    </Card>
  );
}
