import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { PickTeam } from "@/app/ui/pick-team";
import { requireUser } from "@/lib/auth";
import { getTeamsToPick } from "@/lib/my-groups-data";
import { classGroupsPath, classPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Pick your team",
};

// Where a student picks their team, from the class's Overview or Home.
export default function TeamsPage({ params }: PageProps<"/classes/[id]/teams/[setId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>{params.then(({ id, setId }) => <Teams courseId={id} setId={setId} />)}</Suspense>
    </main>
  );
}

async function Teams({ courseId, setId }: { courseId: string; setId: string }) {
  const user = await requireUser();
  if (user.isTeacher) redirect(classGroupsPath(courseId, { set: setId }));
  const data = await getTeamsToPick(setId);
  if (!data || data.courseId !== courseId) notFound();
  return (
    <>
      <PageTop>
        <Link href={classPath(courseId)} className="inline-flex min-h-8 items-center text-sm font-medium text-slate-600 hover:text-slate-900">
          ← {data.course}
        </Link>
        <h1 className="page-title">{data.open ? "Pick your team" : data.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {data.open && `${data.name} · `}Up to {data.max} on each
        </p>
      </PageTop>
      <PickTeam data={data} me={user.displayName} />
    </>
  );
}
