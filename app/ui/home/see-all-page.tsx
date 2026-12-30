import { WayBack } from "@/app/ui/way";
import { PageTop } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";

/** One of Home's "See all" pages: the way back, its name, then the rows. */
export function SeeAllPage({ title, say, action, children, back = { href: "/", label: "Home" } }: { title: string; /** A line under the title. */ say?: string; action?: React.ReactNode; children: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <ToastProvider>
      <PageTop>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <WayBack href={back.href} label={back.label} />
            <h1 className="page-title">{title}</h1>
            {say && <p className="mt-1 text-sm text-slate-600">{say}</p>}
          </div>
          {action}
        </div>
      </PageTop>
      <div className="space-y-4">{children}</div>
    </ToastProvider>
  );
}
