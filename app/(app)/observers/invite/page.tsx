import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InviteObserver } from "@/app/ui/observers/invite";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { requireOffice } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { getOfficeStudents, getSchoolOffice } from "@/lib/observers-data";
import { OBSERVERS } from "@/lib/paths";

export const metadata: Metadata = { title: "Invite an observer" };

// ?student= opens it with that student picked.
export default function InviteObserverPage({ searchParams }: PageProps<"/observers/invite">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((q) => (
          <Invite studentId={typeof q.student === "string" && isUuid(q.student) ? q.student : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Invite({ studentId }: { studentId: string | null }) {
  await requireOffice();
  const [office, students] = await Promise.all([getSchoolOffice(), studentId ? getOfficeStudents() : []]);
  return (
    <>
      <PageTop className="print:hidden">
        <Link href={OBSERVERS} className={backLinkClass}>
          ← Observers
        </Link>
        <h1 className="page-title">Invite an observer</h1>
      </PageTop>
      <InviteObserver key={studentId ?? ""} office={office} start={students.filter((s) => s.id === studentId)} />
    </>
  );
}
