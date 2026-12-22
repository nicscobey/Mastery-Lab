import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { StudentVideo } from "@/app/ui/video/student-video";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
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
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<VideoSkeleton />}>{params.then(({ periodVideoId }) => <Video periodVideoId={periodVideoId} />)}</Suspense>
    </main>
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
      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-x-4 text-sm text-slate-600">
        <Link href="/" className="font-medium hover:text-slate-900">
          Home
        </Link>
        <UnitBackLink here={{ kind: "video", id: periodVideoId }} />
      </nav>
      <StudentVideo video={video} questions={video.source === "drive" ? null : await getMyVideoQuestions(periodVideoId)} now={new Date().getTime()} />
      <LinkedResourceLine
        kind="video"
        resources={await resourcesBeside(await createClient(), "id", video.activityId)}
        className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
      />
      <ItemSteps here={{ kind: "video", id: periodVideoId }} />
    </div>
  );
}

/** The page's shape while it loads: a grey 16:9 box and grey rows. */
function VideoSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the video">
      <div className="h-8 w-2/3 animate-pulse rounded bg-slate-200" />
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200" />
      <div className="aspect-video w-full animate-pulse rounded-xl bg-slate-200" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200" />
    </div>
  );
}
