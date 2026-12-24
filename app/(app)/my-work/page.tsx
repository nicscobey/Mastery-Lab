import type { Metadata } from "next";
import { Suspense } from "react";
import { AllMyWork } from "@/app/ui/home/all-my-work";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { getStudentHome } from "@/lib/student-home-data";
import { getStudentCourses } from "@/lib/student-pages-data";

export const metadata: Metadata = { title: "My work" };

// "See all my work": everything still to do in every class, what was
// dismissed, and what's done this week.
export default function MyWorkPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Work />
      </Suspense>
    </main>
  );
}

async function Work() {
  const user = await requireUser();
  const data = await getStudentHome(user.id, await getStudentCourses(user.id));
  return (
    <SeeAllPage title="My work">
      <AllMyWork data={data} />
    </SeeAllPage>
  );
}
