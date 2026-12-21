import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/app/ui/auth-form";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Create account",
};

export default function SignupPage() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">
        Create your account
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        New accounts start as student accounts. Teachers redeem an invitation
        after signing in. Parents and guardians enter their student&apos;s
        family code after signing in.
      </p>
      <div className="mt-6">
        <AuthForm mode="signup" />
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-brand-700 hover:text-brand-800">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
