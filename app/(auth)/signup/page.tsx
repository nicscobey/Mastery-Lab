import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/app/ui/auth-form";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Create account",
};

export default function SignupPage() {
  return (
    <Card>
      <h1 className="bar px-5 py-3 text-xl font-bold">Create your account</h1>
      <div className="p-5 sm:p-6">
      <p className="mt-1 text-sm text-slate-500">
        New accounts start as student accounts. Teachers redeem an invitation
        after signing in. Following a student? You don&apos;t need this page: use
        the{" "}
        <Link href="/join" className="font-semibold text-brand-700 underline">
          invitation from the school office
        </Link>
        .
      </p>
      <div className="mt-6">
        <AuthForm mode="signup" />
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-700 underline">
          Sign in
        </Link>
      </p>
      </div>
    </Card>
  );
}
