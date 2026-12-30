import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AttemptRunner, PracticeSkeleton } from "@/app/ui/attempt-runner";
import { requireUser } from "@/lib/auth";
import { getAttempt } from "@/lib/practice";
import { getCompletedTutorials } from "@/lib/tutorials";

export const metadata: Metadata = {
  title: "Practice",
};

export default function AttemptPage({ params }: PageProps<"/attempts/[attemptId]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PracticeSkeleton />}>
        {params.then(({ attemptId }) => (
          <Attempt attemptId={attemptId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Attempt({ attemptId }: { attemptId: string }) {
  const user = await requireUser();
  // get_attempt only returns the caller's own attempts.
  const [attempt, tutorials] = await Promise.all([getAttempt(attemptId), getCompletedTutorials()]);
  if (!attempt) notFound();
  // Keyed by attempt so a new attempt never reuses an old one's state.
  return <AttemptRunner me={user.id} key={attempt.attemptId} attempt={attempt} showTour={!tutorials.has("student_practice")} />;
}
