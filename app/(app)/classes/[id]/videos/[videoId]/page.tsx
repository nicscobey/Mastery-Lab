import { ResultsPanel } from "@/app/ui/video/video-results";
import { HelperItem } from "@/app/ui/helper-item";
import { WhoProvider } from "@/app/ui/who";
import { getWho } from "@/lib/who-data";
import type { Metadata } from "next";
import Link from "next/link";
import { NotGivenNote } from "@/app/ui/not-given-note";
import { OnlyTestStudent } from "@/app/ui/only-test-student";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SaveChanges } from "@/app/ui/save-changes";
import { ActionButton } from "@/app/ui/action-button";
import { UnassignButton } from "@/app/ui/assign-button";
import { ToastProvider } from "@/app/ui/toast";
import { MoreMenu } from "@/app/ui/assessment-after";
import { getCanvasDue } from "@/lib/canvas-due";
import { VideoBuilder } from "@/app/ui/video/video-builder";
import { VideoBuilderSkeleton } from "@/app/ui/video/video-builder-skeleton";
import { requireClassTeacher } from "@/lib/class-access";
import { seenBy, whenOpen } from "@/lib/open-work";
import { getOpenWork } from "@/lib/open-work-data";
import { getItemSemester } from "@/lib/semester-data";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath } from "@/lib/paths";
import { getCompletedTutorials } from "@/lib/tutorials";
import { duplicateVideo, removeVideo, setVideoArchived, setVideoPeriodArchived } from "@/lib/video-actions";
import { getVideoPage } from "@/lib/video-data";
import { parseVideoTab } from "@/lib/videos";

export const metadata: Metadata = {
  title: "Video",
};

// A video in its class (docs/unit-videos-design.md): one page with
// Video & questions · Settings · Periods & dates · Results. "Add video and
// open it" lands here with ?new=1 (the name selected); ?tab= keeps the tab.
export default function VideoPage({ params, searchParams }: PageProps<"/classes/[id]/videos/[videoId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<VideoBuilderSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, videoId }, query]) => (
          <Video courseId={id} videoId={videoId} tab={query.tab} isNew={query.new === "1"} />
        ))}
      </Suspense>
    </main>
  );
}

async function Video({ courseId, videoId, tab, isNew }: { courseId: string; videoId: string; tab: unknown; isNew: boolean }) {
  const { user, teacherId, access } = await requireClassTeacher(courseId, "see");
  const [content, tutorials] = await Promise.all([getClassContent(teacherId, courseId), getCompletedTutorials()]);
  if (!content) notFound();
  const page = await getVideoPage(content, videoId);
  if (!page) notFound();
  const { video, periods, students, started } = page;
  if (!access.canEdit) {
    const placed = content.videos.find((v) => v.videoId === videoId);
    if (!placed) notFound();
    return (
      <HelperItem content={content} item={{ ...placed, kind: "video" }}>
        <ResultsPanel
          courseId={courseId}
          video={video}
          periods={periods}
          students={students}
          questions={page.questions}
          answers={page.answers}
          watchCounts={page.watchCounts}
          now={page.now}
          teacherEmail={user.email}
        />
      </HelperItem>
    );
  }
  const semester = await getItemSemester(page.activityId);
  const now = new Date().getTime();
  const whenItOpens = whenOpen(periods, now);
  const [work, whoData] = await Promise.all([getOpenWork("video", video.id), getWho(courseId, "video", video.id, periods.map((p) => p.id))]);
  const unit = content.units.find((u) => u.id === page.unitId);
  const taken = new Set(periods.map((p) => p.periodId));
  const unassigned = content.periods.filter((p) => !p.archived && !taken.has(p.id)).map((p) => ({ id: p.id, label: p.label }));

  const duplicate = <ActionButton action={duplicateVideo.bind(null, courseId, video.id)} label="Duplicate" pendingLabel="Duplicating…" />;
  const more = video.archived ? (
    <ActionButton action={setVideoArchived.bind(null, courseId, video.id, false)} label="Unarchive" pendingLabel="Unarchiving…" />
  ) : (
    <MoreMenu>
      {duplicate}
      {started ? (
        <ActionButton
          action={setVideoArchived.bind(null, courseId, video.id, true)}
          label="Archive"
          pendingLabel="Archiving…"
          confirmMessage={`Archive ${video.title}? Students stop seeing it; their progress stays.`}
        />
      ) : (
        <ActionButton
          action={removeVideo.bind(null, courseId, video.id)}
          label="Remove from class"
          pendingLabel="Removing…"
          tone="danger"
          confirmMessage={`Remove ${video.title} from this class? Nobody has watched it yet, so nothing is lost.`}
        />
      )}
    </MoreMenu>
  );
  const rowActions = Object.fromEntries(
    periods.map((p) => [
      p.id,
      p.archived ? (
        <ActionButton key={p.id} action={setVideoPeriodArchived.bind(null, courseId, p.id, false)} label="Restore" pendingLabel="Restoring…" />
      ) : (
        <span key={p.id} className="inline-flex flex-wrap justify-end gap-1">
          {!students.some((s) => s.assignmentId === p.id && s.status !== "not_started") && <UnassignButton courseId={courseId} kind="video" assignmentId={p.id} label={p.label} />}
          <ActionButton
            action={setVideoPeriodArchived.bind(null, courseId, p.id, true)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmMessage={`Archive ${video.title} in ${p.label}? Students there stop seeing it; their progress stays.`}
          />
        </span>
      ),
    ]),
  );

  // Around the builder, which starts over when its periods change: "Assigned · Undo" stays.
  return (
    <ToastProvider>
      <SaveChanges
        courseId={courseId}
        kind="video"
        itemId={video.id}
        open={!video.archived && whenItOpens.open}
        opensAt={video.archived ? null : whenItOpens.opensAt}
        who={seenBy(periods.filter((r) => !r.archived && Date.parse(r.opensAt) <= now).map((r) => r.label))}
        work={work}
      >
        <WhoProvider kind="video" title={video.title} data={whoData}>
          <VideoBuilder
            key={periods.map((p) => `${p.id}:${p.archived}`).join()}
            courseId={courseId}
            canvasDue={await getCanvasDue(courseId, "video", video.id)}
            breadcrumb={
              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
                  {content.course.name}
                </Link>
                <span aria-hidden>/</span>
                <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
                  {unit?.title ?? "No unit"}
                </Link>
                <span aria-hidden>/</span>
                <span className="text-slate-900">Video</span>
              </nav>
            }
            video={video}
            notice={started && !video.archived ? await OnlyTestStudent({ kind: "video", itemId: video.id, periods: content.periods }) : null}
            periods={periods}
            unassigned={unassigned}
            students={students}
            initialTab={parseVideoTab(tab, periods.length > 0)}
            isNew={isNew}
            showTip={!tutorials.has("autosave_tip")}
            more={more}
            rowActions={rowActions}
            notGiven={Object.fromEntries(periods.map((p) => [p.id, <NotGivenNote key={p.id} assignmentId={p.id} period={p.label} />]))}
            activityId={page.activityId}
            semester={semester}
            questions={page.questions}
            skills={page.skills}
            categories={page.categories}
            defaultCategoryId={page.defaultCategoryId}
            answers={page.answers}
            watchCounts={page.watchCounts}
            pending={page.pending}
            now={page.now}
            teacherEmail={user.email}
            teacherId={user.id}
          />
        </WhoProvider>
      </SaveChanges>
    </ToastProvider>
  );
}
