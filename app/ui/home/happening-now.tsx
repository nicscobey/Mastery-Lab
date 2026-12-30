"use client";

import Link from "next/link";
import { CloseNowButton } from "@/app/ui/close-now";
import { EmptyLine, HomePanel, RowList } from "@/app/ui/home/panels";
import { Closes, MinutesAgo } from "@/app/ui/home/times";
import { KindIcon } from "@/app/ui/kind-tag";
import { useToast } from "@/app/ui/toast";
import { useNow } from "@/app/ui/use-now";
import { HOME_LIMITS, happeningNow, makeUpUntil, periodOpen, stillOpen, type DatedWork } from "@/lib/home-items";
import { testLivePath } from "@/lib/paths";

/**
 * Quizzes and tests on their days, or with a student on them. Which day it is
 * depends on the viewer's time zone: until the browser knows it, only those
 * with a student on them show, and what's below waits.
 */
export function HappeningNow({ work, order }: { /** Those open now. */ work: DatedWork[]; order?: number }) {
  const now = useNow();
  const live = now ? happeningNow(work, now) : work.filter((w) => w.working > 0);
  const waiting = !now && live.length < work.length;
  if (live.length === 0) return waiting ? <div hidden data-drawing="" /> : null;
  const more = live.slice(HOME_LIMITS.live);
  return (
    <HomePanel title="Happening now" order={order} testId="dashboard-live">
      <LiveRows work={live.slice(0, HOME_LIMITS.live)} drawing={waiting} />
      {more.length > 0 && (
        <details className="border-t border-itemline">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-700 underline underline-offset-2">{more.length} more open</summary>
          <LiveRows work={more} />
        </details>
      )}
    </HomePanel>
  );
}

function LiveRows({ work, drawing }: { work: DatedWork[]; drawing?: boolean }) {
  return (
    <RowList drawing={drawing}>
      {work.map((w) => (
        <TestRow
          key={w.assignmentId}
          w={w}
          testId="live-now"
          when={<LiveWhen w={w} />}
        >
          <LiveLink w={w} className="btn-main" />
        </TestRow>
      ))}
    </RowList>
  );
}

/** When it closes; for a period that has closed, when the make-up does too. */
function LiveWhen({ w }: { w: DatedWork }) {
  const now = useNow();
  const until = now && !periodOpen(w, now.getTime()) ? makeUpUntil(w, now) : null;
  return (
    <>
      <Closes at={w.dueAt} />
      {until && (
        <>
          {" "}
          · make-up <Closes at={until} />
        </>
      )}
    </>
  );
}

const LiveLink = ({ w, className }: { w: DatedWork; className: string }) => (
  <Link href={testLivePath(w.courseId, w.itemId, w.periodId)} className={`btn ${className} max-sm:w-full`} aria-label={`Open live view: ${w.title}, ${w.period}`}>
    Open live view
  </Link>
);

function TestRow({ w, when, testId, children }: { w: DatedWork; when: React.ReactNode; testId: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid={testId}>
      <span className="self-start pt-0.5 text-navy">
        <KindIcon kind="test" />
      </span>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-base font-semibold text-slate-900">{w.title}</p>
        <p className="mt-0.5 text-slate-600">
          {w.course}, {w.period} · {when}
        </p>
        <p className="mt-1 text-slate-900">
          <strong>{w.working}</strong> working · <strong>{w.done}</strong> finished · <strong>{Math.max(0, w.total - w.done - w.working)}</strong> not started
        </p>
        {w.left && (
          <p className="mt-1 font-semibold text-red-800">
            {w.left.name} left the {w.testKind ?? "quiz"} <MinutesAgo at={w.left.at} />
          </p>
        )}
      </div>
      {children}
    </li>
  );
}

const openedDay = (iso: string, now: Date) => {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
};

/** Quizzes and tests students can still take, after their days: the live view, and Close now. */
export function StillOpenRows({ work, cannotClose }: { work: DatedWork[]; /** Classes they only help with. */ cannotClose: string[] }) {
  const now = useNow();
  const toast = useToast();
  if (!now) return <RowList drawing>{null}</RowList>;
  const open = stillOpen(work, now);
  if (open.length === 0) return <EmptyLine>Nothing from earlier days is still open.</EmptyLine>;
  return (
    <RowList>
      {open.map((w) => (
        <TestRow
          key={w.assignmentId}
          w={w}
          testId="still-open"
          when={
            <>
              opened {openedDay(w.opensAt, now)} · <Closes at={w.dueAt} />
            </>
          }
        >
          {!cannotClose.includes(w.courseId) && (
            <CloseNowButton
              courseId={w.courseId}
              assignmentId={w.assignmentId}
              label={w.period}
              title={w.title}
              className="max-sm:w-full"
              onClosed={() => toast({ message: `Closed ${w.title} for ${w.period}` })}
            />
          )}
          <LiveLink w={w} className="btn-plain" />
        </TestRow>
      ))}
    </RowList>
  );
}
