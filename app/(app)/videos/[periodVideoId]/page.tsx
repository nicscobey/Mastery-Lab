import { KeptPage } from "@/app/ui/kept-page";
import { ItemStrip } from "@/app/ui/class-strip-for";
import { ClassStripPlace } from "@/app/ui/class-strip";
import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { StudentVideo } from "@/app/ui/video/student-video";
import { ItemSteps, UnitBackLink, endedClassOf } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { videoPath } from "@/lib/paths";
import { resourcesBeside } from "@/lib/resources-data";
import { getMyVideo, getMyVideoQuestions, teacherVideoFor } from "@/lib/student-videos";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Video",
};

// A student's video in one of their periods (docs/unit-videos-design.md,
// Student 2–3): one page with the title, due time, status, the teacher's
// note, the rules, and the player. A teacher who opens a student's link goes
// to their own page for the video.

export default function StudentVideoPage({ params }: PageProps<"/videos/[periodVideoId]">) {
  return (
    <>
      <Suspense fallback={<ClassStripPlace />}>{params.then(({ periodVideoId }) => (
        <ItemStrip kind="video" id={periodVideoId} />
      ))}</Suspense>
      <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
        <Suspense fallback={<PageSkeleton />}>{params.then(({ periodVideoId }) => <Video periodVideoId={periodVideoId} />)}</Suspense>
      </main>
    </>
  );
}

async function Video({ periodVideoId }: { periodVideoId: string }) {
  const user = await requireUser();
  const video = await getMyVideo(periodVideoId);
  if (!video) {
    if (user.isTeacher) {
      const own = await teacherVideoFor(periodVideoId);
      if (own) redirect(videoPath(own.courseId, own.videoId));
    }
    notFound();
  }
  return (
    <div className="space-y-4">
      <KeptPage me={user.id}>
        <StudentVideo
          me={user.id}
          back={<UnitBackLink here={{ kind: "video", id: periodVideoId }} />}
          video={video} ended={(await endedClassOf({ kind: "video", id: periodVideoId })) !== null} questions={video.source === "drive" ? null : await getMyVideoQuestions(periodVideoId)} now={new Date().getTime()} />
      </KeptPage>
      <LinkedResourceLine
        kind="video"
        resources={await resourcesBeside(await createClient(), "id", video.activityId)}
        className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
      />
      <ItemSteps here={{ kind: "video", id: periodVideoId }} />
    </div>
  );
}
