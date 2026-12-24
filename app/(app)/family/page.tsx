import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ParentHome } from "@/app/ui/parent-home";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Students",
};

// Anyone signed in can link a student here with an observer code;
// it's where an observer starts (docs/roles-design.md §3).
export default function FamilyPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Family />
      </Suspense>
    </main>
  );
}

async function Family() {
  await requireUser();
  return <ParentHome />;
}
