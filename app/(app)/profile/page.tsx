import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ProfileForm } from "@/app/ui/profile-form";
import { FamilyAccess } from "@/app/ui/family-access";
import { ReplayTutorialsButton } from "@/app/ui/replay-tutorials-button";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { requireUser } from "@/lib/auth";
import { getMyFamily } from "@/lib/family";
import { schoolYearOf } from "@/lib/school-calendar";

export const metadata: Metadata = {
  title: "Profile",
};

export default function ProfilePage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Profile</h1>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-300 bg-white" />}>
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const user = await requireUser();
  const roles = [user.isTeacher && "Teacher", user.isAdmin && "Admin", user.isParent && "Parent", "Student"].filter(Boolean).join(", ");
  // Teachers' accounts are student accounts too, but family codes are for students.
  const family = user.isTeacher ? null : await getMyFamily();
  return (
    <div className="mt-6 space-y-6">
      <Card className="p-6">
        <ProfileForm displayName={user.displayName} isTeacher={user.isTeacher} />
      </Card>
      <Card title="Account">
        <dl className="divide-y divide-slate-100 px-5 py-1 text-sm">
          <div className="flex gap-4 py-3">
            <dt className="w-24 shrink-0 text-slate-500">Email</dt>
            <dd className="text-slate-900">{user.email ?? "—"}</dd>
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
      {family && (
        <Card title="Family access" description="Let a parent or guardian see how you're doing.">
          <FamilyAccess family={family} />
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
