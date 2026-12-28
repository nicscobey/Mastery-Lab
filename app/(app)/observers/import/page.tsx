import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ImportObservers } from "@/app/ui/observers/import-list";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { requireOffice } from "@/lib/auth";
import { getOfficeObservers, getOfficeStudents, getSchoolOffice } from "@/lib/observers-data";
import { OBSERVERS } from "@/lib/paths";

export const metadata: Metadata = { title: "Add many observers" };

export default function ImportObserversPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton />}>
        <Import />
      </Suspense>
    </main>
  );
}

async function Import() {
  await requireOffice();
  const [students, observers, office] = await Promise.all([getOfficeStudents(), getOfficeObservers(), getSchoolOffice()]);
  return (
    <>
      <PageTop className="print:hidden">
        <Link href={OBSERVERS} className={backLinkClass}>
          ← Observers
        </Link>
        <h1 className="page-title">Add many from a list</h1>
        <p className="mt-1 text-sm text-slate-600">
          A spreadsheet saved as a .csv, with each student’s school email, the observer’s name, the observer’s email and who they are (parent, guardian or tutor). One line for each student and observer.
        </p>
      </PageTop>
      <ImportObservers students={students} observerEmails={observers.flatMap((o) => (o.kind === "joined" && o.email ? [o.email] : []))} office={office} />
    </>
  );
}
