import { PageTop } from "@/app/ui/page-top";
import Link from "next/link";
import { Card } from "@/app/ui/card";
import { LinkStudentForm } from "@/app/ui/link-student-form";
import { LocalTime } from "@/app/ui/local-time";
import { EmptyLine, HomePanel, SeeAll } from "@/app/ui/home/panels";
import { PostedAt } from "@/app/ui/home/times";
import { RichContent } from "@/app/ui/rich-content";
import { andList } from "@/lib/class-news";
import { getFamilyClassNews } from "@/lib/class-news-data";
import { filesFor } from "@/lib/content-files-data";
import { classNewsPath, familyClassPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import {
  familyKindWord,
  getFamilyStudent,
  getLinkedStudents,
  splitDue,
  type FamilyClass,
  type FamilyDueItem,
  type FamilySkill,
  type FamilyStudentView,
} from "@/lib/family";

/** How many posts an observer's Home shows before "See all". */
const FAMILY_POSTS = 3;

// Home for a parent or guardian (docs/roles-design.md §3): each linked
// student's classes, what's coming up, and skill levels. Read-only; rendered
// inside a <Suspense> boundary.
export async function ParentHome() {
  const [students, posts] = await Promise.all([getLinkedStudents(), getFamilyClassNews()]);
  const files = await filesFor(await createClient(), ...posts.filter((p) => p.showing).slice(0, FAMILY_POSTS).map((p) => p.html));
  const views = await Promise.all(
    students.map(async (s) => ({
      id: s.id,
      view: await getFamilyStudent(s.id),
    })),
  );
  const shown = views.filter(
    (v): v is { id: string; view: FamilyStudentView } => v.view !== null,
  );

  return (
    <div data-testid="parent-home">
      <PageTop>
        <h1 className="page-title">
          Family
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          What your student sees: their classes, what&apos;s due and their skill
          levels. You can look, not change anything.
        </p>
      </PageTop>
      {posts.length > 0 && (
        <HomePanel title="Class news" testId="class-news">
          {posts.some((p) => p.showing) ? (
            <ul className="divide-y divide-slate-200 text-sm">
              {posts
                .filter((p) => p.showing)
                .slice(0, FAMILY_POSTS)
                .map((p) => (
                  <li key={p.id} className="px-4 py-3" data-testid="class-news-card">
                    <h3 className="text-base font-semibold text-slate-900">{p.title}</h3>
                    <p className="mt-0.5 text-slate-600">
                      <strong className="text-slate-900">{andList(p.students.map((s) => s.name))}</strong> · {p.course} · {p.teacher} · <PostedAt at={p.appearsAt} />
                    </p>
                    <RichContent html={p.html} files={files} className="mt-1 text-slate-900" />
                  </li>
                ))}
            </ul>
          ) : (
            <EmptyLine>Nothing new right now.</EmptyLine>
          )}
          <SeeAll href={classNewsPath()}>See all class news ({posts.length})</SeeAll>
        </HomePanel>
      )}
      <div className="mt-6 space-y-6">
        {shown.map(({ id, view }) => (
          <StudentSummary key={id} id={id} view={view} />
        ))}
        <Card
          title={shown.length ? "Link another student" : "Link your student"}
          description="Your student makes a family code in their Profile, under Family access. It works once, for 7 days."
        >
          <div className="max-w-sm px-5 py-4">
            <LinkStudentForm />
          </div>
        </Card>
      </div>
    </div>
  );
}

function StudentSummary({ id, view }: { id: string; view: FamilyStudentView }) {
  const { coming } = splitDue(view.due);
  return (
    <div data-testid="family-student">
      <Card title={view.name}>
        <div className="grid gap-6 px-5 py-4 md:grid-cols-2">
          <section>
            <h3 className="text-sm font-semibold text-slate-900">Coming up</h3>
            {coming.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">
                Nothing due in the next three weeks.
              </p>
            ) : (
              <DueList items={coming.slice(0, 5)} />
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-900">Classes</h3>
            {view.classes.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">
                Not in any classes right now.
              </p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {view.classes.map((c) => (
                  <li key={`${c.courseId}:${c.period}`}>
                    <Link href={familyClassPath(id, c.courseId)} className="font-medium text-brand-700 underline underline-offset-2">
                      {c.course}
                    </Link>
                    <span className="text-slate-500">
                      {" "}
                      · {[c.period, c.teacher].filter(Boolean).join(" · ")}
                    </span>
                    <SkillLine
                      skills={view.skills.filter(
                        (s) => s.courseId === c.courseId,
                      )}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="border-t border-slate-200 px-5 py-3">
          <Link
            href={`/family/${id}`}
            className="text-sm font-medium text-brand-700 hover:text-brand-800"
          >
            See everything for {view.name} →
          </Link>
        </div>
      </Card>
    </div>
  );
}

function SkillLine({ skills }: { skills: FamilySkill[] }) {
  if (skills.length === 0)
    return <p className="text-slate-500">No skills practiced yet</p>;
  const proficient = skills.filter((s) => s.status === "proficient").length;
  return (
    <p className="text-slate-600">
      Proficient in{" "}
      <span className="font-semibold text-slate-900">
        {proficient} of {skills.length}
      </span>{" "}
      skills practiced
    </p>
  );
}

export function DueList({ items }: { items: FamilyDueItem[] }) {
  return (
    <ul
      className="mt-2 divide-y divide-slate-100 text-sm"
      data-testid="family-due"
    >
      {items.map((d) => (
        <li
          key={`${d.kind}:${d.id}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"
        >
          <span className="min-w-0">
            <span className="font-medium text-slate-900">{d.title}</span>
            <span className="text-slate-500">
              {" "}
              · {familyKindWord(d.kind)} · {d.className}
            </span>
          </span>
          <span className="shrink-0 text-slate-600">
            {d.excused ? (
              "Excused"
            ) : (
              <>
                {d.kind === "quiz" || d.kind === "test" ? "opens " : "due "}
                <LocalTime value={d.at} weekday />
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ClassSkills({
  cls,
  skills,
}: {
  cls: FamilyClass;
  skills: FamilySkill[];
}) {
  return (
    <section data-testid="family-class">
      <h3 className="font-semibold text-slate-900">
        {cls.course}{" "}
        <span className="font-normal text-slate-500">
          · {[cls.period, cls.teacher].filter(Boolean).join(" · ")}
        </span>
      </h3>
      {skills.length === 0 ? (
        <p className="mt-1 text-sm text-slate-600">No skills practiced yet.</p>
      ) : (
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {skills.map((s) => (
            <li
              key={s.skill}
              className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1"
            >
              <span className="min-w-0 text-slate-800">{s.skill}</span>
              <span
                className={
                  s.status === "proficient"
                    ? "shrink-0 font-medium text-accent-700"
                    : "shrink-0 text-slate-600"
                }
              >
                {s.status === "proficient" ? "Proficient" : "Developing"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
