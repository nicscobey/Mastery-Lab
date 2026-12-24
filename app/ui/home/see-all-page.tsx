import Link from "next/link";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";

/** One of Home's "See all" pages: the way back, its name, then the rows. */
export function SeeAllPage({ title, action, children, back = { href: "/", label: "Home" } }: { title: string; action?: React.ReactNode; children: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <ToastProvider>
      <PageTop>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href={back.href} className={backLinkClass}>
              ← {back.label}
            </Link>
            <h1 className="page-title">{title}</h1>
          </div>
          {action}
        </div>
      </PageTop>
      <div className="space-y-4">{children}</div>
    </ToastProvider>
  );
}
