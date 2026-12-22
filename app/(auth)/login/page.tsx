import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/app/ui/auth-form";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <Card>
      <h1 className="bar px-5 py-3 text-xl font-bold">Sign in</h1>
      <div className="p-5 sm:p-6">
      <p className="mt-1 text-sm text-slate-500">
        Welcome back to STEMwise.
      </p>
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
