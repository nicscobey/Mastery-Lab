import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Link problem",
};

export default function AuthErrorPage() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">
        That link didn&rsquo;t work
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        The confirmation link may have expired or already been used. Try
        signing in; if your email still needs confirming, sign up again to get
        a new link.
      </p>
      <Link
        href="/login"
        className="mt-6 inline-block text-sm font-medium text-indigo-700 hover:text-indigo-800"
      >
        Go to sign in &rarr;
      </Link>
    </Card>
  );
}
