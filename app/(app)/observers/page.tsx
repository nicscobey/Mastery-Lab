import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { OfficeList } from "@/app/ui/observers/office-list";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import { requireOffice } from "@/lib/auth";
import { getOfficeObservers, getSchoolOffice } from "@/lib/observers-data";
import { IMPORT_OBSERVERS, inviteObserverPath } from "@/lib/paths";

export const metadata: Metadata = { title: "Observers" };

// The school office's one page (docs/observers-design.md): who follows which
// student. Names and school emails only, never a grade, a class or any work.
export default function ObserversPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton />}>
        <Observers />
      </Suspense>
    </main>
  );
}

async function Observers() {
  await requireOffice();
  const [observers, office] = await Promise.all([getOfficeObservers(), getSchoolOffice()]);
  return (
    <ToastProvider>
      <PageTop className="print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div>
            <h1 className="page-title">Observers</h1>
            <p className="mt-1 text-sm text-slate-600">Everyone who follows a student. You can’t see grades or work here.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={IMPORT_OBSERVERS} className="btn btn-plain">
              Add many from a list
            </Link>
            <Link href={inviteObserverPath()} className="btn btn-main">
              Invite an observer
            </Link>
          </div>
        </div>
      </PageTop>
      <OfficeList observers={observers} office={office} now={new Date().getTime()} />
    </ToastProvider>
  );
}
