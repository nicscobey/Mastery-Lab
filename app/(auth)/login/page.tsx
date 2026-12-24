import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/app/ui/auth-form";
import { Card } from "@/app/ui/card";
import { Message } from "@/app/ui/message";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Card>
      <h1 className="bar px-5 py-3 text-xl font-bold">Sign in</h1>
      <div className="p-5 sm:p-6">
      <p className="mt-1 text-sm text-slate-500">
        Welcome back to STEMwise.
      </p>
      <Suspense>
        <Ended searchParams={searchParams} />
      </Suspense>
      <div className="mt-6">
        <AuthForm mode="login" />
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        New to STEMwise?{" "}
        <Link href="/signup" className="font-semibold text-brand-700 underline">
          Create an account
        </Link>
      </p>
      </div>
    </Card>
  );
}

/** After an admin ended the sign-in (/auth/signed-out). */
async function Ended({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  if (!(await searchParams).ended) return null;
  return (
    <Message kind="info" title="You’ve been signed out" className="mt-4 text-sm">
      <p>Sign in again to keep going. If that doesn&apos;t work, ask the school office.</p>
    </Message>
  );
}
