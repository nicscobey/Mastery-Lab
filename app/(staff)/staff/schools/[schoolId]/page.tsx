import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { Facts } from "@/app/ui/facts";
import { LocalTime } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { Agreement, ChangeSchool, InviteAdmin, TurnOff, TurnOn, WaitingAdmins } from "@/app/ui/staff/school-parts";
import { RecordList } from "@/app/ui/staff/record-list";
import { ToastProvider } from "@/app/ui/toast";
import { requireStaff } from "@/lib/auth";
import { STAFF } from "@/lib/paths";
import { fileSpace, signInPath, zoneName } from "@/lib/schools";
import { domainsText, schoolName, schoolNeeds, schoolStatus } from "@/lib/staff";
import { getStaffRecord, getStaffSchools } from "@/lib/staff-data";

export const metadata: Metadata = { title: "School" };

// One school, for STEMwise staff (docs/many-schools-design.md §7).
export default function StaffSchoolPage({ params }: PageProps<"/staff/schools/[schoolId]">) {
  return (
    <main data-testid="staff-school" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <ToastProvider>
          {params.then(({ schoolId }) => (
            <School id={schoolId} />
          ))}
        </ToastProvider>
      </Suspense>
    </main>
  );
}

async function School({ id }: { id: string }) {
  await requireStaff();
  const { schools } = await getStaffSchools();
  const s = schools.find((x) => x.id === id);
  if (!s) notFound();
  const record = await getStaffRecord(s.id);
  const needs = schoolNeeds(s);
  const name = schoolName(s);
  return (
    <>
      <PageTop>
        <Link href={STAFF} className={backLinkClass}>
          ← Schools
        </Link>
        <h1 className="page-title wrap-anywhere">{name}</h1>
        <p className="text-sm text-slate-600">{schoolStatus(s)}</p>
      </PageTop>
      <div className="space-y-4">
        {s.off && (
          <Message kind="warn" title={`${name} is turned off.`}>
            <p>
              Since <LocalTime value={s.off.at} dateOnly />: {s.off.reason}
            </p>
            <TurnOn id={s.id} name={name} />
          </Message>
        )}
        {needs.length > 0 && (
          <Message kind="warn" title={`${name} isn’t open yet.`}>
            <p>{needs.join(" ")} Until it opens, no student can be added.</p>
          </Message>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-4 text-sm">
            <Card title="About this school" action={<ChangeSchool school={s} />}>
              <Facts
                rows={[
                  ["School", name],
                  ["Sign-in page", !s.slug ? "Not set" : <Link key="at" href={signInPath(s.slug)} prefetch={false} className="font-medium text-brand-700 underline underline-offset-2">{signInPath(s.slug)}</Link>],
                  ["School email", s.emailDomains.length ? `Ends in ${domainsText(s.emailDomains)}` : "Not set"],
                  ["Time zone", zoneName(s.timeZone)],
                  ["Privacy agreement", s.practice && !s.agreement ? "Not needed for a practice school" : <Agreement key="paper" schoolId={s.id} name={name} agreement={s.agreement} />],
                ]}
              />
            </Card>
            <Card title="Admins" action={!s.off && <InviteAdmin schoolId={s.id} name={name} />}>
              {s.admins.length === 0 ? (
                <p className="px-4 py-3 text-slate-600">No admin has joined yet.</p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {s.admins.map((a) => (
                    <li key={a.email} className="flex flex-wrap items-baseline gap-x-4 px-4 py-2.5">
                      <span className="w-44 font-semibold wrap-anywhere">{a.me ? "You" : a.name}</span>
                      <span className="min-w-0 flex-1 basis-52 wrap-anywhere">{a.email}</span>
                      <span className="text-slate-600">
                        Last here: {a.lastHere ? <LocalTime value={a.lastHere} dateOnly /> : "Not yet"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <WaitingAdmins invited={s.invited} />
            </Card>
            <Card title="How much it’s used">
              <Facts
                rows={[
                  ["Teachers", s.teachers.toLocaleString("en-US")],
                  ["Students", s.students.toLocaleString("en-US")],
                  ["Classes this year", s.classes.toLocaleString("en-US")],
                  ["File space", fileSpace(s.bytes)],
                ]}
              />
            </Card>
            <Card title="Record">
              <RecordList notes={record} />
            </Card>
          </div>
          <div className="min-w-0 space-y-4 text-sm">
            <Card title="You can’t see students here">
              <p className="px-4 py-3">Staff see how many people there are, never students’ names, work or grades.</p>
            </Card>
            {!s.off && (
              <Card title="Turn the school off">
                <div className="space-y-2 px-4 py-3">
                  <p>No one can sign in. Nothing is deleted, and you can turn it back on.</p>
                  <TurnOff id={s.id} name={s.name} people={s.people} />
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
