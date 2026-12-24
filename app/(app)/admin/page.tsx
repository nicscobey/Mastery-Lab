import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import {
  FamilyLinks,
  InviteTeacherForm,
  WaitingInvites,
} from "@/app/ui/admin-teachers";
import { AdminGradingSection } from "@/app/ui/admin-grading";
import { AdminClosingSection } from "@/app/ui/admin-closing";
import { AdminSemestersSection } from "@/app/ui/admin-semesters";
import { LocalTime } from "@/app/ui/local-time";
import { getAdminPage } from "@/lib/admin";
import { getHelpWaiting } from "@/lib/help-data";
import { PROBLEMS_AND_IDEAS } from "@/lib/paths";
import { getAdminGrading } from "@/lib/letters-data";
import { getAdminClosing } from "@/lib/semester-close-data";
import { getAdminTerms } from "@/lib/semester-data";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Admin",
};

// What's school-wide (docs/roles-design.md §2): the teachers and their
// invitations. Admins only; others go Home. Admins don't see students' work
// in other teachers' classes.
export default function AdminPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <h1 className="page-title">
          Admin
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Your school&apos;s grading settings and teachers. Teachers run their
          own classes; you invite them here.
        </p>
      </PageTop>
      <Suspense
        fallback={
          <div
            aria-busy="true"
            aria-label="Loading Admin"
            className="mt-6 h-64 panel"
          />
        }
      >
        <Admin />
      </Suspense>
    </main>
  );
}

async function Admin() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  const [{ teachers, waiting, links }, grading, terms, closing, help] = await Promise.all([getAdminPage(), getAdminGrading(), getAdminTerms(), getAdminClosing(), getHelpWaiting()]);
  return (
    <div
      className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      data-testid="admin-page"
    >
      <div className="min-w-0 space-y-6">
        <AdminClosingSection closing={closing} />
        <AdminSemestersSection terms={terms} classes={grading.classes} />
        <AdminGradingSection grading={grading} rules={terms.rules} />
        <Card title={`Teachers (${teachers.length})`}>
          {teachers.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-600">
              No teachers yet. Invite one.
            </p>
          ) : (
            <ul
              className="divide-y divide-slate-100"
              data-testid="admin-teachers"
            >
              {teachers.map((t) => (
                <li
                  key={t.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-3 text-sm"
                >
                  <span className="min-w-0 wrap-anywhere">
                    <span className="font-medium text-slate-900">{t.name}</span>
                    {t.email && (
                      <span className="text-slate-500"> · {t.email}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    since <LocalTime value={t.since} monthDay />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Observers"
          description="Parents, guardians and tutors who can see a student, read-only. Students add them with an observer code."
        >
          <FamilyLinks links={links} />
        </Card>
      </div>
      <div className="space-y-6">
        <Card title="Problems and ideas" description="What people send with the Help button.">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
            <span className="text-slate-900">{help.new === 0 ? "Nothing new" : `${help.new} new`}</span>
            <Link href={PROBLEMS_AND_IDEAS} className={secondaryButtonClass}>
              Open the list
            </Link>
          </div>
        </Card>
        <Card title="Invite a teacher">
          <div className="px-5 py-4">
            <InviteTeacherForm />
          </div>
        </Card>
        <Card title="Invitations waiting">
          <WaitingInvites invites={waiting} />
        </Card>
      </div>
    </div>
  );
}
