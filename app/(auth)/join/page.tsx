import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { OpenCode } from "@/app/ui/observers/code-form";
import { OfficeLine } from "@/app/ui/observers/office-contact";

export const metadata: Metadata = { title: "Enter your code" };

// Where a printed letter sends someone with no phone to scan its square.
export default function JoinPage() {
  return (
    <AuthCard title="Enter your code">
      <p>It’s in the letter or message from the school office.</p>
      <OpenCode />
      <p className="text-slate-600">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-700 underline underline-offset-2">
          Sign in
        </Link>
      </p>
      <Suspense fallback={null}>
        <OfficeLine before="No code, or it doesn’t work?" />
      </Suspense>
    </AuthCard>
  );
}
