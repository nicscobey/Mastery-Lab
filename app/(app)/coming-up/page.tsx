import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyLine } from "@/app/ui/home/panels";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { ComingRows } from "@/app/ui/home/teacher-work";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { comingUp } from "@/lib/home-items";
import { getDatedWork } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Coming up" };

// Everything with a date still ahead, in every class, soonest first.
export default function ComingUpPage() {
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
  const work = await getDatedWork();
  const items = comingUp(work, new Date().getTime());
  return (
    <SeeAllPage title="Coming up">
      <section className="panel overflow-hidden" aria-label="Coming up">
        {items.length === 0 ? <EmptyLine>Nothing is coming up.</EmptyLine> : <ComingRows items={items} />}
      </section>
    </SeeAllPage>
  );
}
