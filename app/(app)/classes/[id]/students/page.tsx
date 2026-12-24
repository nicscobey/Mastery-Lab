import { getNoteCounts } from "@/lib/student-notes-data";
import { EditorsOnly } from "@/app/ui/class-role";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassCodeCard } from "@/app/ui/class-code-card";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { GroupsBoard } from "@/app/ui/groups-board";
import { PeriodChips } from "@/app/ui/period-chips";
import { StudentsRoster } from "@/app/ui/students-roster";
import { requireClassTeacher } from "@/lib/class-access";
import { ToastProvider } from "@/app/ui/toast";
import { getClassWork } from "@/lib/class-content";
import { getGroups } from "@/lib/groups-data";
import { workFor } from "@/lib/list-work";
import { classGroupsPath, classStudentsPath, managePeriodsPath, studentPath } from "@/lib/paths";
import { getClassStudents } from "@/lib/students";

export const metadata: Metadata = {
  title: "Students",
};

// A class's Students tab (docs/redesign-phase-4-plan.md §1): a card per
// period with its class code, and the roster. ?period= selects one period;
// the old period page redirects here with it.
export default function StudentsPage({ params, searchParams }: PageProps<"/classes/[id]/students">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          query.view === "groups" ? (
            <Groups courseId={id} periodId={typeof query.period === "string" ? query.period : null} setId={typeof query.set === "string" ? query.set : null} />
          ) : (
            <Students courseId={id} periodId={typeof query.period === "string" ? query.period : null} />
          )
        ))}
      </Suspense>
    </main>
  );
}

/** The two sides of the tab. */
function Views({ courseId, period, groups }: { courseId: string; period: string | null; groups: boolean }) {
  return (
    <nav className="segments" aria-label="Show">
      <Link href={classStudentsPath(courseId, period)} aria-current={groups ? undefined : "page"} className="segment">
        Class list
      </Link>
      <Link href={classGroupsPath(courseId, { period })} aria-current={groups ? "page" : undefined} className="segment">
        Groups
      </Link>
    </nav>
  );
}

/** Lab tables, project teams and the teacher's own lists, one period at a time (docs/some-students-design.md §4). */
async function Groups({ courseId, periodId, setId }: { courseId: string; periodId: string | null; setId: string | null }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "see");
  const content = await getClassWork(teacherId, courseId);
  if (!content) notFound();
  const open = content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label }));
  const period = open.find((p) => p.id === periodId) ?? open[0] ?? null;
  const canEdit = access.canEdit && content.course.closedAt === null;
  const groups = period && (await getGroups(courseId, period.id));
  // Who to keep apart is only for making groups.
  const data = groups && (canEdit ? groups : { ...groups, apart: [] });
  const work = Object.fromEntries((data?.sets ?? []).filter((s) => s.kind === "list").map((s) => [s.id, s.groups[0]?.id ? workFor(content, period!.id, s.groups[0].id) : []]));
  return (
    <ToastProvider>
      <div className="space-y-6">
        <ClassHeader content={content} tab="students" />
        {period && data ? (
          <GroupsBoard views={<Views courseId={courseId} period={period.id} groups />} courseId={courseId} periods={open} period={period} data={data} selectedId={setId} work={work} now={new Date().getTime()} coTaught={access.shared} canEdit={canEdit} />
        ) : (
          <>
            <Views courseId={courseId} period={null} groups />
            <div className="empty-state px-5 py-6 text-sm">This class has no open periods. Add one from Manage periods first.</div>
          </>
        )}
      </div>
    </ToastProvider>
  );
}

async function Students({ courseId, periodId }: { courseId: string; periodId: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const data = await getClassStudents(teacherId, courseId);
  if (!data) notFound();
  const { content, periods } = data;
  const closed = content.course.closedAt !== null;

  // A selected period may be archived (from an old link); the chips list open ones.
  const selected = periods.find((p) => p.id === periodId) ?? null;
  const openPeriods = periods.filter((p) => !p.archived);
  const cards = selected ? [selected] : openPeriods;
  const inView = (periodOf: string) => !selected || periodOf === selected.id;
  const rows = data.active.filter((r) => inView(r.periodId));
  const removed = data.removed.filter((r) => inView(r.periodId));
  const studentHref = Object.fromEntries(
    [...data.active, ...data.removed].map((r) => [r.studentId, studentPath(courseId, r.studentId, { period: selected?.id })]),
  );

  const noteCounts = await getNoteCounts(courseId);

  return (
    <div className="space-y-6">
      <ClassHeader
        content={content}
        tab="students"
        aside={
          <PeriodChips
            periods={openPeriods}
            selectedId={selected?.id ?? null}
            allHref={classStudentsPath(courseId)}
            hrefFor={(id) => classStudentsPath(courseId, id)}
          />
        }
      />
      <Views courseId={courseId} period={selected?.id ?? null} groups={false} />

      <section aria-labelledby="periods" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="periods" className="text-xl font-bold text-slate-900">
            {selected ? "Period" : "Periods"}
          </h2>
          <EditorsOnly settings>
            <Link href={managePeriodsPath(courseId)} className={secondaryButtonClass}>
              Manage periods
            </Link>
          </EditorsOnly>
        </div>
        {cards.length === 0 ? (
          <div className="empty-state px-5 py-6 text-sm">
            This class has no open periods. Add one from Manage periods.
          </div>
        ) : (
          cards.map((p) => <ClassCodeCard key={p.id} period={p} closed={closed} />)
        )}
      </section>

      <StudentsRoster
        courseId={courseId}
        rows={rows}
        removed={removed}
        closed={closed}
        unitTitle={data.currentUnit?.title ?? null}
        studentHref={studentHref}
        noteCounts={noteCounts}
        emptyText={
          closed ? "No students were in it." : selected
            ? `No students in ${selected.label} yet. Share its class code to get started.`
            : "No students yet. Share a class code to get started."
        }
      />
    </div>
  );
}
