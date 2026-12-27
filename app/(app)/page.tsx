import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NewsFromPage } from "@/app/ui/news/news-from-page";
import { ObserverHome } from "@/app/ui/observers/observer-home";
import { StudentHome } from "@/app/ui/student-home";
import { TeacherDashboard } from "@/app/ui/teacher-dashboard";
import Link from "next/link";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { ZONE_COOKIE, zoneOr } from "@/lib/news";
import { getNews } from "@/lib/news-data";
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
      <Suspense fallback={null}>
        <HomeNews />
      </Suspense>
    </main>
  );
}

/**
 * Opening the site on Home reads nearly everything the News list needs, so the
 * list comes with it. Going to Home from another page doesn't read it again
 * (use-news.ts), and neither does a browser whose time zone isn't known yet.
 */
async function HomeNews() {
  if ((await headers()).get("sec-fetch-dest") !== "document") return null;
  const zone = (await cookies()).get(ZONE_COOKIE)?.value;
  const user = zone ? await getCurrentUser() : null;
  if (!zone || !user) return null;
  // They have no News button (app/ui/sidebar.tsx).
  if ((user.isParent || user.isOffice) && !user.isTeacher && !user.isAdmin && (await getStudentCourses(user.id)).length === 0) return null;
  return (
    <NewsFromPage
      news={getNews(user, zoneOr(zone)).catch((e) => {
        console.error("News:", e);
        return null;
      })}
    />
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
