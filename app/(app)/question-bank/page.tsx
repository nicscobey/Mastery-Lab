import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ChevronRightIcon, PlusIcon } from "@/app/ui/icons";
import { PoolStatus } from "@/app/ui/pool-status";
import { requireTeacher } from "@/lib/auth";
import { MIN_ACTIVE_QUESTIONS, getObjectives } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "Question Bank",
};

export default function QuestionBankPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Question Bank</h1>
          <p className="mt-2 max-w-xl text-slate-600">
            Group your questions by learning objective. An objective needs at
            least {MIN_ACTIVE_QUESTIONS} active questions before it can be used
            in a review.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          <Link href="/question-bank/import" className={secondaryButtonClass}>
            Import from Canvas
          </Link>
          <Link href="/question-bank/new" className={primaryButtonClass}>
            <PlusIcon className="size-4" />
            New objective
          </Link>
        </div>
      </div>
      <Suspense fallback={<div className="mt-8 h-48 rounded-xl border border-slate-200 bg-white" />}>
        <Objectives />
      </Suspense>
    </main>
  );
}

async function Objectives() {
  const user = await requireTeacher();
  const objectives = await getObjectives(user.id);

  return (
    <Card className="mt-8">
      {objectives.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">
          No objectives yet. Create one, then add questions to it.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {objectives.map((o) => (
            <li key={o.id}>
              <Link
                href={`/question-bank/${o.id}`}
                className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className={`truncate font-medium ${o.archived ? "text-slate-500" : "text-slate-900"}`}>
                    {o.code && <span className="mr-2 font-mono text-sm text-slate-500">{o.code}</span>}
                    {o.title}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {[
                      `${o.counts.active} active`,
                      o.counts.draft ? `${o.counts.draft} draft` : null,
                      o.counts.archived ? `${o.counts.archived} archived` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <PoolStatus active={o.counts.active} archived={o.archived} />
                  <ChevronRightIcon className="size-4 text-slate-400" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
