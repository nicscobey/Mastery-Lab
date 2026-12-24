import type { Metadata } from "next";
import { Suspense } from "react";
import { AttentionRows, DismissedRows, Signs } from "@/app/ui/home/attention";
import { DismissedReports, ReportedRows } from "@/app/ui/home/reported";
import { ClassFilter } from "@/app/ui/home/class-filter";
import { EmptyLine, HomePanel } from "@/app/ui/home/panels";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { getReportedQuestions } from "@/lib/help-data";
import { needsAttentionPath } from "@/lib/paths";
import { getNeedsAttention, getTeacherDay } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Needs attention" };

// Everything in Home's "Needs attention", and what was dismissed from it.
// ?class= shows one class.
export default function NeedsAttentionPage({ searchParams }: PageProps<"/needs-attention">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((q) => (
          <Everyone courseId={typeof q.class === "string" ? q.class : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Everyone({ courseId }: { courseId: string | null }) {
  const user = await requireTeacher();
  const [{ rows, dismissed }, day, reported] = await Promise.all([getNeedsAttention(user.id), getTeacherDay(), getReportedQuestions()]);
  const classes = [...new Map(day.map((p) => [p.courseId, p.course]))].map(([id, name]) => ({ id, name }));
  const selected = classes.find((c) => c.id === courseId)?.id ?? null;
  // A sign found across several classes shows with every class.
  const shown = rows.filter((r) => !selected || r.courseId === selected || r.courseId === null);
  const periods = new Set(day.filter((p) => p.courseId === selected).map((p) => p.periodId));
  const gone = dismissed.filter((d) => !selected || d.periodId === null || periods.has(d.periodId));
  const questions = (reported ?? []).filter((q) => !selected || q.courseId === selected);
  const asked = questions.filter((q) => !q.dismissed);
  const answered = questions.filter((q) => q.dismissed);
  const help = shown.filter((r) => r.group === "help");
  const check = shown.filter((r) => r.group === "check");
  return (
    <SeeAllPage title="Needs attention">
      <ClassFilter path={needsAttentionPath()} classes={classes} selected={selected} />
      {reported === null && (
        <div className="panel">
          <EmptyLine>Questions students reported couldn’t be loaded. Reload the page to try again.</EmptyLine>
        </div>
      )}
      {asked.length > 0 && (
        <HomePanel title="Questions students reported" note={`(${asked.length})`} testId="reported-questions">
          <ReportedRows rows={asked} />
        </HomePanel>
      )}
      {reported !== null && shown.length === 0 && asked.length === 0 && (
        <div className="panel">
          <EmptyLine>Nobody needs a look right now.</EmptyLine>
        </div>
      )}
      {help.length > 0 && (
        <HomePanel title="May need help" note={`(${help.length})`} testId="may-need-help">
          <AttentionRows rows={help} />
        </HomePanel>
      )}
      {check.length > 0 && (
        <HomePanel title="Work to check" note={`(${check.length})`} testId="work-to-check">
          <Signs />
          <AttentionRows rows={check} />
        </HomePanel>
      )}
      {gone.length + answered.length > 0 && (
        <HomePanel title="Dismissed" testId="dismissed">
          <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">These come back by themselves if something changes.</p>
          {answered.length > 0 && <DismissedReports rows={answered} />}
          {gone.length > 0 && <DismissedRows rows={gone} />}
        </HomePanel>
      )}
    </SeeAllPage>
  );
}
