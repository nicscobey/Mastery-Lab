import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { AuthForm } from "@/app/ui/auth-form";
import { OtherWays } from "@/app/ui/other-ways";
import { SchoolColor } from "@/app/ui/school-color";
import { SchoolMark } from "@/app/ui/school-mark";
import { getSchoolAt } from "@/lib/schools-data";

export const metadata: Metadata = { title: "Sign in" };

const link = "inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-2";

/** A school's own sign-in page: its name, logo and color, and its office. Signing in works the same as at /login. */
export default function SchoolSignInPage({ params }: PageProps<"/at/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" aria-busy="true" />}>
      {params.then(({ slug }) => (
        <SchoolSignIn slug={slug.toLowerCase()} />
      ))}
    </Suspense>
  );
}

async function SchoolSignIn({ slug }: { slug: string }) {
  const at = await getSchoolAt(slug);
  if (!at) notFound();
  const { look, phone, email } = at;
  return (
    <div className="flex min-h-dvh flex-col">
      <SchoolColor color={look.color} />
      <header className="flex items-center gap-2.5 bg-navy px-4 py-2 sm:px-6">
        <SchoolMark look={look} size={38} />
        <span className="min-w-0 text-lg font-bold wrap-anywhere text-white">{look.name}</span>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <AuthCard title="Sign in" testId="school-sign-in">
            <OtherWays />
            <AuthForm mode="login" />
            <div className="border-t border-itemline pt-2">
              <Link href="/join" className={link}>
                I have an invitation code
              </Link>
              <p className="mt-1">
                Can’t get in? {phone || email ? "Contact the school office: " : "Ask the school office."}
                {phone && <strong className="whitespace-nowrap">{phone}</strong>}
                {phone && email && " or "}
                {email && (
                  <a href={`mailto:${email}`} className="font-semibold underline underline-offset-2 wrap-anywhere">
                    {email}
                  </a>
                )}
              </p>
            </div>
            <p className="text-slate-600">
              New here?{" "}
              <Link href="/signup" className="font-semibold text-brand-700 underline underline-offset-2">
                Create an account
              </Link>
            </p>
          </AuthCard>
          <p className="mt-4 text-center text-sm text-slate-600">Made with STEMwise</p>
        </div>
      </main>
    </div>
  );
}
