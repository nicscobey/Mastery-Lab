import type { Metadata } from "next";
import { Suspense } from "react";
import { ParentHome } from "@/app/ui/parent-home";
import { StudentHome } from "@/app/ui/student-home";
import { TeacherDashboard } from "@/app/ui/teacher-dashboard";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getStudentCourses } from "@/lib/student-pages-data";

export const metadata: Metadata = {
  title: "Home",
};

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard />
      </Suspense>
    </main>
  );
}

// Reads the session, so it streams in behind the Suspense boundary.
async function Dashboard() {
  const user = await requireUser();
  // A parent or guardian who isn't in any class themselves: their Family page is Home.
  if (user.isParent && !user.isTeacher && (await getStudentCourses(user.id)).length === 0) {
    return <ParentHome />;
  }
  const nameBanner = user.hasDefaultName && (
    <p className="mb-6 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="name-banner">
      {user.isTeacher
        ? "Add your name so your students recognize you."
        : "Add your name so your teachers recognize you."}{" "}
      <Link href="/profile" className="font-semibold underline hover:text-brand-700">
        Update your profile
      </Link>
    </p>
  );
  return (
    <>
      {nameBanner}
      {user.isTeacher ? (
        <TeacherDashboard userId={user.id} displayName={user.displayName} />
      ) : (
        <StudentHome userId={user.id} displayName={user.displayName} />
      )}
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading Home">
      <div className="h-8 w-64 rounded bg-slate-200/70" />
      <div className="mt-3 h-4 w-96 max-w-full rounded bg-slate-200/70" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-32 rounded-xl border border-slate-300 bg-white" />
        ))}
      </div>
    </div>
  );
}
