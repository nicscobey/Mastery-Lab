import type { Metadata } from "next";
import { Suspense } from "react";
import { PostForm } from "@/app/ui/class-news/post-form";
import { EmptyLine } from "@/app/ui/home/panels";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { classNewsPath } from "@/lib/paths";
import { getPeriodChoices } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "New class news" };

// ?class=: opened from a class, whose periods start ticked.
export default function NewClassNewsPage({ searchParams }: PageProps<"/class-news/new">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((q) => (
          <New courseId={typeof q.class === "string" ? q.class : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function New({ courseId }: { courseId: string | null }) {
  const user = await requireTeacher();
  const periods = await getPeriodChoices();
  const only = new Set(periods.map((p) => p.courseId)).size === 1;
  const here = periods.filter((p) => only || p.courseId === courseId).map((p) => p.classId);
  return (
    <SeeAllPage title="New class news" back={{ href: classNewsPath(), label: "Class news" }}>
      {periods.length === 0 ? (
        <div className="panel">
          <EmptyLine>Add a class with a period first. Then you can post to its students.</EmptyLine>
        </div>
      ) : (
        <PostForm post={null} periods={periods} chosen={here} teacher={user.displayName} files={{}} />
      )}
    </SeeAllPage>
  );
}
