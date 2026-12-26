import { Suspense } from "react";
import { PageTabs } from "@/app/ui/page-tabs";
import { PageTop } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import { STAFF, STAFF_HELP, STAFF_PEOPLE, STAFF_RECORD } from "@/lib/paths";

const TABS = [
  { id: "schools", label: "Schools", href: STAFF },
  { id: "help", label: "Problems and ideas", href: STAFF_HELP },
  { id: "staff", label: "Staff", href: STAFF_PEOPLE },
  { id: "record", label: "Record", href: STAFF_RECORD },
];

/** One of the STEMwise staff tabs. `actions` is the page's main button, top right. */
export function StaffFrame({ tab, actions, children }: { tab: "schools" | "help" | "staff" | "record"; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main data-testid="staff-page" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <ToastProvider>
        <PageTop tabs>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h1 className="page-title">STEMwise staff</h1>
            {actions && (
              <Suspense fallback={null}>
                <div className="flex flex-wrap gap-2">{actions}</div>
              </Suspense>
            )}
          </div>
          <PageTabs tabs={TABS} current={tab} label="STEMwise staff" />
        </PageTop>
        <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="panel h-64" />}>{children}</Suspense>
      </ToastProvider>
    </main>
  );
}
