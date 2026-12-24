import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ObserverHome } from "@/app/ui/observers/observer-home";
import { StudentHome } from "@/app/ui/student-home";
import { TeacherDashboard } from "@/app/ui/teacher-dashboard";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { OBSERVERS } from "@/lib/paths";
import { getStudentCourses } from "@/lib/student-pages-data";

export const metadata: Metadata = {
  title: "Home",
};

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Dashboard />
      </Suspense>
    </main>
  );
}

// Reads the session, so it streams in behind the Suspense boundary.
async function Dashboard() {
  const user = await requireUser();
  // Not in any class themselves: an observer's Home is their student, and the school office has one page.
  if ((user.isParent || (user.isOffice && !user.isAdmin)) && !user.isTeacher && (await getStudentCourses(user.id)).length === 0) {
    if (!user.isParent) redirect(OBSERVERS);
    return <ObserverHome />;
  }
  const nameBanner = user.hasDefaultName && (
    <p className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="name-banner">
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
      {user.isTeacher ? (
        <TeacherDashboard userId={user.id} displayName={user.displayName} note={nameBanner} />
      ) : (
        <StudentHome userId={user.id} displayName={user.displayName} note={nameBanner} testStudent={user.isTestStudent} />
      )}
    </>
  );
}
