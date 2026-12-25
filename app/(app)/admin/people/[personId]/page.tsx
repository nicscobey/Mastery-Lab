import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SchoolAdmin, SigningIn, StudentObservers } from "@/app/ui/admin/person";
import { requireAdmin } from "@/app/ui/admin-top";
import { Card } from "@/app/ui/card";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { backLinkClass, PageSkeleton, PageTop } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import { calledName, changeText, kindWord, periodList } from "@/lib/admin-people";
import { getPerson } from "@/lib/admin-people-data";
import { isUuid } from "@/lib/classes";
import { adminClassesOf, adminPersonPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Admin: Person",
};

// One person's account (docs/admin-pages-design.md): why they can't sign in,
// their classes and observers, and what admins changed. Never work or grades.
export default function AdminPersonPage({ params }: PageProps<"/admin/people/[personId]">) {
  return (
    <main data-testid="admin-person" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <ToastProvider>
          <PersonPage params={params} />
        </ToastProvider>
      </Suspense>
    </main>
  );
}

const headClass = "px-3 py-2";
const cellClass = "px-3 py-2 align-top wrap-anywhere";

async function PersonPage({ params }: Pick<PageProps<"/admin/people/[personId]">, "params">) {
  await requireAdmin();
  const { personId } = await params;
  const person = isUuid(personId) ? await getPerson(personId) : null;
  if (!person) notFound();
  const called = calledName(person.name);
  return (
    <>
      <PageTop>
        <Link href="/admin" className={backLinkClass}>
          ← People
        </Link>
        <h1 className="page-title wrap-anywhere">{person.name}</h1>
        <p className="text-sm text-slate-600">{kindWord({ kind: person.kind, admin: person.isAdmin, teaches: person.kind === "teacher" ? person.isTeacher : undefined })}</p>
      </PageTop>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <SigningIn person={person} />
          {person.isTeacher && (
            <Card title="Classes" action={person.teaches.length > 0 && <Link href={adminClassesOf(person.id)} className={smallSecondaryButtonClass}>Move classes</Link>}>
              {person.teaches.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-600">No classes yet.</p>
              ) : (
                <table className="site-table w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={`w-[46%] ${headClass}`}>Class</th>
                      <th scope="col" className={`w-[26%] ${headClass}`}>Periods</th>
                      <th scope="col" className={`w-[28%] ${headClass}`}>Students</th>
                    </tr>
                  </thead>
                  <tbody>
                    {person.teaches.map((c) => (
                      <tr key={c.courseId}>
                        <th scope="row" className={`${cellClass} font-semibold`}>{c.name}</th>
                        <td className={cellClass}>{periodList(c.periods) || "None"}</td>
                        <td className={cellClass}>{c.students}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}
          {(person.kind === "student" || person.inClasses.length > 0) && (
            <Card title={person.isTeacher ? "Classes as a student" : "Classes"}>
              {person.inClasses.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-600">Not in a class.</p>
              ) : (
                <>
                  <table className="site-table w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className={`w-[44%] ${headClass}`}>Class</th>
                        <th scope="col" className={`w-[18%] ${headClass}`}>Period</th>
                        <th scope="col" className={`w-[38%] ${headClass}`}>Teacher</th>
                      </tr>
                    </thead>
                    <tbody>
                      {person.inClasses.map((c, i) => (
                        <tr key={`${c.courseId}:${i}`}>
                          <th scope="row" className={`${cellClass} font-semibold`}>{c.name}</th>
                          <td className={cellClass}>{periodList([c.period])}</td>
                          <td className={cellClass}>{c.teacher}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-600">
                    Grades and work stay with {called}&rsquo;s teachers. Admins don&rsquo;t see them here.
                  </p>
                </>
              )}
            </Card>
          )}
          {person.follows.length > 0 && (
            <Card title="Students">
              <ul className="divide-y divide-slate-200 text-sm">
                {person.follows.map((s) => (
                  <li key={s.id} className="px-4 py-2.5">
                    <Link href={adminPersonPath(s.id)} className="font-semibold wrap-anywhere text-brand-700 underline underline-offset-2">
                      {s.name}
                    </Link>
                    <span className="block text-slate-600">
                      Since <LocalTime value={s.since} dateOnly />
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          {person.kind === "student" && <StudentObservers person={person} />}
          {person.isTeacher && <SchoolAdmin person={person} />}
          {person.changes.length > 0 && (
            <Card title="Changes by admins">
              <ul className="divide-y divide-slate-200 text-sm" data-testid="admin-changes">
                {person.changes.map((c, i) => (
                  <li key={i} className="px-4 py-2.5">
                    <p className="wrap-anywhere text-slate-900">{changeText(c)}</p>
                    <p className="text-slate-600">
                      {c.by && `${c.by} · `}
                      <LocalTime value={c.at} dateOnly />
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
