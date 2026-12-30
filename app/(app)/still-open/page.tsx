import type { Metadata } from "next";
import { Suspense } from "react";
import { StillOpenRows } from "@/app/ui/home/happening-now";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { getSharedClasses } from "@/lib/class-staff-data";
import { isLive } from "@/lib/home-items";
import { getDatedWork } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Still open" };

// Quizzes and tests students can still take after the days they were given
// for: what "Happening now" on Home no longer shows.
export default function StillOpenPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Everything />
      </Suspense>
    </main>
  );
}

async function Everything() {
  await requireTeacher();
  const [work, shared] = await Promise.all([getDatedWork(), getSharedClasses()]);
  const now = new Date().getTime();
  return (
    <SeeAllPage title="Still open from earlier days" say="Students who haven’t finished can still take these. Close one when you’re done with it.">
      <section className="panel overflow-hidden" aria-label="Still open">
        <StillOpenRows work={work.filter((w) => isLive(w, now))} cannotClose={shared.filter((c) => c.role === "helper").map((c) => c.id)} />
      </section>
    </SeeAllPage>
  );
}
