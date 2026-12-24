import type { Metadata } from "next";
import { Suspense } from "react";
import { ObservedNewsList } from "@/app/ui/class-news/observed-news";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { firstNameOf } from "@/lib/class-overview";

export const metadata: Metadata = { title: "Class news" };

/** Everything the teachers of the student on screen have posted. */
export default function ObservedNewsPage({ params }: PageProps<"/family/[studentId]/news">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedSubPage studentId={studentId} page="news" title={(v) => `Class news for ${firstNameOf(v.name)}`} say="What the teachers have posted, newest first.">
            {() => <ObservedNewsList studentId={studentId} />}
          </ObservedSubPage>
        ))}
      </Suspense>
    </main>
  );
}
