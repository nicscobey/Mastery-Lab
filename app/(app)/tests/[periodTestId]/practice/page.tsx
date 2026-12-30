import { KeptPage } from "@/app/ui/kept-page";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PracticeSkeleton } from "@/app/ui/attempt-runner";
import { MissedPractice } from "@/app/ui/missed-practice";
import { readySkills } from "@/lib/after-score";
import { requireUser } from "@/lib/auth";
import { getMissedLook, getMissedWork } from "@/lib/missed-practice";
import { studentTestPath } from "@/lib/paths";
import { getMyTest } from "@/lib/student-tests";

export const metadata: Metadata = {
  title: "Practice what you missed",
};

// "Practice what you missed" (docs/after-score-design.md): new questions on
// the skills a quiz or test cost points on, one after another, until each is
// right 4 times out of the last 5. Opened from the result page.

export default function MissedPracticePage({ params, searchParams }: PageProps<"/tests/[periodTestId]/practice">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PracticeSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ periodTestId }, query]) => (
          <Practice periodTestId={periodTestId} skill={typeof query.skill === "string" ? query.skill : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Practice({ periodTestId, skill }: { periodTestId: string; skill: string | null }) {
  const user = await requireUser();
  const [test, work, look] = await Promise.all([getMyTest(periodTestId), getMissedWork(periodTestId), getMissedLook(periodTestId)]);
  if (!test) notFound();
  // Nothing to practice (yet, or any more): the result page says why.
  if (!work?.practice || work.busy || readySkills(work.skills).length === 0) redirect(studentTestPath(periodTestId));
  return (
    <KeptPage me={user.id}>
      <MissedPractice me={user.id} periodTestId={periodTestId} title={test.title} work={work} startWith={skill} salty={look.salty} calculator={look.calculator} sheetIds={test.sheets} />
    </KeptPage>
  );
}
