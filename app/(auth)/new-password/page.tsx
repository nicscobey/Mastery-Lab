import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { NewPassword } from "@/app/ui/observers/sign-in-link";
import { requireUser } from "@/lib/auth";
import { NEW_PASSWORD } from "@/lib/observers";

export const metadata: Metadata = { title: "Choose a new password" };

/** After the office's sign-in link, and only then. */
export default function NewPasswordPage() {
  return (
    <AuthCard title="You’re in">
      <Suspense fallback={<p aria-busy="true">One moment…</p>}>
        <Choose />
      </Suspense>
    </AuthCard>
  );
}

async function Choose() {
  const user = await requireUser();
  if (!(await cookies()).has(NEW_PASSWORD)) redirect("/");
  return (
    <>
      <p>
        Choose a new password, so you can sign in next time with <strong className="wrap-anywhere">{user.email}</strong>. Your old one doesn’t work anymore.
      </p>
      <NewPassword />
    </>
  );
}
