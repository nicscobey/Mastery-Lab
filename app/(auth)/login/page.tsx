import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/app/ui/auth-form";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">
        Sign in
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        Welcome back to Mastery Lab.
      </p>
      <div className="mt-6">
        <AuthForm mode="login" />
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        New to Mastery Lab?{" "}
        <Link href="/signup" className="font-medium text-indigo-700 hover:text-indigo-800">
          Create an account
        </Link>
      </p>
    </Card>
  );
}
