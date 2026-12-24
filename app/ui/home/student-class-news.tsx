import Link from "next/link";
import { EmptyLine, HomePanel, NavyTag, homeLink } from "@/app/ui/home/panels";
import { DismissPost } from "@/app/ui/home/dismiss-post";
import { PostedAt } from "@/app/ui/home/times";
import { RichContent } from "@/app/ui/rich-content";
import type { StudentPost } from "@/lib/class-news";
import { classNewsPath } from "@/lib/paths";
import { richToPlain } from "@/lib/rich-text-levels";
import type { FileMap } from "@/lib/rich-render";

const LONG = 700;

/**
 * Class news on a student's Home (and at the top of a class page, `wide`): one
 * new post at a time, until it's dismissed. Nothing before the first post.
 */
export function StudentClassNews({ posts, files, courseId = null, order, wide = false }: { posts: StudentPost[]; files: FileMap; courseId?: string | null; order?: number; wide?: boolean }) {
  if (posts.length === 0) return null;
  const fresh = posts.filter((p) => p.showing && !p.seen);
  const post = fresh[0];
  const all = (
    <Link href={classNewsPath(courseId)} className={`text-sm ${homeLink}`}>
      See all class news ({posts.length})
    </Link>
  );
  return (
    <HomePanel title="Class news" order={order} testId="class-news" action={wide ? all : undefined}>
      {post ? (
        <article className={`px-4 py-3 text-sm ${wide ? "flex flex-wrap items-center gap-x-6 gap-y-3" : ""}`} data-testid="class-news-card">
          <div className={wide ? "min-w-0 flex-1 basis-60" : ""}>
            {!wide && (
              <p className="flex items-center justify-between gap-2 text-slate-600">
                <span>{post.course}</span>
                <NavyTag>New</NavyTag>
              </p>
            )}
            <h3 className={`flex items-center gap-2 text-base font-semibold text-slate-900 ${wide ? "" : "mt-1"}`}>
              {post.title}
              {wide && <NavyTag>New</NavyTag>}
            </h3>
            <PostBody html={post.html} files={files} more={classNewsPath(courseId)} />
            <p className={`text-slate-600 ${wide ? "mt-1" : "mt-2"}`}>
              {post.teacher} · <PostedAt at={post.appearsAt} />
            </p>
          </div>
          <div className={`flex flex-wrap items-center gap-3 ${wide ? "" : "mt-3"}`}>
            <DismissPost id={post.id} title={post.title} />
            {fresh.length > 1 && (
              <span className="text-slate-600">
                {fresh.length - 1} more new {fresh.length === 2 ? "post" : "posts"}
              </span>
            )}
          </div>
        </article>
      ) : (
        <EmptyLine>You&rsquo;ve seen all the class news.</EmptyLine>
      )}
      {!wide && <p className="border-t border-slate-200 px-4 py-2.5 text-sm">{all}</p>}
    </HomePanel>
  );
}

/** A long message is cut off, with the way to the rest. */
function PostBody({ html, files, more }: { html: string; files: FileMap; more: string }) {
  if (!html) return null;
  const long = richToPlain(html, "full").length > LONG;
  return (
    <>
      <RichContent html={html} files={files} className={`mt-1 text-slate-900 ${long ? "max-h-56 overflow-hidden" : ""}`} />
      {long && (
        <Link href={more} className={`mt-1 inline-block ${homeLink}`}>
          Read the rest
        </Link>
      )}
    </>
  );
}
