import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CheckIn } from "@/app/ui/hand-in/check-in";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { SaveStatusProvider } from "@/app/ui/save-status";
import { WayBack } from "@/app/ui/way";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassWork } from "@/lib/class-content";
import { getHandInPage } from "@/lib/hand-in-data";
import { checkInPath, classGradesPath, handInPath } from "@/lib/paths";
import { takesPaper } from "@/lib/submit-by";

export const metadata: Metadata = { title: "Check in papers" };

// The papers a teacher has in hand (docs/how-submitted-design.md): one
// period's students, a tick for each paper. ?period= the period's hand-in.
export default function CheckInPage({ params, searchParams }: PageProps<"/classes/[id]/hand-ins/[handInId]/check-in">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, handInId }, query]) => (
          <Papers courseId={id} handInId={handInId} period={typeof query.period === "string" ? query.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Papers({ courseId, handInId, period }: { courseId: string; handInId: string; period: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassWork(teacherId, courseId);
  const page = content && (await getHandInPage(content, handInId));
  if (!page) notFound();
  if (!takesPaper(page.handIn.submitBy)) redirect(handInPath(courseId, handInId, "results"));
  const now = new Date().getTime();
  const open = page.periods.filter((p) => !p.archived);
  // The one asked for; else the first with a paper still to check in.
  const waits = (id: string) => page.students.some((s) => s.assignmentId === id && s.status !== "excused" && s.version === null && s.paper === null);
  const at = open.find((p) => p.id === period) ?? open.find((p) => waits(p.id)) ?? open[0] ?? null;
  return (
    <div className="space-y-4">
      <PageTop className="space-y-1">
        <WayBack href={handInPath(courseId, handInId, "results")} label={page.handIn.title} />
        <h1 className="page-title">Check in papers</h1>
        <p className="text-slate-700">{page.handIn.title}</p>
      </PageTop>
      {at === null ? (
        <p className="text-sm text-slate-700">Assign it to a period first. Then its students show here.</p>
      ) : (
        <SaveStatusProvider>
          <CheckIn
            key={at.id}
            courseId={courseId}
            handInId={handInId}
            assignmentId={at.id}
            periods={open.map((p) => ({ id: p.id, label: p.label, href: checkInPath(courseId, handInId, p.id) }))}
            dueAt={at.dueAt}
            students={page.students
              .filter((s) => s.assignmentId === at.id)
              .map((s) => ({ id: s.studentId, name: s.name, group: s.group, online: s.version !== null, excused: s.status === "excused", paper: s.paper, score: s.score, outOf: s.outOf, due: s.effectiveDueAt === null || Date.parse(s.effectiveDueAt) <= now }))}
            scoresHref={classGradesPath(courseId, { period: at.periodId })}
            backHref={handInPath(courseId, handInId, "results")}
          />
        </SaveStatusProvider>
      )}
    </div>
  );
}
