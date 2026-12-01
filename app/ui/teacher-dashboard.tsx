import Link from "next/link";
import { ClassProgress } from "@/app/ui/class-progress";
import { ClassesIcon, PlusIcon, ReviewsIcon, TargetIcon } from "@/app/ui/icons";
import { ProgressBar } from "@/app/ui/progress-bar";
import { RecentReviews } from "@/app/ui/recent-reviews";
import { StatCard } from "@/app/ui/stat-card";
import {
  classes,
  getDashboardTotals,
  masteryTarget,
  recentReviews,
} from "@/lib/sample-data";

// The figures are still fictional sample data; real class data replaces
// them in a later milestone.
export function TeacherDashboard({ displayName }: { displayName: string }) {
  const totals = getDashboardTotals();
  const activeReviewCount = recentReviews.filter(
    (r) => r.status === "Active",
  ).length;

  return (
    <>
      {/* Welcome */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-600/20 ring-inset">
            Sample data
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Welcome back, {displayName}
          </h1>
          <p className="mt-2 max-w-xl text-slate-600">
            You have {activeReviewCount} reviews in progress across{" "}
            {totals.activeClasses} classes. Here&rsquo;s where your students
            stand.
          </p>
        </div>
        <Link
          href="/reviews/new"
          className="inline-flex items-center justify-center gap-2 self-start rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:self-auto"
        >
          <PlusIcon className="size-4" />
          Create review
        </Link>
      </div>

      {/* Summary */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Active classes"
          value={String(totals.activeClasses)}
          detail={`${totals.totalStudents} students enrolled`}
          icon={ClassesIcon}
        />
        <StatCard
          label="Assigned reviews"
          value={String(totals.assignedReviews)}
          detail={`${activeReviewCount} open for practice`}
          icon={ReviewsIcon}
        />
        <StatCard
          label="Students at mastery target"
          value={`${totals.percentAtTarget}%`}
          detail={`${totals.studentsAtTarget} of ${totals.totalStudents} students at ${masteryTarget}% or above`}
          icon={TargetIcon}
        >
          <ProgressBar
            value={totals.percentAtTarget}
            label="Share of students at mastery target"
          />
        </StatCard>
      </div>

      {/* Detail sections */}
      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <RecentReviews reviews={recentReviews} />
        </div>
        <div className="min-w-0">
          <ClassProgress classes={classes} target={masteryTarget} />
        </div>
      </div>
    </>
  );
}
