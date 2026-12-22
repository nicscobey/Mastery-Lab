import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { StudentLabs } from "@/app/ui/labs/labs-home";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Labs",
};

// The Labs page (docs/labs-dashboard-design.md): students' free play. The
// teacher Labs dashboard retired in phase 7 (decision 12): labs are added
// from a class, and its parts moved to Home, Overview and the lab's page.
export default function LabsPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Labs />
      </Suspense>
    </main>
  );
}

async function Labs() {
  const user = await requireUser();
  if (user.isTeacher) redirect("/classes?choose=lab");
  return <StudentLabs userId={user.id} />;
}
