import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PostForm } from "@/app/ui/class-news/post-form";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { getTeacherPosts } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { classNewsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { getPeriodChoices } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Edit class news" };

export default function EditClassNewsPage({ params }: PageProps<"/class-news/[id]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ id }) => (
          <Edit id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function Edit({ id }: { id: string }) {
  const user = await requireTeacher();
  const [{ posts }, periods] = await Promise.all([getTeacherPosts(), getPeriodChoices()]);
  const post = posts.find((p) => p.id === id);
  if (!post) notFound();
  const files = await filesFor(await createClient(), post.html);
  return (
    <SeeAllPage title="Edit class news" back={{ href: classNewsPath(), label: "Class news" }}>
      <PostForm key={post.id} post={post} periods={periods} chosen={post.periods.map((p) => p.classId)} teacher={user.displayName} files={files} />
    </SeeAllPage>
  );
}
