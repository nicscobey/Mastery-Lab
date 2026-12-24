import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ProfileForm } from "@/app/ui/profile-form";
import { WhoCanSee } from "@/app/ui/observers/who-follows";
import { ReplayTutorialsButton } from "@/app/ui/replay-tutorials-button";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { requireUser } from "@/lib/auth";
import { getMyFamily } from "@/lib/family";
import { NEWS_SETTINGS } from "@/lib/paths";
import { getStudentCourses } from "@/lib/student-pages-data";
import { schoolYearOf } from "@/lib/school-calendar";

export const metadata: Metadata = {
  title: "Profile",
};

export default function ProfilePage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <h1 className="page-title">Profile</h1>
      </PageTop>
      <Suspense fallback={<div className="mt-6 h-64 panel" />}>
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const user = await requireUser();
  // Teachers' accounts are student accounts too, but only a student is followed: not a
  // teacher, and not an observer or the office with no class of their own.
  const studies = !user.isTeacher && !user.isTestStudent && ((!user.isParent && !user.isOffice) || (await getStudentCourses(user.id)).length > 0);
  const family = studies ? await getMyFamily() : null;
  const roles = [user.isTeacher && "Teacher", user.isAdmin && "Admin", user.isParent && "Observer", user.isOffice && !user.isAdmin && "School office", user.isTestStudent ? "Test student" : (user.isTeacher || studies) && "Student"].filter(Boolean).join(", ");
  return (
    <div className="mt-6 space-y-6">
      <Card className="p-6">
        {user.isTestStudent ? (
          <p className="text-slate-700">You&rsquo;re the Test student. Its name can&rsquo;t be changed, and it has no email.</p>
        ) : (
          <ProfileForm displayName={user.displayName} isTeacher={user.isTeacher} />
        )}
      </Card>
      <Card title="Account">
        <dl className="divide-y divide-slate-100 px-5 py-1 text-sm">
          <div className="flex gap-4 py-3">
            <dt className="w-24 shrink-0 text-slate-500">Email</dt>
            <dd className="text-slate-900">{user.isTestStudent ? "None" : (user.email ?? "—")}</dd>
          </div>
          <div className="flex gap-4 py-3">
            <dt className="w-24 shrink-0 text-slate-500">Roles</dt>
            <dd className="text-slate-900">{roles}</dd>
          </div>
        </dl>
      </Card>
      {user.isTeacher && (
        <Card title="School calendar" description="Your school's days and bell times, so due times can follow them.">
          <div className="px-5 py-4">
            <Link href="/profile/school-calendar" className="font-medium text-brand-700 hover:text-brand-800" data-testid="school-calendar-link">
              School calendar {schoolYearOf(new Date())} →
            </Link>
          </div>
        </Card>
      )}
      {user.isTeacher && (
        <Card title="Test alerts" description="A desktop alert when a student leaves a quiz or test, even while you're in another tab or app.">
          <TestAlertsSetup variant="settings" />
        </Card>
      )}
      {(user.isTeacher || studies) && (
        <Card title="News" description="What the News list in the menu tells you about.">
          <div className="px-5 py-4">
            <Link href={NEWS_SETTINGS} className="font-medium text-brand-700 hover:text-brand-800" data-testid="news-settings-link">
              News settings →
            </Link>
          </div>
        </Card>
      )}
      {family && (
        <Card title="Who can see my work">
          <WhoCanSee family={family} />
        </Card>
      )}
      <Card title="Tutorials" description="The guided popups that explain where things are.">
        <div className="px-5 py-4">
          <ReplayTutorialsButton />
        </div>
      </Card>
    </div>
  );
}
