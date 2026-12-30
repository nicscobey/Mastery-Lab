import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { NotYourRun } from "@/app/ui/labs/not-your-run";
import { FirstVersionLoader } from "@/app/ui/labs/first-version-loader";
import { LessonPlayer, type LessonRun } from "@/app/ui/lessons/lesson-player";
import { DensityLoader } from "@/app/ui/labs/density/density-loader";
import { DissectionLoader } from "@/app/ui/labs/dissection/dissection-loader";
import { InvestigationLoader } from "@/app/ui/labs/investigation/investigation-loader";
import { TitrationLoader } from "@/app/ui/labs/titration/titration-loader";
import { labAccess, type LabAccess } from "@/lib/labs/access";
import { requireUser } from "@/lib/auth";
import { isAssigned, isOwnAttempt } from "@/lib/labs/assigned";
import { bonesFor } from "@/lib/labs/dissection/class-list";
import { isDissection } from "@/lib/labs/dissection/labs";
import { isFirstVersion } from "@/lib/labs/first-versions";
import { getLesson } from "@/lib/lessons/catalog";
import { LAB_ID as JAR } from "@/lib/labs/investigation/constants";
import { getLab, labPageHref } from "@/lib/labs/registry";

export async function generateMetadata({ params }: PageProps<"/labs/[labId]/lab">): Promise<Metadata> {
  return { title: getLesson((await params).labId)?.name ?? "Lab" };
}

// The lab itself (full screen): titration, a region on the dissection table, or the density lab
// (while that one is Coming soon: only a teacher's Preview, or in development),
// or a first version (lib/labs/first-versions.ts: only a teacher's Preview).
// The lab page (/labs/[labId]) links here with ?mode=guided|free, and
// ?for= whose page the link was on, and ?new=1 for "Start a new attempt instead". The test tools (?dev=1) are for
// development builds and a teacher's Preview (?preview=1): lib/labs/access.ts.
// Exactly one screen tall (fits 1280×800).
// A lesson plays here too (docs/lessons-design.md): lessonRun below.
export default function LabRunPage({ params, searchParams }: PageProps<"/labs/[labId]/lab">) {
  return (
    <main className="flex h-dvh flex-col px-4 pb-4 sm:px-6 lg:px-10">
      <Suspense fallback={<div className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-slate-900" aria-busy="true" />}>
        {Promise.all([params, searchParams, labAccess(searchParams)]).then(async ([{ labId }, query, access]) => {
          const lab = getLab(labId);
          // The page checks who is signed in before it opens (?for=).
          if (lab && typeof query.for === "string" && query.for !== access.me) {
            const user = await requireUser();
            const who = user.isTeacher || user.isAdmin ? "staff" : user.isParent ? "observer" : "student";
            return <NotYourRun what={lab.lesson ? "lesson" : "lab"} who={who} own={labPageHref(labId, who === "student" && typeof query.assignment === "string" ? query.assignment : null)} />;
          }
          if (lab?.lesson) return <LessonPlayer key={JSON.stringify(query)} lessonId={labId} title={lab.name} run={await lessonRun(labId, query, access)} />;
          // A student needs an assignment open to them, whatever address they typed.
          if (access.saves && lab?.status === "available") {
            const id = typeof query.assignment === "string" ? query.assignment : null;
            if (query.mode !== "guided" || !id || !(await isAssigned(labId, id))) redirect(labPageHref(labId, id));
          }
          if (labId === "density" && lab && (lab.status === "available" || access.devTools)) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <DensityLoader access={access} />
              </>
            );
          }
          if (isDissection(labId) && lab) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <DissectionLoader labId={labId} title={lab.name} access={access} list={await bonesFor(labId, access.saves && typeof query.assignment === "string" ? query.assignment : null, access.preview && typeof query.class === "string" ? query.class : null)} />
              </>
            );
          }
          if (labId === JAR && lab) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <InvestigationLoader access={access} />
              </>
            );
          }
          if (isFirstVersion(labId) && lab && access.preview) {
            return (
              <>
                <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
                <FirstVersionLoader id={labId} mode={query.mode === "guided" ? "guided" : query.mode === "free" ? "free_play" : null} />
              </>
            );
          }
          if (labId !== "titration" || lab?.status !== "available") notFound();
          return (
            <>
              <PageTop className="mb-4 py-3">
                  <h1 className="page-title">{lab.name}</h1>
                </PageTop>
              <TitrationLoader access={access} />
            </>
          );
        })}
      </Suspense>
    </main>
  );
}

/**
 * How a lesson opens. A student needs it assigned to them, like a lab, and
 * may come from their score page: ?new=1 for six new questions (?from=start
 * for all of it again), ?practice= one skill of ?attempt=, or ?attempt= alone
 * when nothing is written yet. Anyone else is trying it, and nothing is saved.
 */
async function lessonRun(lessonId: string, query: Record<string, string | string[] | undefined>, access: LabAccess): Promise<LessonRun> {
  if (!access.saves) return { kind: "preview" };
  const one = (name: string) => (typeof query[name] === "string" ? query[name] : null);
  const assignment = one("assignment");
  const attempt = one("attempt");
  if (attempt) {
    const user = await requireUser();
    // Theirs, at this lesson: a made-up one doesn't open it.
    if (!(await isOwnAttempt(lessonId, attempt, user.id))) redirect(labPageHref(lessonId, null));
    const practice = one("practice");
    return practice ? { kind: "practice", skill: practice, attemptId: attempt, practiced: one("practiced") ?? "" } : { kind: "explain", attemptId: attempt };
  }
  if (!assignment || !(await isAssigned(lessonId, assignment))) redirect(labPageHref(lessonId, assignment));
  return { kind: "student", me: access.me!, assignment, startNew: query.new === "1", fromEnd: query.new === "1" && query.from !== "start" };
}
