import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { LabPicture } from "@/app/ui/labs/lab-picture";
import { LessonInside, lessonLine } from "@/app/ui/lessons/lesson-info";
import { BackToLibrary, GoesWith, ItemActions, LibraryFrame } from "@/app/ui/library/item-page";
import { KindLine, PreviewOnly } from "@/app/ui/library/parts";
import { NotesInside } from "@/app/ui/library/notes-inside";
import { CheckInside, PracticeInside, TestInside } from "@/app/ui/library/practice-inside";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { getLab, labRunHref } from "@/lib/labs/registry";
import { getLesson } from "@/lib/lessons/catalog";
import { getLibraryItem, LIBRARY } from "@/lib/library/items";
import { isExtra } from "@/lib/library/kinds";
import { getLibraryCheck, getLibraryClasses, getLibraryNotes, getLibraryPractice, getLibraryTest } from "@/lib/library-data";

export async function generateMetadata({ params }: PageProps<"/library/[itemId]">): Promise<Metadata> {
  return { title: getLibraryItem((await params).itemId)?.name ?? "Library" };
}

// One lesson or lab in the library (docs/library-design.md §3): what it is,
// whether it's right for a class, trying it, and adding it.
export default function LibraryItemPage({ params }: PageProps<"/library/[itemId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ itemId }) => (
          <Item itemId={itemId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Item({ itemId }: { itemId: string }) {
  const user = await requireTeacher();
  const item = getLibraryItem(itemId);
  const lab = getLab(itemId);
  if (!item || (!lab && !isExtra(item.kind))) notFound();
  const [classes, slides, practice, check, asks] = await Promise.all([getLibraryClasses(user.id), item.kind === "notes" ? getLibraryNotes(itemId) : null, item.kind === "practice" ? getLibraryPractice(itemId) : null, item.kind === "check" ? getLibraryCheck(itemId) : null, item.kind === "test" ? getLibraryTest(itemId) : null]);
  const lesson = getLesson(itemId);
  // Its own lesson, notes, practice, check and test first, then the same topic, then the same part of the subject.
  const mine = [item.goesWith, item.notes, item.check, item.test];
  const near = LIBRARY.filter((x) => x.id !== item.id && x.subject === item.subject && (!isExtra(x.kind) || mine.includes(x.id)));
  const own = near.filter((x) => mine.includes(x.id));
  const same = [...own, ...near.filter((x) => !own.includes(x) && x.topics.some((t) => item.topics.includes(t)))];
  const goesWith = [...same, ...near.filter((x) => !same.includes(x) && x.group === item.group)].slice(0, 4);

  return (
    <LibraryFrame>
      <PageTop>
        <BackToLibrary />
        <div className="mt-1 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-80">
            <h1 className="page-title">{item.name}</h1>
            <p className="mt-1 text-slate-700">{item.summary}</p>
            <div className="mt-1">
              <KindLine item={item} />
            </div>
          </div>
          <ItemActions item={item} classes={classes} />
        </div>
      </PageTop>
      {!item.ready && <PreviewOnly className="mb-4" />}
      <Card title="Is it right for your class?">
        <div className="space-y-2 px-5 py-3 text-sm text-slate-700">
          <p>
            <b className="text-slate-900">Use it:</b> {item.use}
          </p>
          {item.skip && (
            <p>
              <b className="text-slate-900">Skip it if:</b> {item.skip}
            </p>
          )}
          <p>
            <b className="text-slate-900">{item.kind === "practice" ? "Each round:" : "Time:"}</b> {item.kind === "test" ? `${item.minutes} minutes, unless you change it` : item.kind === "check" ? `${item.minutes} minutes for ${item.questions} questions, unless you change it` : item.kind === "notes" ? `about ${item.minutes} minutes in class, a guess until classes have used it` : !lab ? "10 questions from its skills, a new mix every time" : lesson ? lessonLine(lesson) : `about ${item.minutes} min, a guess until classes have used it`}
          </p>
          {item.kind === "test" && (
            <p>
              <b className="text-slate-900">How it arrives:</b> As a draft only you can see. You read the questions and answers before you can assign it.
            </p>
          )}
          {item.standards.length > 0 && (
            <p>
              <b className="text-slate-900">Standards:</b> {item.standards.join(", ")}
            </p>
          )}
        </div>
      </Card>
      <div className="mt-5">
        {lesson ? (
          <LessonInside lesson={lesson} />
        ) : item.kind === "notes" ? (
          <NotesInside item={item} slides={slides} />
        ) : item.kind === "check" ? (
          <CheckInside questions={check} />
        ) : item.kind === "test" ? (
          <TestInside item={item} asks={asks} />
        ) : !lab ? (
          <PracticeInside skills={item.skills} content={practice} />
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-5">
              <Card title="What students should be able to do">
                <ul className="list-disc space-y-1.5 py-3 pr-5 pl-9 text-sm text-slate-700">
                  {item.goals.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </Card>
              {lab.steps.length > 0 && (
                <Card title="What students do">
                  <ol className="list-decimal space-y-1.5 py-3 pr-5 pl-9 text-sm text-slate-700">
                    {lab.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </Card>
              )}
            </div>
            <Card title="About this lab">
              <LabPicture lab={lab} />
              <div className="space-y-2 px-5 py-3 text-sm text-slate-700">
                <p>{lab.teacherSummary.replace(/^First version\. /, "")}</p>
                {item.mistakes.length > 0 && (
                  <p>
                    <b className="text-slate-900">Works on the mistake:</b> {item.mistakes.join(", ")}
                  </p>
                )}
                {lab.modes.includes("free_play") && (
                  <p>
                    Students do it with steps to follow. You can also{" "}
                    <a href={labRunHref(item.id, "free_play", { preview: true })} className="font-medium text-brand-700 underline hover:text-brand-800">
                      preview it with no steps
                    </a>
                    .
                  </p>
                )}
              </div>
            </Card>
          </div>
        )}
      </div>
      <GoesWith items={goesWith} />
    </LibraryFrame>
  );
}
