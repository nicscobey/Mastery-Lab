import { NavyTag } from "@/app/ui/home/panels";
import { PostedAt } from "@/app/ui/home/times";
import { RichContent } from "@/app/ui/rich-content";
import type { FileMap } from "@/lib/rich-render";

/** Class news to read, newest first: a student's or an observer's list. */
export function PostList({ posts, files }: { posts: { id: string; title: string; html: string; appearsAt: string; line: React.ReactNode; isNew: boolean }[]; files: FileMap }) {
  return (
    <section className="panel overflow-hidden" aria-label="Posts">
      <ul className="divide-y divide-slate-200 text-sm">
        {posts.map((p) => (
          <li key={p.id} id={p.id} className="scroll-mt-16 px-4 py-3" data-testid="class-post">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">{p.title}</h2>
              {p.isNew && <NavyTag>New</NavyTag>}
            </div>
            <p className="mt-0.5 text-slate-600">
              {p.line} · <PostedAt at={p.appearsAt} />
            </p>
            <RichContent html={p.html} files={files} className="mt-1.5 text-slate-900" />
          </li>
        ))}
      </ul>
    </section>
  );
}
