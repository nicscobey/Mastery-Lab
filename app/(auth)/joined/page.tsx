import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/app/ui/auth-card";
import { requireUser } from "@/lib/auth";
import { firstNameOf } from "@/lib/class-overview";
import { getLinkedStudents } from "@/lib/family";
import { andNames } from "@/lib/observers";

export const metadata: Metadata = { title: "You’re in" };

/** The last step of joining: who they can see now, and how to come back. */
export default function JoinedPage() {
  return (
    <Suspense
      fallback={
        <AuthCard title="You’re in">
          <p aria-busy="true">One moment…</p>
        </AuthCard>
      }
    >
      <Joined />
    </Suspense>
  );
}

async function Joined() {
  const user = await requireUser();
  if (!user.isParent) redirect("/");
  const students = await getLinkedStudents();
  const names = andNames(students.map((s) => firstNameOf(s.name)));
  // Someone who also teaches or studies here has their own Home; their students are beside it.
  const home = user.isTeacher || user.isAdmin ? "/family" : "/";
  return (
    <AuthCard title="You’re in" testId="joined">
      {students.length > 0 ? (
        <div className="rounded-lg border border-itemline px-4 py-3">
          <p className="text-slate-600">You can see</p>
          <p className="mt-0.5 text-base font-semibold">{names}</p>
        </div>
      ) : (
        <p>Your student hasn’t signed in to STEMwise yet. They show here by themselves once they join their first class.</p>
      )}
      <p>Next time, go to the same address and sign in. You won’t need the code again.</p>
      <Link href={home} className="btn btn-main w-full">
        {students.length > 0 ? `See ${names}` : "Go to Home"}
      </Link>
      <p className="text-slate-600">Tip: add this page to your phone’s home screen, so it opens like an app.</p>
    </AuthCard>
  );
}
