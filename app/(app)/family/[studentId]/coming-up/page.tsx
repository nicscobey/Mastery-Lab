import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyLine, HomePanel, RowList } from "@/app/ui/home/panels";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { ComingRow, SubmitHeading } from "@/app/ui/observers/observer-home";
import { PageSkeleton } from "@/app/ui/page-top";
import { getObservedWork, splitDue, type FamilyDueItem } from "@/lib/family";

export const metadata: Metadata = { title: "Coming up" };

/** The next three weeks for the student on screen, and the last one. */
export default function ObservedComingUpPage({ params }: PageProps<"/family/[studentId]/coming-up">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedSubPage studentId={studentId} page="coming-up" title={() => "Coming up"} say="Everything due in the next three weeks, in every class.">
            {(v) => {
              const { coming, past } = splitDue(v.due);
              return (
                <>
                  <HomePanel title="Next three weeks" testId="next-three-weeks">
                    <Rows items={coming} studentId={studentId} none="Nothing due in the next three weeks." />
                  </HomePanel>
                  <HomePanel title="Last week" testId="last-week">
                    <Rows items={past} studentId={studentId} none="Nothing was due last week." />
                  </HomePanel>
                </>
              );
            }}
          </ObservedSubPage>
        ))}
      </Suspense>
    </main>
  );
}

async function Rows({ items, studentId, none }: { items: FamilyDueItem[]; studentId: string; none: string }) {
  if (items.length === 0) return <EmptyLine>{none}</EmptyLine>;
  const work = new Map((await getObservedWork(studentId)).map((w) => [w.id, w]));
  return (
    <>
    <SubmitHeading />
    <RowList>
      {items.map((d) => (
        <ComingRow key={`${d.kind}:${d.id}`} d={d} work={work} studentId={studentId} />
      ))}
    </RowList>
    </>
  );
}
