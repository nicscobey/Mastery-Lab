import { EmptyLine, HomePanel, SeeAll } from "@/app/ui/home/panels";
import { PostedAt } from "@/app/ui/home/times";
import { RichContent } from "@/app/ui/rich-content";
import { andList } from "@/lib/class-news";
import { getFamilyClassNews } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { observedNewsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

/** How many posts show before "See all". */
const MOST = 3;

/**
 * Class news for an observer (docs/home-news-design.md §4): for every student
 * they follow, or only `studentId`'s on that student's page. Nothing at all
 * until there's a first post.
 */
export async function ObservedNews({ studentId }: { studentId?: string }) {
  const all = await getFamilyClassNews();
  const posts = studentId ? all.filter((p) => p.students.some((s) => s.id === studentId)) : all;
  if (posts.length === 0) return null;
  const showing = posts.filter((p) => p.showing).slice(0, MOST);
  const files = await filesFor(await createClient(), ...showing.map((p) => p.html));
  return (
    <HomePanel title="Class news" testId="class-news">
      {showing.length > 0 ? (
        <ul className="divide-y divide-slate-200 text-sm">
          {showing.map((p) => (
            <li key={p.id} className="px-4 py-3" data-testid="class-news-card">
              <h3 className="text-base font-semibold text-slate-900">{p.title}</h3>
              <p className="mt-0.5 text-slate-600">
                {!studentId && (
                  <>
                    <strong className="text-slate-900">{andList(p.students.map((s) => s.name))}</strong> ·{" "}
                  </>
                )}
                {p.course} · {p.teacher} · <PostedAt at={p.appearsAt} />
              </p>
              <RichContent html={p.html} files={files} className="mt-1 text-slate-900" />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyLine>Nothing new right now.</EmptyLine>
      )}
      <SeeAll href={observedNewsPath()}>See all class news ({all.length})</SeeAll>
    </HomePanel>
  );
}
