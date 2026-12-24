import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PostList } from "@/app/ui/class-news/post-list";
import { PostsRead } from "@/app/ui/class-news/posts-read";
import { SeenSwitch, TeacherPosts } from "@/app/ui/class-news/teacher-posts";
import { ClassFilter } from "@/app/ui/home/class-filter";
import { EmptyLine } from "@/app/ui/home/panels";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { andList } from "@/lib/class-news";
import { getFamilyClassNews, getMyClassNews, getTeacherPosts } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { classNewsPath, classPath, newClassNewsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { getPeriodChoices } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Class news" };

// All class news (docs/home-news-design.md §4): a teacher's own posts, a
// student's, or the ones for the students an observer follows. ?class= shows
// one class's; ?for=students, an observer's, for someone who also has their own.
export default function ClassNewsPage({ searchParams }: PageProps<"/class-news">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((q) => (
          <News courseId={typeof q.class === "string" ? q.class : null} observed={q.for === "students"} />
        ))}
      </Suspense>
    </main>
  );
}

async function News({ courseId, observed }: { courseId: string | null; observed: boolean }) {
  const user = await requireUser();
  if (observed && user.isParent) return <ObserverNews />;
  if (user.isTeacher) return <TeacherNews user={user} courseId={courseId} />;
  const mine = await getMyClassNews();
  if (user.isParent && mine.length === 0) return <ObserverNews />;
  return <StudentNews courseId={courseId} />;
}

async function TeacherNews({ user, courseId }: { user: CurrentUser; courseId: string | null }) {
  const [{ posts, showSeen }, choices] = await Promise.all([getTeacherPosts(), getPeriodChoices()]);
  const classes = [...new Map(choices.map((p) => [p.courseId, p.course]))].map(([id, name]) => ({ id, name }));
  const selected = classes.find((c) => c.id === courseId) ?? null;
  const shown = selected ? posts.filter((p) => p.periods.some((x) => x.courseId === selected.id)) : posts;
  return (
    <SeeAllPage
      title="Class news"
      back={selected ? { href: classPath(selected.id), label: selected.name } : undefined}
      action={
        <Link href={newClassNewsPath(selected?.id)} className="btn btn-main">
          Post class news
        </Link>
      }
    >
      <ClassFilter path={classNewsPath()} classes={classes} selected={selected?.id ?? null} />
      {posts.length > 0 && <SeenSwitch on={showSeen} />}
      {shown.length === 0 ? (
        <div className="panel">
          <EmptyLine>Nothing posted yet. Class news shows on your students’ Home and at the top of their class page.</EmptyLine>
        </div>
      ) : (
        <TeacherPosts posts={shown} showSeen={showSeen} teacherEmail={user.email ?? null} oneClass={selected !== null || classes.length === 1} />
      )}
    </SeeAllPage>
  );
}

async function StudentNews({ courseId }: { courseId: string | null }) {
  const posts = await getMyClassNews();
  const classes = [...new Map(posts.flatMap((p) => (p.courseIds.length === 1 ? [[p.courseIds[0], p.course] as const] : [])))].map(([id, name]) => ({ id, name }));
  const selected = classes.find((c) => c.id === courseId) ?? null;
  const shown = selected ? posts.filter((p) => p.courseIds.includes(selected.id)) : posts;
  const files = await filesFor(await createClient(), ...shown.map((p) => p.html));
  return (
    <SeeAllPage title="Class news">
      <PostsRead key={selected?.id ?? "all"} ids={shown.filter((p) => !p.seen).map((p) => p.id)} />
      <ClassFilter path={classNewsPath()} classes={classes} selected={selected?.id ?? null} />
      {shown.length === 0 ? (
        <div className="panel">
          <EmptyLine>No class news yet.</EmptyLine>
        </div>
      ) : (
        <PostList files={files} posts={shown.map((p) => ({ ...p, line: `${p.course} · ${p.teacher}`, isNew: !p.seen }))} />
      )}
    </SeeAllPage>
  );
}

async function ObserverNews() {
  const posts = await getFamilyClassNews();
  const files = await filesFor(await createClient(), ...posts.map((p) => p.html));
  return (
    <SeeAllPage title="Class news" back={{ href: "/family", label: "Students" }}>
      {posts.length === 0 ? (
        <div className="panel">
          <EmptyLine>No class news yet.</EmptyLine>
        </div>
      ) : (
        <PostList
          files={files}
          posts={posts.map((p) => ({
            ...p,
            isNew: false,
            line: (
              <>
                <strong className="text-slate-900">{andList(p.students.map((s) => s.name))}</strong> · {p.course} · {p.teacher}
              </>
            ),
          }))}
        />
      )}
    </SeeAllPage>
  );
}
