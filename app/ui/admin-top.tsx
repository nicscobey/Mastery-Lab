import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageTabs } from "@/app/ui/page-tabs";
import { PageTop } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import { requireUser } from "@/lib/auth";
import { PROBLEMS_AND_IDEAS } from "@/lib/paths";

// Admin's parts (docs/admin-pages-design.md): the same top on each.
const TABS = [
  { id: "people", label: "People", href: "/admin" },
  { id: "classes", label: "Classes", href: "/admin/classes" },
  { id: "years", label: "School years", href: "/admin/years" },
  { id: "grading", label: "Grading", href: "/admin/grading" },
  { id: "office", label: "School office", href: "/admin/office" },
  { id: "help", label: "Problems and ideas", href: PROBLEMS_AND_IDEAS },
];
export type AdminTab = "people" | "classes" | "years" | "grading" | "office" | "help";

/** One of Admin's tabs. `actions` is the page's main button, top right. */
export function AdminPageFrame({ tab, actions, children }: { tab: AdminTab; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main data-testid="admin-page" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop tabs>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h1 className="page-title">Admin</h1>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
        <PageTabs tabs={TABS} current={tab} label="Admin" />
      </PageTop>
      <Suspense fallback={<div aria-busy="true" aria-label="Loading Admin" className="panel h-64" />}>
        <ToastProvider>{children}</ToastProvider>
      </Suspense>
    </main>
  );
}

/** Every Admin page starts with this: admins only, others go Home. The database checks again on every read and change. */
export async function requireAdmin() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  return user;
}
