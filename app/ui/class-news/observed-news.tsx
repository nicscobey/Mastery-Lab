import { EmptyLine, HomePanel, SeeAll } from "@/app/ui/home/panels";
import { PostList } from "@/app/ui/class-news/post-list";
import { PostedAt } from "@/app/ui/home/times";
import { RichContent } from "@/app/ui/rich-content";
import { getFamilyClassNews } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { observedPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

/** Class news on an observer's Home: the newest post for the student on screen (docs/home-news-design.md §4). */
export async function ObservedNews({ studentId, order }: { studentId: string; order?: number }) {
  const posts = (await getFamilyClassNews()).filter((p) => p.students.some((s) => s.id === studentId));
  const post = posts.find((p) => p.showing);
  const files = await filesFor(await createClient(), ...(post ? [post.html] : []));
  return (
    <HomePanel title="Class news" testId="class-news" order={order}>
      {post ? (
        <article className="px-4 py-3 text-sm" data-testid="class-news-card">
          <h3 className="text-base font-semibold text-slate-900">{post.title}</h3>
          <p className="mt-0.5 text-slate-600">
            {post.course} · {post.teacher} · <PostedAt at={post.appearsAt} />
          </p>
          <RichContent html={post.html} files={files} className="mt-1 text-slate-900" />
        </article>
      ) : (
        <EmptyLine>Nothing new right now.</EmptyLine>
      )}
      {posts.length > 0 && <SeeAll href={observedPath(studentId, "news")}>See all class news ({posts.length})</SeeAll>}
    </HomePanel>
  );
}

/** All of it, newest first. */
export async function ObservedNewsList({ studentId }: { studentId: string }) {
  const posts = (await getFamilyClassNews()).filter((p) => p.students.some((s) => s.id === studentId));
  const files = await filesFor(await createClient(), ...posts.map((p) => p.html));
  return posts.length === 0 ? (
    <div className="panel">
      <EmptyLine>No class news yet.</EmptyLine>
    </div>
  ) : (
    <PostList files={files} posts={posts.map((p) => ({ ...p, isNew: false, line: `${p.course} · ${p.teacher}` }))} />
  );
}
