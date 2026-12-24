import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HelpInbox } from "@/app/ui/help/help-inbox";
import { PageSkeleton } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import { requireUser } from "@/lib/auth";
import { getHelpInbox } from "@/lib/help-data";

export const metadata: Metadata = { title: "Problems and ideas" };

// Admin › Problems and ideas (docs/help-design.md §5): what people sent with
// Help. Admins only; others go Home, and the database checks again.
export default function ProblemsAndIdeasPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Inbox />
      </Suspense>
    </main>
  );
}

async function Inbox() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  return (
    <ToastProvider>
      <HelpInbox notes={await getHelpInbox()} />
    </ToastProvider>
  );
}
